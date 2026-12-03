/**
 * Zero-dependency Markdown AST parser for Bluebook preview and Word / HTML / PDF export.
 * Supports frontmatter stripping, comments, headings, blockquotes, lists, tables, code blocks,
 * footnotes ([^label] and ^[inline]), inline formatting (*em*, **strong**, <u>underline</u>,
 * ~~strike~~, ==mark==, `code`, links, wikilinks), smart quotes, and Whitepages Large & Small Caps.
 */
import { COMMON_JOURNALS, escapeRegExp } from '../bluebook/data';
import { scanFootnotes } from '../footnotes';

export type InlineNode =
	| { type: 'text'; text: string }
	| { type: 'em'; children: InlineNode[] }
	| { type: 'strong'; children: InlineNode[] }
	| { type: 'underline'; children: InlineNode[] }
	| { type: 'smallcaps'; children: InlineNode[] }
	| { type: 'strike'; children: InlineNode[] }
	| { type: 'highlight'; children: InlineNode[] }
	| { type: 'code'; text: string }
	| { type: 'link'; text: InlineNode[]; url: string; bare?: boolean }
	| { type: 'footnoteRef'; id: number }
	| { type: 'break' };

export type BlockNode =
	| { type: 'heading'; level: number; children: InlineNode[]; plain: string }
	| { type: 'paragraph'; children: InlineNode[] }
	| { type: 'blockquote'; blocks: BlockNode[] }
	| { type: 'code'; lang: string; text: string }
	| { type: 'hr' }
	| { type: 'list'; ordered: boolean; items: ListItem[] }
	| { type: 'table'; aligns: ('left' | 'center' | 'right' | null)[]; header: InlineNode[][]; rows: InlineNode[][][] };

export interface ListItem {
	blocks: BlockNode[];
}

export interface ParsedFootnote {
	id: number;
	label: string;
	paragraphs: InlineNode[][];
}

export interface ParsedDocument {
	blocks: BlockNode[];
	footnotes: ParsedFootnote[];
}

/** Convert straight quotes/apostrophes into typographic curly quotes across text runs. */
function smartenText(s: string): string {
	return s
		.replace(/(^|[\s([{—–])"/g, '$1\u201C')
		.replace(/"/g, '\u201D')
		.replace(/(^|[\s([{—–])'/g, '$1\u2018')
		.replace(/'/g, '\u2019')
		.replace(/--/g, '\u2014');
}

function smartenNodes(nodes: InlineNode[]): InlineNode[] {
	return nodes.map((n): InlineNode => {
		if (n.type === 'text') return { type: 'text', text: smartenText(n.text) };
		if (n.type === 'code' || n.type === 'footnoteRef' || n.type === 'break') return n;
		if (n.type === 'link') return { ...n, text: smartenNodes(n.text) };
		return { ...n, children: smartenNodes(n.children) };
	});
}

const WHITEPAGES_SC_PATTERNS: RegExp[] = [
	// Constitutions (Rule 11): U.S. Const., Cal. Const., etc.
	/\b(?:U\.S\.|[A-Z][a-z]+\.?)\s+Const\./g,
	// Federal & state statutory codes / rules (Rule 12): U.S.C., U.S.C.A., C.F.R., Fed. R. Civ. P., Fed. R. Evid.
	/\b(?:U\.S\.C\.(?:A\.|S\.)?|C\.F\.R\.|Fed\.\s+R\.\s+(?:Civ|Crim|App|Bankr)\.\s+P\.|Fed\.\s+R\.\s+Evid\.)/g,
	// Restatements (Rule 12.9.4)
	/\bRestatement\s+\((?:First|Second|Third|Fourth)\)\s+of\s+[A-Za-z:&.\- ]+(?=\s+§)/g,
	// Law reviews & journals (Rule 16.4 / T13)
	new RegExp(`\\b(?:${COMMON_JOURNALS.map(escapeRegExp).join('|')}|(?:[A-Z][A-Za-z.]*\\s+)*L\\.\\s*(?:Rev|J)\\.)`, 'g'),
];

/**
 * Apply Bluebook Whitepages Large & Small Caps to qualifying text runs inside footnotes
 * (journals, constitutions, federal codes/rules, Restatements, and book authors/titles).
 */
export function applyWhitepagesSmallCaps(nodes: InlineNode[]): InlineNode[] {
	const out: InlineNode[] = [];
	for (const n of nodes) {
		if (n.type !== 'text') {
			out.push(n);
			continue;
		}
		const text = n.text;
		const hits: { from: number; to: number }[] = [];
		for (const re of WHITEPAGES_SC_PATTERNS) {
			re.lastIndex = 0;
			for (const m of text.matchAll(re)) {
				const from = m.index ?? 0;
				const to = from + m[0].length;
				if (to > from) hits.push({ from, to });
			}
		}
		// Book citation pattern in plain text: "Author Name, Book Title 542 (6th ed. 2019)"
		const bookMatch = /^([A-Z][A-Za-z.'\- ]+,\s+[A-Z][^()]+?)(?=\s+(?:\d+(?:[–-]\d+)?\s+)?\((?:\d+(?:st|d|th)\s+ed\.\s+)?\d{4}\))/.exec(text);
		if (bookMatch && !/\bv\.\s/.test(bookMatch[1]!)) {
			hits.push({ from: 0, to: bookMatch[1]!.length });
		}
		if (hits.length === 0) {
			out.push(n);
			continue;
		}
		hits.sort((a, b) => a.from - b.from || b.to - a.to);
		const merged: { from: number; to: number }[] = [];
		for (const h of hits) {
			const last = merged[merged.length - 1];
			if (!last || h.from >= last.to) merged.push({ ...h });
			else if (h.to > last.to) last.to = h.to;
		}
		let pos = 0;
		for (const h of merged) {
			if (h.from > pos) out.push({ type: 'text', text: text.slice(pos, h.from) });
			out.push({ type: 'smallcaps', children: [{ type: 'text', text: text.slice(h.from, h.to) }] });
			pos = h.to;
		}
		if (pos < text.length) out.push({ type: 'text', text: text.slice(pos) });
	}
	return out;
}

/** Parse inline Markdown including footnote refs, emphasis, underline, links, wikilinks, and code. */
export function parseInline(text: string, refId?: (label: string, inlineBody?: string) => number): InlineNode[] {
	const nodes: InlineNode[] = [];
	let i = 0;
	let buf = '';
	const flush = () => { if (buf) { nodes.push({ type: 'text', text: buf }); buf = ''; } };

	while (i < text.length) {
		const rest = text.slice(i);

		// Hard line break (<br> or <br/>)
		const br = /^<br\s*\/?>/i.exec(rest);
		if (br) { flush(); nodes.push({ type: 'break' }); i += br[0].length; continue; }

		// Explicit underline <u>...</u> (Bluepages Rule B2)
		const ul = /^<u>([\s\S]+?)<\/u>/i.exec(rest);
		if (ul) { flush(); nodes.push({ type: 'underline', children: parseInline(ul[1]!, refId) }); i += ul[0].length; continue; }

		// Footnote reference [^label]
		const fn = /^\[\^([^\]]+)\](?!:)/.exec(rest);
		if (fn && refId) { flush(); nodes.push({ type: 'footnoteRef', id: refId(fn[1]!) }); i += fn[0].length; continue; }

		// Inline footnote ^[body]
		const ifn = /^\^\[([^\]]+)\]/.exec(rest);
		if (ifn && refId) { flush(); nodes.push({ type: 'footnoteRef', id: refId(`__inline_${i}`, ifn[1]!) }); i += ifn[0].length; continue; }

		// Inline code
		const code = /^`([^`]+)`/.exec(rest);
		if (code) { flush(); nodes.push({ type: 'code', text: code[1]! }); i += code[0].length; continue; }

		// Wikilink [[target|alias]] or [[target]]
		const wiki = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/.exec(rest);
		if (wiki) { flush(); nodes.push({ type: 'text', text: wiki[2] ?? wiki[1]! }); i += wiki[0].length; continue; }

		// Markdown link [label](url)
		const link = /^\[([^\]]+)\]\(([^)]+)\)/.exec(rest);
		if (link) { flush(); nodes.push({ type: 'link', text: parseInline(link[1]!, refId), url: link[2]! }); i += link[0].length; continue; }

		// Autolink <https://...>
		const auto = /^<(https?:\/\/[^>]+)>/.exec(rest);
		if (auto) { flush(); nodes.push({ type: 'link', text: [{ type: 'text', text: auto[1]! }], url: auto[1]!, bare: true }); i += auto[0].length; continue; }

		// Bold **...**
		const bold = /^\*\*([\s\S]+?)\*\*/.exec(rest);
		if (bold) { flush(); nodes.push({ type: 'strong', children: parseInline(bold[1]!, refId) }); i += bold[0].length; continue; }

		// Highlight ==...==
		const mark = /^==([\s\S]+?)==/.exec(rest);
		if (mark) { flush(); nodes.push({ type: 'highlight', children: parseInline(mark[1]!, refId) }); i += mark[0].length; continue; }

		// Strikethrough ~~...~~
		const strike = /^~~([\s\S]+?)~~/.exec(rest);
		if (strike) { flush(); nodes.push({ type: 'strike', children: parseInline(strike[1]!, refId) }); i += strike[0].length; continue; }

		// Italic *...* (non-greedy, not starting/ending with space)
		const em = /^\*(?!\s)([^*]+?)(?<!\s)\*/.exec(rest);
		if (em) { flush(); nodes.push({ type: 'em', children: parseInline(em[1]!, refId) }); i += em[0].length; continue; }

		// Escaped character
		if (text[i] === '\\' && i + 1 < text.length) { buf += text[i + 1]!; i += 2; continue; }

		buf += text[i]!;
		i++;
	}
	flush();
	return smartenNodes(nodes);
}

/** Extract plain text from InlineNode[]. */
export function inlineToPlain(nodes: InlineNode[]): string {
	return nodes.map((n) => {
		if (n.type === 'text' || n.type === 'code') return n.text;
		if (n.type === 'footnoteRef' || n.type === 'break') return '';
		if (n.type === 'link') return inlineToPlain(n.text);
		return inlineToPlain(n.children);
	}).join('');
}

function splitTableRow(line: string): string[] {
	let s = line.trim();
	if (s.startsWith('|')) s = s.slice(1);
	if (s.endsWith('|')) s = s.slice(0, -1);
	return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

function parseBlocks(lines: string[], refId: (label: string, inlineBody?: string) => number): BlockNode[] {
	const blocks: BlockNode[] = [];
	let i = 0;
	while (i < lines.length) {
		const line = lines[i]!;
		if (line.trim() === '') { i++; continue; }

		// Fenced code
		const fm = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
		if (fm) {
			const mark = fm[1]!;
			const lang = fm[2]!.trim();
			const codeLines: string[] = [];
			i++;
			while (i < lines.length && !(lines[i]!.trim().startsWith(mark[0]!.repeat(mark.length)))) {
				codeLines.push(lines[i]!);
				i++;
			}
			i++;
			blocks.push({ type: 'code', lang, text: codeLines.join('\n') });
			continue;
		}

		// Horizontal rule
		if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) { blocks.push({ type: 'hr' }); i++; continue; }

		// Heading
		const hm = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
		if (hm) {
			const children = parseInline(hm[2]!, refId);
			blocks.push({ type: 'heading', level: hm[1]!.length, children, plain: inlineToPlain(children) });
			i++;
			continue;
		}

		// Blockquote
		if (/^\s*>/.test(line)) {
			const qLines: string[] = [];
			while (i < lines.length && /^\s*>/.test(lines[i]!)) {
				qLines.push(lines[i]!.replace(/^\s*>\s?/, ''));
				i++;
			}
			blocks.push({ type: 'blockquote', blocks: parseBlocks(qLines, refId) });
			continue;
		}

		// GFM Table
		if (line.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1]!)) {
			const headerRaw = splitTableRow(line);
			const aligns = splitTableRow(lines[i + 1]!).map((d): 'left' | 'center' | 'right' | null => {
				const l = d.startsWith(':');
				const r = d.endsWith(':');
				return l && r ? 'center' : r ? 'right' : l ? 'left' : null;
			});
			i += 2;
			const rows: InlineNode[][][] = [];
			while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim() !== '') {
				const cells = splitTableRow(lines[i]!);
				rows.push(Array.from({ length: headerRaw.length }, (_, c) => parseInline(cells[c] ?? '', refId)));
				i++;
			}
			blocks.push({
				type: 'table',
				aligns,
				header: headerRaw.map((c) => parseInline(c, refId)),
				rows,
			});
			continue;
		}

		// List (ordered or unordered)
		const lm = /^(\s*)(?:([-*+])|(\d+)\.)\s+(.*)$/.exec(line);
		if (lm) {
			const ordered = lm[3] !== undefined;
			const items: ListItem[] = [];
			while (i < lines.length) {
				const im = ordered ? /^\s*\d+\.\s+(.*)$/.exec(lines[i]!) : /^\s*[-*+]\s+(.*)$/.exec(lines[i]!);
				if (!im) break;
				const itemLines = [im[1]!];
				i++;
				while (i < lines.length && lines[i]!.trim() !== '' && !/^\s*(?:[-*+]|\d+\.)\s+/.test(lines[i]!) && /^\s{2,}/.test(lines[i]!)) {
					itemLines.push(lines[i]!.trim());
					i++;
				}
				items.push({ blocks: [{ type: 'paragraph', children: parseInline(itemLines.join(' '), refId) }] });
			}
			blocks.push({ type: 'list', ordered, items });
			continue;
		}

		// Paragraph
		const pLines: string[] = [line];
		i++;
		while (i < lines.length) {
			const next = lines[i]!;
			if (next.trim() === '' || /^(?:#{1,6}\s|\s*>|\s*[-*+]\s|\s*\d+\.\s|\s*```|\s*~~~|\s*---+\s*$)/.test(next)) break;
			if (next.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1]!)) break;
			pLines.push(next);
			i++;
		}
		blocks.push({ type: 'paragraph', children: parseInline(pLines.join(' '), refId) });
	}
	return blocks;
}

/** Parse a full Markdown document into blocks and ordered footnotes. */
export function parseMarkdown(doc: string, whitepagesSmallCaps = false): ParsedDocument {
	const scan = scanFootnotes(doc);
	const defMap = new Map<string, string>();
	for (const d of scan.defs) {
		if (!defMap.has(d.label)) defMap.set(d.label, d.body);
	}

	// Remove footnote definitions from body before parsing blocks.
	let body = doc;
	const sortedDefs = [...scan.defs].sort((a, b) => b.from - a.from);
	for (const d of sortedDefs) {
		const end = body[d.to] === '\n' ? d.to + 1 : d.to;
		body = body.slice(0, d.from) + body.slice(end);
	}
	// Strip YAML frontmatter and %%comments%%.
	body = body.replace(/^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?:\r?\n|$)/, '');
	body = body.replace(/%%[\s\S]*?%%/g, '');

	const footnotes: ParsedFootnote[] = [];
	const idByLabel = new Map<string, number>();

	const refId = (label: string, inlineBody?: string): number => {
		const existing = idByLabel.get(label);
		if (existing !== undefined) return existing;
		const id = footnotes.length + 1;
		idByLabel.set(label, id);
		const raw = inlineBody ?? defMap.get(label) ?? '';
		const paras = raw.split(/\n\s*\n/).map((p) => {
			const parsed = parseInline(p.replace(/\n[ \t]*/g, ' ').trim());
			return whitepagesSmallCaps ? applyWhitepagesSmallCaps(parsed) : parsed;
		});
		footnotes.push({ id, label, paragraphs: paras });
		return id;
	};

	const blocks = parseBlocks(body.split(/\r?\n/), refId);
	return { blocks, footnotes };
}
