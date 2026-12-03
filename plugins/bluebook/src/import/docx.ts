/**
 * Offline `.docx` importer using `fflate` + zero-dependency XML tree walker.
 * Preserves headings, paragraphs, italics, bold, underline, strikethrough, hyperlinks,
 * lists, tables, and Word footnotes/endnotes as Markdown footnotes (`[^1]`).
 */
import { unzipSync } from 'fflate';
import { stripHeadingNumber } from '../layout/headings';
import { type XmlNode, childNodes, firstChild, localName, parseXml, textContent } from './xml';

function decodeUtf8(bytes: Uint8Array | undefined): string {
	if (!bytes) return '';
	return new TextDecoder('utf-8').decode(bytes);
}

function readRels(xml: string): Map<string, string> {
	const map = new Map<string, string>();
	if (!xml) return map;
	const root = parseXml(xml);
	const rels = firstChild(root, 'Relationships');
	if (!rels) return map;
	for (const r of childNodes(rels, 'Relationship')) {
		if (r.attrs.Id && r.attrs.Target) map.set(r.attrs.Id, r.attrs.Target);
	}
	return map;
}

function renderRun(r: XmlNode, fnRef?: (id: string, kind: 'fn' | 'en') => string): string {
	const rPr = firstChild(r, 'rPr');
	const hasFlag = (name: string) => {
		if (!rPr) return false;
		const el = firstChild(rPr, name);
		if (!el) return false;
		const v = el.attrs['w:val'] ?? el.attrs.val;
		return v !== '0' && v !== 'false' && v !== 'none';
	};
	const italic = hasFlag('i');
	const bold = hasFlag('b');
	const strike = hasFlag('strike');
	const underline = hasFlag('u');

	let out = '';
	for (const c of r.children) {
		if (typeof c === 'string') continue;
		const name = localName(c.tag);
		if (name === 't') out += textContent(c);
		else if (name === 'tab') out += ' ';
		else if (name === 'br') out += '<br>';
		else if (name === 'footnoteReference' && fnRef) {
			const id = c.attrs['w:id'] ?? c.attrs.id;
			if (id) out += fnRef(id, 'fn');
		} else if (name === 'endnoteReference' && fnRef) {
			const id = c.attrs['w:id'] ?? c.attrs.id;
			if (id) out += fnRef(id, 'en');
		}
	}
	if (!out) return '';
	if (/^\[\^\d+\]$/.test(out)) return out;
	// Preserve leading/trailing spaces outside emphasis marks.
	const lead = /^\s*/.exec(out)?.[0] ?? '';
	const trail = /\s*$/.exec(out)?.[0] ?? '';
	let core = out.slice(lead.length, out.length - trail.length);
	if (!core) return out;
	if (bold) core = `**${core}**`;
	if (italic) core = `*${core}*`;
	if (underline) core = `<u>${core}</u>`;
	if (strike) core = `~~${core}~~`;
	return `${lead}${core}${trail}`;
}

function renderParagraph(p: XmlNode, rels: Map<string, string>, fnRef?: (id: string, kind: 'fn' | 'en') => string): string {
	let out = '';
	for (const c of p.children) {
		if (typeof c === 'string') continue;
		const name = localName(c.tag);
		if (name === 'r') out += renderRun(c, fnRef);
		else if (name === 'ins') {
			for (const ic of childNodes(c, 'r')) out += renderRun(ic, fnRef);
		} else if (name === 'hyperlink') {
			const rid = c.attrs['r:id'] ?? c.attrs.id;
			const url = rid ? rels.get(rid) : undefined;
			const label = childNodes(c, 'r').map((r) => renderRun(r, fnRef)).join('');
			out += url ? `[${label || url}](${url})` : label;
		}
	}
	return out.replace(/\*\*\*\*/g, '').replace(/\*\*/g, (m) => m);
}

function headingLevel(p: XmlNode): number {
	const pPr = firstChild(p, 'pPr');
	const pStyle = pPr ? firstChild(pPr, 'pStyle') : null;
	const val = pStyle?.attrs['w:val'] ?? pStyle?.attrs.val ?? '';
	if (/^Title$/i.test(val)) return 1;
	const m = /^Heading(\d)$/i.exec(val);
	if (m) return Math.min(6, Number(m[1]) + 1);
	return 0;
}

function readNotes(xml: string, tag: 'footnote' | 'endnote', rels: Map<string, string>): Map<string, string> {
	const map = new Map<string, string>();
	if (!xml) return map;
	const root = parseXml(xml);
	const wrapper = firstChild(root, `${tag}s`);
	if (!wrapper) return map;
	for (const n of childNodes(wrapper, tag)) {
		const id = n.attrs['w:id'] ?? n.attrs.id;
		const type = n.attrs['w:type'] ?? n.attrs.type;
		if (!id || type === 'separator' || type === 'continuationSeparator') continue;
		const paras = childNodes(n, 'p').map((p) => renderParagraph(p, rels).trim()).filter(Boolean);
		map.set(id, paras.join('\n\n'));
	}
	return map;
}

/** Convert a `.docx` file's raw bytes into Markdown with Bluebook-ready footnotes. */
export function importDocx(bytes: Uint8Array): string {
	const files = unzipSync(bytes);
	const docXml = decodeUtf8(files['word/document.xml']);
	if (!docXml) throw new Error('Not a valid .docx file (missing word/document.xml).');

	const rels = readRels(decodeUtf8(files['word/_rels/document.xml.rels']));
	const fnRels = readRels(decodeUtf8(files['word/_rels/footnotes.xml.rels']));
	const enRels = readRels(decodeUtf8(files['word/_rels/endnotes.xml.rels']));
	const rawFootnotes = readNotes(decodeUtf8(files['word/footnotes.xml']), 'footnote', fnRels);
	const rawEndnotes = readNotes(decodeUtf8(files['word/endnotes.xml']), 'endnote', enRels);

	const emittedNotes: { num: number; body: string }[] = [];
	const fnRef = (id: string, kind: 'fn' | 'en'): string => {
		const src = kind === 'fn' ? rawFootnotes : rawEndnotes;
		const body = src.get(id);
		if (body === undefined) return '';
		const num = emittedNotes.length + 1;
		emittedNotes.push({ num, body });
		return `[^${num}]`;
	};

	const root = parseXml(docXml);
	const documentEl = firstChild(root, 'document');
	const bodyEl = documentEl ? firstChild(documentEl, 'body') : null;
	if (!bodyEl) return '';

	const blocks: string[] = [];
	for (const node of bodyEl.children) {
		if (typeof node === 'string') continue;
		const name = localName(node.tag);
		if (name === 'p') {
			const h = headingLevel(node);
			const text = renderParagraph(node, rels, fnRef).trim();
			if (!text) continue;
			if (h > 0) {
				const cleanHeading = stripHeadingNumber(text.replace(/\*\*/g, '').trim());
				blocks.push(`${'#'.repeat(h)} ${cleanHeading}`);
			} else {
				const pPr = firstChild(node, 'pPr');
				const hasNum = !!(pPr && firstChild(pPr, 'numPr'));
				blocks.push(hasNum ? `- ${text}` : text);
			}
		} else if (name === 'tbl') {
			const rows = childNodes(node, 'tr').map((tr) =>
				childNodes(tr, 'tc').map((tc) =>
					childNodes(tc, 'p').map((p) => renderParagraph(p, rels, fnRef).trim()).filter(Boolean).join('<br>'),
				),
			);
			if (rows.length > 0) {
				const cols = Math.max(...rows.map((r) => r.length));
				const padRow = (r: string[]) => `| ${Array.from({ length: cols }, (_, i) => (r[i] ?? '').replace(/\|/g, '\\|')).join(' | ')} |`;
				const delim = `| ${Array.from({ length: cols }, () => '---').join(' | ')} |`;
				blocks.push([padRow(rows[0]!), delim, ...rows.slice(1).map(padRow)].join('\n'));
			}
		}
	}

	const fnSection = emittedNotes.length > 0
		? `\n\n${emittedNotes.map((n) => `[^${n.num}]: ${n.body}`).join('\n')}`
		: '';
	return `${blocks.join('\n\n')}${fnSection}\n`;
}
