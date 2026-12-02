/**
 * Markdown (GFM) tables as data: find the one at a line, read it, change it, and write it back tidily with its
 * columns lined up. Pure (no editor, no DOM), tested on its own; tables-editor.ts draws and edits them.
 *
 *   | Case | Year |
 *   | --- | ---: |
 *   | Mabo | 1992 |
 */

export type Align = 'left' | 'center' | 'right' | null;

export interface Table {
	header: string[];
	aligns: Align[];
	rows: string[][];
}

const DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/** The cells of one table line ("| a | b |" → ["a", "b"]); `\|` stays in a cell. */
export function splitRow(line: string): string[] {
	let s = line.trim();
	if (s.startsWith('|')) s = s.slice(1);
	if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
	const cells: string[] = [];
	let cell = '';
	for (let i = 0; i < s.length; i++) {
		const ch = s[i]!;
		if (ch === '\\' && s[i + 1] === '|') { cell += '\\|'; i++; continue; }
		if (ch === '|') { cells.push(cell.trim()); cell = ''; continue; }
		cell += ch;
	}
	cells.push(cell.trim());
	return cells;
}

/** Whether `line` could be a row of a table (it has a pipe outside code). */
export function isTableLine(line: string): boolean {
	return /\|/.test(line) && line.trim() !== '';
}

/** Whether lines[i] and lines[i + 1] start a table: a row, then a delimiter row with as many cells. */
function startsTable(lines: string[], i: number): boolean {
	const head = lines[i];
	const delim = lines[i + 1];
	if (head === undefined || delim === undefined || !isTableLine(head) || !DELIMITER.test(delim)) return false;
	return splitRow(head).length === splitRow(delim).length;
}

/** Return a boolean array marking lines inside YAML frontmatter or fenced code blocks (not live tables). */
function skippedLines(lines: string[]): boolean[] {
	const skip = new Array<boolean>(lines.length).fill(false);
	let i = 0;
	if (lines[0]?.trim() === '---') {
		for (let j = 1; j < lines.length; j++) {
			if (/^(?:---|\.\.\.)\s*$/.test(lines[j]!)) {
				for (let k = 0; k <= j; k++) skip[k] = true;
				i = j + 1;
				break;
			}
		}
	}
	let fence: string | null = null;
	for (; i < lines.length; i++) {
		const m = /^\s*(`{3,}|~{3,})/.exec(lines[i]!);
		if (m) {
			const mark = m[1]!;
			if (!fence) { fence = mark; skip[i] = true; continue; }
			if (mark[0] === fence[0] && mark.length >= fence.length) { fence = null; skip[i] = true; continue; }
		}
		if (fence) skip[i] = true;
	}
	return skip;
}

/** The table that line `n` (0-based) is part of: its first and last line, or null. */
export function tableAt(lines: string[], n: number): { from: number; to: number } | null {
	if (!isTableLine(lines[n] ?? '')) return null;
	const skip = skippedLines(lines);
	if (skip[n]) return null;
	let from = n;
	while (from > 0 && !skip[from - 1] && isTableLine(lines[from - 1]!)) from--;
	// The header is the line before the delimiter row.
	for (let h = from; h <= n; h++) {
		if (!skip[h] && !skip[h + 1] && startsTable(lines, h)) {
			let to = h + 1;
			while (to + 1 < lines.length && !skip[to + 1] && isTableLine(lines[to + 1]!)) to++;
			return n >= h ? { from: h, to } : null;
		}
	}
	return null;
}

/** Every table in `lines`, top to bottom (skipping frontmatter and fenced code blocks). */
export function allTables(lines: string[]): { from: number; to: number }[] {
	const out: { from: number; to: number }[] = [];
	const skip = skippedLines(lines);
	for (let i = 0; i < lines.length - 1; i++) {
		if (skip[i] || skip[i + 1] || !startsTable(lines, i)) continue;
		let to = i + 1;
		while (to + 1 < lines.length && !skip[to + 1] && isTableLine(lines[to + 1]!)) to++;
		out.push({ from: i, to });
		i = to;
	}
	return out;
}

export function parseTable(lines: string[]): Table {
	const header = splitRow(lines[0] ?? '');
	const aligns = splitRow(lines[1] ?? '').map((d): Align => {
		const l = d.startsWith(':');
		const r = d.endsWith(':');
		return l && r ? 'center' : r ? 'right' : l ? 'left' : null;
	});
	const width = header.length;
	const rows = lines.slice(2).map((l) => {
		const cells = splitRow(l);
		return Array.from({ length: width }, (_, i) => cells[i] ?? '');
	});
	return { header, aligns: Array.from({ length: width }, (_, i) => aligns[i] ?? null), rows };
}

/** Characters a cell takes on screen, roughly (wide characters count twice). */
function width(s: string): number {
	let w = 0;
	for (const ch of s) w += /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/.test(ch) ? 2 : 1;
	return w;
}

/** The table written back with its columns lined up. */
export function formatTable(t: Table): string[] {
	const cols = t.header.length;
	const widths = Array.from({ length: cols }, (_, c) => Math.max(3, width(t.header[c] ?? ''), ...t.rows.map((r) => width(r[c] ?? ''))));
	const pad = (s: string, c: number) => {
		const gap = widths[c]! - width(s);
		if (t.aligns[c] === 'right') return ' '.repeat(gap) + s;
		if (t.aligns[c] === 'center') return ' '.repeat(Math.floor(gap / 2)) + s + ' '.repeat(Math.ceil(gap / 2));
		return s + ' '.repeat(gap);
	};
	const line = (cells: string[]) => `| ${cells.map((s, c) => pad(s, c)).join(' | ')} |`;
	const delim = `| ${widths.map((w, c) => {
		const a = t.aligns[c];
		if (a === 'center') return `:${'-'.repeat(w - 2)}:`;
		if (a === 'right') return `${'-'.repeat(w - 1)}:`;
		if (a === 'left') return `:${'-'.repeat(w - 1)}`;
		return '-'.repeat(w);
	}).join(' | ')} |`;
	return [line(t.header), delim, ...t.rows.map(line)];
}

/** A new empty row after body row `after` (-1: first). */
export function addRow(t: Table, after: number): Table {
	const rows = [...t.rows];
	rows.splice(after + 1, 0, t.header.map(() => ''));
	return { ...t, rows };
}

/** A new empty column after column `after` (-1: first). */
export function addColumn(t: Table, after: number, name = ''): Table {
	const at = after + 1;
	const ins = <T>(list: T[], v: T) => { const out = [...list]; out.splice(at, 0, v); return out; };
	return { header: ins(t.header, name), aligns: ins(t.aligns, null as Align), rows: t.rows.map((r) => ins(r, '')) };
}

export function deleteRow(t: Table, row: number): Table {
	return { ...t, rows: t.rows.filter((_, i) => i !== row) };
}

export function deleteColumn(t: Table, col: number): Table {
	if (t.header.length <= 1) return t;
	const del = <T>(list: T[]) => list.filter((_, i) => i !== col);
	return { header: del(t.header), aligns: del(t.aligns), rows: t.rows.map(del) };
}

/** Move body row `from` to index `to` (0-based). */
export function moveRow(t: Table, from: number, to: number): Table {
	if (from === to || from < 0 || from >= t.rows.length || to < 0 || to >= t.rows.length) return t;
	const rows = t.rows.map((r) => [...r]);
	const [item] = rows.splice(from, 1);
	rows.splice(to, 0, item!);
	return { ...t, rows };
}

/** Move column `from` to index `to` (0-based), keeping its header, alignment, and cells together. */
export function moveColumn(t: Table, from: number, to: number): Table {
	const cols = t.header.length;
	if (from === to || from < 0 || from >= cols || to < 0 || to >= cols) return t;
	const reorder = <T>(list: T[]) => {
		const out = [...list];
		const [item] = out.splice(from, 1);
		out.splice(to, 0, item!);
		return out;
	};
	return { header: reorder(t.header), aligns: reorder(t.aligns), rows: t.rows.map(reorder) };
}

/** Insert a copy of body row `row` directly below it. */
export function duplicateRow(t: Table, row: number): Table {
	if (row < 0 || row >= t.rows.length) return t;
	const rows = t.rows.map((r) => [...r]);
	rows.splice(row + 1, 0, [...t.rows[row]!]);
	return { ...t, rows };
}

/** Strip inline Markdown marks for natural column sorting (`**Mabo**` sorts under M, not `*`). */
function sortKey(cell: string): string {
	return cell
		.replace(/<br\s*\/?>/gi, ' ')
		.replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, '$2')
		.replace(/\[\[([^\]]+)\]\]/g, '$1')
		.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
		.replace(/[*_~`==]/g, '')
		.trim();
}

/** Sort body rows by column `col` (case-insensitive, numeric-aware; blank cells always go last). */
export function sortByColumn(t: Table, col: number, dir: 'asc' | 'desc' = 'asc'): Table {
	if (col < 0 || col >= t.header.length || t.rows.length < 2) return t;
	const factor = dir === 'asc' ? 1 : -1;
	const rows = t.rows.map((r) => [...r]).sort((a, b) => {
		const ka = sortKey(a[col] ?? '');
		const kb = sortKey(b[col] ?? '');
		if (!ka && !kb) return 0;
		if (!ka) return 1;
		if (!kb) return -1;
		return ka.localeCompare(kb, undefined, { numeric: true, sensitivity: 'base' }) * factor;
	});
	return { ...t, rows };
}

/** The column the character at `ch` in a table line is in (0-based). */
export function columnAt(line: string, ch: number): number {
	let col = -1;
	const lead = line.length - line.trimStart().length;
	const starts = line.trimStart().startsWith('|');
	if (!starts) col = 0;
	for (let i = 0; i < Math.min(ch, line.length); i++) {
		if (line[i] === '\\' && line[i + 1] === '|') { i++; continue; }
		if (line[i] === '|' && i >= lead) col++;
	}
	return Math.max(0, col);
}

/** Where the text of column `col` starts in a formatted table line ("| ab | cd |", 1 → 7). */
export function cellStart(line: string, col: number): number {
	let seen = line.trimStart().startsWith('|') ? -1 : 0;
	if (seen === 0 && col === 0) return line.length - line.trimStart().length;
	for (let i = 0; i < line.length; i++) {
		if (line[i] === '\\' && line[i + 1] === '|') { i++; continue; }
		if (line[i] !== '|') continue;
		seen++;
		if (seen === col) {
			let j = i + 1;
			while (line[j] === ' ') j++;
			return Math.min(j, line.length);
		}
	}
	return line.length;
}

/** A block of cells, corner to corner (row -1: the header). Either corner may come first. */
export interface CellRange { a: { row: number; col: number }; b: { row: number; col: number } }

/** A range's first and last row and column. */
export function rangeBounds(r: CellRange): { top: number; bottom: number; left: number; right: number } {
	return { top: Math.min(r.a.row, r.b.row), bottom: Math.max(r.a.row, r.b.row), left: Math.min(r.a.col, r.b.col), right: Math.max(r.a.col, r.b.col) };
}

const cellOf = (t: Table, row: number, col: number) => (row < 0 ? t.header[col] : t.rows[row]?.[col]) ?? '';

/** The cells of a range as Markdown, row by row: [["Mabo", "1992"], …]. */
export function rangeCells(t: Table, r: CellRange): string[][] {
	const { top, bottom, left, right } = rangeBounds(r);
	const out: string[][] = [];
	for (let row = top; row <= bottom; row++) {
		const line: string[] = [];
		for (let col = left; col <= right; col++) line.push(cellOf(t, row, col));
		out.push(line);
	}
	return out;
}

/** A range's cells as text a spreadsheet pastes: tabs between cells, a line per row. */
export function rangeText(t: Table, r: CellRange): string {
	return rangeCells(t, r).map((line) => line.join('\t')).join('\n');
}

/** Cells copied from a spreadsheet or a table (tabs between cells, a line per row) as rows of Markdown cells. */
export function parseCells(text: string): string[][] {
	const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
	return lines.map((l) => l.split('\t').map((c) => c.trim().replace(/(?<!\\)\|/g, '\\|')));
}

/** The table with every cell in the range emptied. */
export function clearRange(t: Table, r: CellRange): Table {
	return fillRange(t, r, [['']]);
}

/**
 * The table with `cells` written in from the range's top left corner, adding rows and columns when they run past the
 * table. One cell written over a larger range fills every cell of it.
 */
export function fillRange(t: Table, r: CellRange, cells: string[][]): Table {
	const { top, bottom, left, right } = rangeBounds(r);
	const one = cells.length === 1 && cells[0]!.length === 1;
	const height = one ? bottom - top + 1 : cells.length;
	const width = one ? right - left + 1 : Math.max(...cells.map((l) => l.length));
	let next: Table = { ...t, header: [...t.header], aligns: [...t.aligns], rows: t.rows.map((l) => [...l]) };
	while (next.header.length < left + width) next = addColumn(next, next.header.length - 1);
	while (next.rows.length - 1 < top + height - 1) next = addRow(next, next.rows.length - 1);
	for (let i = 0; i < height; i++) {
		for (let j = 0; j < width; j++) {
			const v = one ? cells[0]![0]! : cells[i]?.[j];
			if (v === undefined) continue;
			const row = top + i;
			if (row < 0) next.header[left + j] = v;
			else next.rows[row]![left + j] = v;
		}
	}
	return next;
}
