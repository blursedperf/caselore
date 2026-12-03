/**
 * Footnote scanning, bottom tidying, sequential renumbering, and automatic `supra note X` /
 * `infra note X` cross-reference remapping.
 */

export interface FootnoteRef {
	label: string;
	from: number;
	to: number;
	inline: boolean;
	inlineBody?: string;
}

export interface FootnoteDef {
	label: string;
	from: number;
	to: number;
	bodyFrom: number;
	bodyTo: number;
	body: string;
}

export interface ScannedFootnotes {
	refs: FootnoteRef[];
	defs: FootnoteDef[];
	/** Map from footnote label to 1-based reading order number. */
	order: Map<string, number>;
	/** Character offset where body text ends before YAML frontmatter is skipped. */
	bodyStart: number;
}

/** Compute protected spans (YAML frontmatter, fenced code blocks, %%comments%%, inline code) to skip. */
export function excludedRanges(doc: string): [number, number][] {
	const ranges: [number, number][] = [];
	let pos = 0;
	if (doc.startsWith('---\n') || doc.startsWith('---\r\n')) {
		const m = /^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?:\r?\n|$)/.exec(doc);
		if (m) {
			ranges.push([0, m[0].length]);
			pos = m[0].length;
		}
	}
	const lines = doc.slice(pos).split('\n');
	let offset = pos;
	let fence: string | null = null;
	let fenceStart = 0;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!;
		const end = offset + line.length + (i < lines.length - 1 ? 1 : 0);
		const fm = /^\s*(`{3,}|~{3,})/.exec(line);
		if (fm) {
			if (!fence) {
				fence = fm[1]!;
				fenceStart = offset;
			} else if (fm[1]![0] === fence[0] && fm[1]!.length >= fence.length) {
				ranges.push([fenceStart, end]);
				fence = null;
			}
		}
		offset = end;
	}
	if (fence) ranges.push([fenceStart, doc.length]);

	// %%comments%% and inline `code` outside already-excluded ranges
	for (const re of [/%%[\s\S]*?%%/g, /`+[^`\n]+`+/g]) {
		for (const m of doc.matchAll(re)) {
			const s = m.index ?? 0;
			const e = s + m[0].length;
			if (!inRanges(s, ranges)) ranges.push([s, e]);
		}
	}
	ranges.sort((a, b) => a[0] - b[0]);
	return ranges;
}

export function inRanges(pos: number, ranges: [number, number][]): boolean {
	for (const [a, b] of ranges) {
		if (pos < a) return false;
		if (pos >= a && pos < b) return true;
	}
	return false;
}

/** Scan all footnote definitions (`[^label]: ...`) and references (`[^label]` and `^[inline]`). */
export function scanFootnotes(doc: string): ScannedFootnotes {
	const skip = excludedRanges(doc);
	const bodyStart = skip.length > 0 && skip[0]![0] === 0 ? skip[0]![1] : 0;
	const defs: FootnoteDef[] = [];
	const defLineRanges: [number, number][] = [];

	const lines = doc.split('\n');
	let offset = 0;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!;
		const lineEnd = offset + line.length;
		if (!inRanges(offset, skip)) {
			const dm = /^\[\^([^\]]+)\]:[ \t]*(.*)$/.exec(line);
			if (dm) {
				const label = dm[1]!;
				const prefixLen = dm[0].length - dm[2]!.length;
				const bodyFrom = offset + prefixLen;
				let end = lineEnd;
				let j = i + 1;
				while (j < lines.length) {
					const next = lines[j]!;
					if (/^(?:[ \t]{2,}|\t)\S/.test(next)) {
						end += 1 + next.length;
						j++;
					} else if (next.trim() === '' && j + 1 < lines.length && /^(?:[ \t]{2,}|\t)\S/.test(lines[j + 1]!)) {
						end += 1 + next.length;
						j++;
					} else {
						break;
					}
				}
				const body = doc.slice(bodyFrom, end);
				defs.push({ label, from: offset, to: end, bodyFrom, bodyTo: end, body });
				defLineRanges.push([offset, end]);
				offset = end + (j < lines.length ? 1 : 0);
				i = j - 1;
				continue;
			}
		}
		offset = lineEnd + (i < lines.length - 1 ? 1 : 0);
	}

	const refs: FootnoteRef[] = [];
	const combinedSkip = [...skip, ...defLineRanges].sort((a, b) => a[0] - b[0]);

	// Standard [^label] references
	for (const m of doc.matchAll(/\[\^([^\]]+)\](?!:)/g)) {
		const from = m.index ?? 0;
		if (inRanges(from, combinedSkip)) continue;
		refs.push({ label: m[1]!, from, to: from + m[0].length, inline: false });
	}
	// Inline ^[body] footnotes
	for (const m of doc.matchAll(/\^\[([^\]]+)\]/g)) {
		const from = m.index ?? 0;
		if (inRanges(from, combinedSkip)) continue;
		refs.push({ label: `__inline_${from}`, from, to: from + m[0].length, inline: true, inlineBody: m[1]! });
	}
	refs.sort((a, b) => a.from - b.from);

	const order = new Map<string, number>();
	let n = 1;
	for (const r of refs) {
		if (!order.has(r.label)) order.set(r.label, n++);
	}
	return { refs, defs, order, bodyStart };
}

/** Update `supra note X` / `infra note X` references when footnote numbers change. */
export function remapCrossReferences(text: string, oldToNew: Map<number, number>): string {
	if (oldToNew.size === 0) return text;
	return text.replace(/(\b(?:supra|infra)\*?\s+note\s+)(\d+)\b/gi, (full, prefix: string, num: string) => {
		const mapped = oldToNew.get(Number(num));
		return mapped !== undefined ? `${prefix}${mapped}` : full;
	});
}

/**
 * Tidy footnotes: collect definitions at the bottom of the note (before any Table of Authorities /
 * Bibliography heading), convert inline `^[...]` footnotes, optionally renumber sequentially `1..N`,
 * and remap `supra note X` / `infra note X` cross-references.
 */
export function tidyFootnotes(doc: string, renumber = true): { text: string; changed: boolean } {
	const scan = scanFootnotes(doc);
	if (scan.refs.length === 0 && scan.defs.length === 0) return { text: doc, changed: false };

	const defByLabel = new Map<string, FootnoteDef>();
	for (const d of scan.defs) {
		if (!defByLabel.has(d.label)) defByLabel.set(d.label, d);
	}

	// Build label remapping
	const labelMap = new Map<string, string>();
	const numMap = new Map<number, number>();
	const orderedLabels: string[] = [];
	let seq = 1;
	for (const r of scan.refs) {
		if (!labelMap.has(r.label)) {
			const nextLabel = renumber || r.inline ? String(seq) : r.label;
			labelMap.set(r.label, nextLabel);
			if (/^\d+$/.test(r.label) && /^\d+$/.test(nextLabel) && Number(r.label) !== Number(nextLabel)) {
				numMap.set(Number(r.label), Number(nextLabel));
			}
			orderedLabels.push(r.label);
			seq++;
		}
	}
	// Keep unreferenced definitions at the end so nothing is ever lost.
	for (const d of scan.defs) {
		if (!labelMap.has(d.label)) {
			labelMap.set(d.label, d.label);
			orderedLabels.push(d.label);
		}
	}

	// Remove old definitions and rewrite references from back to front.
	type Edit = { from: number; to: number; insert: string };
	const edits: Edit[] = [];
	for (const d of scan.defs) {
		let to = d.to;
		if (doc[to] === '\n') to++;
		edits.push({ from: d.from, to, insert: '' });
	}
	for (const r of scan.refs) {
		const next = labelMap.get(r.label) ?? r.label;
		edits.push({ from: r.from, to: r.to, insert: `[^${next}]` });
	}
	edits.sort((a, b) => b.from - a.from);

	let body = doc;
	for (const e of edits) body = body.slice(0, e.from) + e.insert + body.slice(e.to);

	// Rebuild definitions block
	const defLines: string[] = [];
	for (const orig of orderedLabels) {
		const nextLabel = labelMap.get(orig) ?? orig;
		const inlineRef = scan.refs.find((r) => r.inline && r.label === orig);
		const rawBody = inlineRef ? (inlineRef.inlineBody ?? '') : (defByLabel.get(orig)?.body ?? '');
		const updatedBody = remapCrossReferences(rawBody, numMap);
		defLines.push(`[^${nextLabel}]: ${updatedBody}`);
	}

	const block = defLines.join('\n');
	// Insert before any trailing Table of Authorities / Bibliography heading if present.
	const backMatter = /\n(?=#{1,2}\s+(?:Table of Authorities|Bibliography)\b)/i.exec(body);
	let result: string;
	if (backMatter && backMatter.index !== undefined) {
		const before = body.slice(0, backMatter.index).replace(/\n+$/, '');
		const after = body.slice(backMatter.index).replace(/^\n+/, '');
		result = `${before}\n\n${block}\n\n${after}`;
	} else {
		result = `${body.replace(/\n+$/, '')}\n\n${block}\n`;
	}
	return { text: result, changed: result !== doc };
}
