/**
 * Tables in the editor. In live preview a table stays drawn as a table, also while you type in it: each cell is
 * edited in place (showing its Markdown while it has the cursor) and every keystroke is written back to the note
 * with the columns lined up. Tab / Shift+Tab and the arrow keys move between cells, Enter goes down a row (adding one
 * at the foot), Escape leaves the table; the arrow keys enter it from the lines around it. The + at the right edge
 * and foot add a column or a row. In source mode the Markdown shows, and Tab and Shift+Tab go to the next and
 * previous cell, tidying the table. Commands add and delete rows and columns (see TableOp) in both.
 *
 * A block of cells is selected by dragging across them, Shift+clicking, or Shift and the arrow keys from a cell's edge
 * (⌘A twice: the whole table). Delete clears the block (or deletes the table, when it is all of it), copying gives it as tab-separated text (what spreadsheets paste),
 * and pasting such text fills the block from its top left corner, growing the table to fit. Right-clicking a cell or
 * block opens the table's menu (tableCellsAt gives what it acts on).
 */
import { Annotation, type ChangeDesc, type ChangeSpec, type EditorState, type Text, type Extension, Prec, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType, keymap } from '@codemirror/view';
import { redo, undo } from '@codemirror/commands';
import { setIcon } from './icons';
import { renderInlineInto } from './markdown-render';
import { type Align, type CellRange, type Table, addColumn, addRow, allTables, cellStart, clearRange, columnAt, deleteColumn, deleteRow, duplicateRow, fillRange, formatTable, moveColumn, moveRow, parseCells, parseTable, rangeBounds, rangeCells, rangeText, sortByColumn } from './tables';

export type TableOp =
	| 'row-below' | 'row-above' | 'column-right' | 'column-left'
	| 'delete-row' | 'delete-column' | 'delete-table' | 'format'
	| 'move-row-up' | 'move-row-down' | 'move-column-left' | 'move-column-right'
	| 'duplicate-row' | 'sort-asc' | 'sort-desc'
	| 'next-cell' | 'previous-cell';

interface Here { from: number; to: number; table: Table; row: number; col: number }

const tableRangeCache = new WeakMap<Text, { from: number; to: number }[]>();

/** Cached 0-based line spans of every Markdown table in `doc`. */
function cachedTables(doc: Text): { from: number; to: number }[] {
	let cached = tableRangeCache.get(doc);
	if (!cached) {
		cached = allTables(doc.toString().split('\n'));
		tableRangeCache.set(doc, cached);
	}
	return cached;
}

/** Find the cached table span containing 0-based line `lineIndex`, if any. */
function findTableRange(doc: Text, lineIndex: number): { from: number; to: number } | null {
	for (const t of cachedTables(doc)) {
		if (lineIndex < t.from) break;
		if (lineIndex <= t.to) return t;
	}
	return null;
}

/** Read lines `from..to` (0-based, inclusive) directly from `doc`. */
function docLines(doc: Text, from: number, to: number): string[] {
	const out: string[] = [];
	for (let i = from; i <= to; i++) out.push(doc.line(i + 1).text);
	return out;
}

/** The table at the cursor: its lines (0-based), contents, and the cell (row -1 for the header). */
export function tableHere(state: EditorState): Here | null {
	const line = state.doc.lineAt(state.selection.main.head);
	if (!line.text.includes('|')) return null;
	const n = line.number - 1;
	const at = findTableRange(state.doc, n);
	if (!at) return null;
	const table = parseTable(docLines(state.doc, at.from, at.to));
	const row = n === at.from || n === at.from + 1 ? -1 : n - at.from - 2;
	const col = Math.min(table.header.length - 1, columnAt(line.text, state.selection.main.head - line.from));
	return { ...at, table, row, col };
}

/**
 * The changes that turn lines `from`..`to` (0-based) into `text`: only the characters that differ, line by line where
 * the line count is the same, so undo history and anything mapped through the change (marks, the scroll anchor) move
 * no more than the edit did.
 */
export function tableChanges(doc: Text, from: number, to: number, text: string[]): ChangeSpec[] {
	const diff = (start: number, old: string, next: string): ChangeSpec[] => {
		let a = 0;
		while (a < old.length && a < next.length && old[a] === next[a]) a++;
		let b = 0;
		while (b < old.length - a && b < next.length - a && old[old.length - 1 - b] === next[next.length - 1 - b]) b++;
		return a === old.length && a === next.length ? [] : [{ from: start + a, to: start + old.length - b, insert: next.slice(a, next.length - b) }];
	};
	if (to - from + 1 === text.length) return text.flatMap((l, i) => { const line = doc.line(from + i + 1); return diff(line.from, line.text, l); });
	const start = doc.line(from + 1).from;
	return diff(start, doc.sliceString(start, doc.line(to + 1).to), text.join('\n'));
}

/**
 * Take the table on lines `from`..`to` (0-based) out of the note, with a blank line around it when there was one on
 * each side (so the paragraphs either side stay one blank line apart), and put the cursor where it was.
 */
export function deleteTable(view: EditorView, t: { from: number; to: number }): void {
	const doc = view.state.doc;
	const blank = (n: number) => n >= 1 && n <= doc.lines && doc.line(n).text.trim() === '';
	let start = doc.line(t.from + 1).from;
	let end = doc.line(t.to + 1).to;
	if (t.to + 2 <= doc.lines) end += 1; // the line break after it
	else if (t.from > 0) start -= 1; // the last lines of the note: the line break before it
	if (blank(t.from) && blank(t.to + 2)) end = Math.min(doc.length, doc.line(t.to + 2).to + 1);
	view.dispatch({ changes: { from: start, to: end }, selection: { anchor: start }, userEvent: 'delete.table' });
	view.focus();
}

/** Whether a range is every cell of the table. */
const wholeTable = (t: Table, r: CellRange) => {
	const b = rangeBounds(r);
	return b.top === -1 && b.bottom === t.rows.length - 1 && b.left === 0 && b.right === t.header.length - 1;
};

/** Write `t` over lines `from`..`to` and put the cursor in cell (`row`, `col`) (row -1: the header). */
function write(view: EditorView, from: number, to: number, t: Table, row: number, col: number): void {
	const doc = view.state.doc;
	const text = formatTable(t);
	const start = doc.line(from + 1).from;
	const lineNo = row < 0 ? 0 : row + 2;
	const before = text.slice(0, lineNo).reduce((sum, l) => sum + l.length + 1, 0);
	const anchor = start + before + cellStart(text[lineNo]!, col);
	view.dispatch({ changes: tableChanges(doc, from, to, text), selection: { anchor }, scrollIntoView: true, userEvent: 'input.table' });
}

/** Do `op` on the table at the cursor; false when the cursor is not in one. */
export function tableOp(view: EditorView, op: TableOp): boolean {
	const h = tableHere(view.state);
	if (!h) return false;
	const { from, to, table: t, row, col } = h;
	const cols = t.header.length;
	switch (op) {
		case 'row-below': write(view, from, to, addRow(t, row), row + 1, col); break;
		case 'row-above': write(view, from, to, addRow(t, Math.max(-1, row - 1)), Math.max(0, row), col); break;
		case 'column-right': write(view, from, to, addColumn(t, col), row, col + 1); break;
		case 'column-left': write(view, from, to, addColumn(t, col - 1), row, col); break;
		case 'delete-row': if (row >= 0) write(view, from, to, deleteRow(t, row), Math.min(row, t.rows.length - 2), col); break;
		case 'delete-column': if (cols > 1) write(view, from, to, deleteColumn(t, col), row, Math.min(col, cols - 2)); break;
		case 'delete-table': deleteTable(view, h); break;
		case 'format': write(view, from, to, t, row, col); break;
		case 'move-row-up': if (row > 0) write(view, from, to, moveRow(t, row, row - 1), row - 1, col); break;
		case 'move-row-down': if (row >= 0 && row < t.rows.length - 1) write(view, from, to, moveRow(t, row, row + 1), row + 1, col); break;
		case 'move-column-left': if (col > 0) write(view, from, to, moveColumn(t, col, col - 1), row, col - 1); break;
		case 'move-column-right': if (col < cols - 1) write(view, from, to, moveColumn(t, col, col + 1), row, col + 1); break;
		case 'duplicate-row': if (row >= 0) write(view, from, to, duplicateRow(t, row), row + 1, col); break;
		case 'sort-asc': write(view, from, to, sortByColumn(t, col, 'asc'), row, col); break;
		case 'sort-desc': write(view, from, to, sortByColumn(t, col, 'desc'), row, col); break;
		case 'next-cell':
			if (col < cols - 1) write(view, from, to, t, row, col + 1);
			else if (row < t.rows.length - 1) write(view, from, to, t, row + 1, 0);
			else write(view, from, to, addRow(t, row), row + 1, 0); // past the last cell: a new row
			break;
		case 'previous-cell':
			if (col > 0) write(view, from, to, t, row, col - 1);
			else if (row > -1) write(view, from, to, t, row - 1, cols - 1);
			else write(view, from, to, t, row, col);
			break;
	}
	return true;
}

/** Tab and Shift+Tab in a table: the next and previous cell. Elsewhere they do what they did. */
export function tableKeymap(): Extension {
	return Prec.high(keymap.of([
		{ key: 'Tab', run: (v) => (tableHere(v.state) ? tableOp(v, 'next-cell') : false) },
		{ key: 'Shift-Tab', run: (v) => (tableHere(v.state) ? tableOp(v, 'previous-cell') : false) },
	]));
}

// -------------------------------------------------------------------------------------------------
// Live preview: tables drawn as tables, edited in place

/** A change made from a cell (typing, or the selection following the cell): the cell keeps the keyboard. */
const fromCell = Annotation.define<boolean>();

/** A cell's Markdown as typed into it: line breaks become <br>, with | kept as text. */
const toSource = (typed: string) => typed.replace(/\r\n?/g, '\n').replace(/\n/g, '<br>').replace(/(?<!\\)\|/g, '\\|');
/** A cell's Markdown as shown while editing it (<br> shows as a line break, \| shows as |). */
const toTyped = (raw: string) => raw.replace(/<br\s*\/?>/gi, '\n').replace(/\\\|/g, '|');

/** Tables whose current focus change should not overwrite CodeMirror's selection (e.g. /table selecting "Column 1"). */
const preserveCmSelection = new WeakSet<HTMLElement>();

/** The table the widget `wrap` draws, as it is in the note now. */
function tableOf(view: EditorView, wrap: HTMLElement): { from: number; to: number; table: Table } | null {
	let pos: number;
	try { pos = view.posAtDOM(wrap); } catch { return null; }
	const doc = view.state.doc;
	const at = findTableRange(doc, doc.lineAt(pos).number - 1);
	return at ? { ...at, table: parseTable(docLines(doc, at.from, at.to)) } : null;
}

const cellEl = (wrap: HTMLElement, row: number, col: number) => wrap.querySelector<HTMLElement>(`[data-row="${row}"][data-col="${col}"]`);
const cellPos = (el: HTMLElement) => ({ row: Number(el.dataset.row), col: Number(el.dataset.col) });

/** Put the keyboard in a cell, the caret at its end (or at `offset`). */
/** Tables being redrawn inside an editor update: their cells' focus must not dispatch until the update is over. */
const redrawing = new WeakSet<HTMLElement>();

function focusCell(wrap: HTMLElement, row: number, col: number, offset?: number, selectEnd?: number): boolean {
	const el = cellEl(wrap, row, col);
	if (!el) return false;
	el.focus({ preventScroll: true });
	el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	const text = el.firstChild;
	const sel = window.getSelection();
	if (sel) {
		const r = document.createRange();
		if (text && text.nodeType === Node.TEXT_NODE) {
			const len = text.textContent!.length;
			const start = Math.max(0, Math.min(offset ?? len, len));
			r.setStart(text, start);
			if (selectEnd !== undefined) r.setEnd(text, Math.max(start, Math.min(selectEnd, len)));
			else r.collapse(true);
		} else {
			r.selectNodeContents(el);
			if (selectEnd === undefined) r.collapse(offset === 0);
		}
		sel.removeAllRanges();
		sel.addRange(r);
	}
	return true;
}

/** Set the text selection inside a plain-text cell element by character offsets. */
function setCellSelection(el: HTMLElement, start: number, end = start): void {
	const text = el.firstChild;
	const sel = window.getSelection();
	if (!sel) return;
	const r = document.createRange();
	if (text && text.nodeType === Node.TEXT_NODE) {
		const len = text.textContent!.length;
		r.setStart(text, Math.max(0, Math.min(start, len)));
		r.setEnd(text, Math.max(0, Math.min(end, len)));
	} else {
		r.selectNodeContents(el);
		r.collapse(start === 0);
	}
	sel.removeAllRanges();
	sel.addRange(r);
}

/** Toggle inline Markdown markers (`**`, `*`, `==`, `` ` ``, `~~`, `[[`/`]]`) around the selection in a focused cell. */
function wrapCellSelection(el: HTMLElement, before: string, after = before): void {
	const text = el.textContent ?? '';
	const a = caretOffset(el);
	const b = focusOffset(el);
	const from = Math.min(a, b);
	const to = Math.max(a, b);
	const bl = before.length;
	const al = after.length;
	const wrappedOutside = from >= bl && text.slice(from - bl, from) === before && text.slice(to, to + al) === after;
	const wrappedInside = to - from >= bl + al && text.slice(from, from + bl) === before && text.slice(to - al, to) === after;
	let next: string;
	let selFrom: number;
	let selTo: number;
	if (wrappedOutside) {
		next = text.slice(0, from - bl) + text.slice(from, to) + text.slice(to + al);
		selFrom = from - bl;
		selTo = to - bl;
	} else if (wrappedInside) {
		next = text.slice(0, from) + text.slice(from + bl, to - al) + text.slice(to);
		selFrom = from;
		selTo = to - bl - al;
	} else {
		next = text.slice(0, from) + before + text.slice(from, to) + after + text.slice(to);
		selFrom = from + bl;
		selTo = to + bl;
	}
	el.textContent = next;
	setCellSelection(el, selFrom, selTo);
	el.dispatchEvent(new InputEvent('input', { bubbles: true }));
}

/**
 * If focus is currently inside an editable Live Preview table cell, wrap or unwrap its text selection with
 * `before`/`after` and return true; otherwise return false so the editor handles the command normally.
 */
export function wrapActiveTableCell(before: string, after = before): boolean {
	const active = typeof document !== 'undefined' ? document.activeElement : null;
	if (!(active instanceof HTMLElement) || active.dataset.row === undefined || !active.closest('.cm-table-widget')) return false;
	wrapCellSelection(active, before, after);
	return true;
}

/** Insert a literal newline (`\n` → `<br>` in Markdown) at the caret in a focused cell. */
function insertCellBreak(el: HTMLElement): void {
	const text = el.textContent ?? '';
	const a = caretOffset(el);
	const b = focusOffset(el);
	const from = Math.min(a, b);
	const to = Math.max(a, b);
	el.textContent = `${text.slice(0, from)}\n${text.slice(to)}`;
	setCellSelection(el, from + 1);
	el.dispatchEvent(new InputEvent('input', { bubbles: true }));
}

/** Whether the collapsed caret sits on the top or bottom visual line of a cell (handles wrapped & multi-line cells). */
function atVerticalEdge(el: HTMLElement, edge: 'top' | 'bottom'): boolean {
	const text = el.textContent ?? '';
	if (!text) return true;
	const sel = window.getSelection();
	if (!sel || !sel.rangeCount || !sel.isCollapsed) return true;
	const caretRange = sel.getRangeAt(0);
	const caretRect = caretRange.getBoundingClientRect();
	if (!caretRect.height) return true;
	const full = document.createRange();
	full.selectNodeContents(el);
	const rects = Array.from(full.getClientRects()).filter((r) => r.height > 0);
	if (rects.length <= 1) return true;
	const tolerance = Math.max(3, caretRect.height * 0.4);
	if (edge === 'top') {
		const minTop = Math.min(...rects.map((r) => r.top));
		return caretRect.top <= minTop + tolerance;
	}
	const maxBottom = Math.max(...rects.map((r) => r.bottom));
	return caretRect.bottom >= maxBottom - tolerance;
}

/** Approximate plain-text character offset for a pointer click inside a rendered cell before raw Markdown replaces it. */
function clickOffsetInCell(el: HTMLElement, x: number, y: number): number | null {
	const raw = toTyped(el.dataset.raw ?? '');
	if (!raw) return 0;
	const visible = el.textContent ?? '';
	if (!visible) return 0;
	let node: Node | null = null;
	let offset = 0;
	const doc = document as Document & {
		caretRangeFromPoint?: (px: number, py: number) => Range | null;
		caretPositionFromPoint?: (px: number, py: number) => { offsetNode: Node; offset: number } | null;
	};
	if (doc.caretRangeFromPoint) {
		const r = doc.caretRangeFromPoint(x, y);
		if (r && el.contains(r.startContainer)) { node = r.startContainer; offset = r.startOffset; }
	} else if (doc.caretPositionFromPoint) {
		const pos = doc.caretPositionFromPoint(x, y);
		if (pos && el.contains(pos.offsetNode)) { node = pos.offsetNode; offset = pos.offset; }
	}
	if (!node) return null;
	const before = document.createRange();
	before.selectNodeContents(el);
	before.setEnd(node, offset);
	const visOffset = before.toString().length;
	if (raw === visible) return visOffset;
	// Proportional mapping keeps the caret near where the user clicked even when Markdown marks expand the string.
	return Math.round((visOffset / Math.max(1, visible.length)) * raw.length);
}

/** Highlight the active column's header while editing a cell so wide tables stay easy to scan. */
function setActiveColumn(wrap: HTMLElement, col: number | null): void {
	for (const th of wrap.querySelectorAll<HTMLElement>('thead th[data-col]')) {
		th.classList.toggle('is-active-col', col !== null && Number(th.dataset.col) === col);
	}
}

/** Where the moving end of the selection (the end Shift+arrow moves) is in a focused cell's text. */
function focusOffset(el: HTMLElement): number {
	const sel = window.getSelection();
	if (!sel || !sel.rangeCount || !el.contains(sel.focusNode)) return el.textContent?.length ?? 0;
	const r = document.createRange();
	r.selectNodeContents(el);
	r.setEnd(sel.focusNode!, sel.focusOffset);
	return r.toString().length;
}

/** Where the caret is in a focused cell's text. */
function caretOffset(el: HTMLElement): number {
	const sel = window.getSelection();
	if (!sel || !sel.rangeCount || !el.contains(sel.anchorNode)) return el.textContent?.length ?? 0;
	const r = document.createRange();
	r.selectNodeContents(el);
	r.setEnd(sel.anchorNode!, sel.anchorOffset);
	return r.toString().length;
}

/** Fill `wrap` with the table: header and body cells, each editable, showing its Markdown rendered until edited. */
function draw(wrap: HTMLElement, t: Table): void {
	wrap.querySelector('table')?.remove();
	const table = document.createElement('table');
	wrap.prepend(table);
	const cell = (tag: 'th' | 'td', raw: string, row: number, col: number) => {
		const el = document.createElement(tag);
		el.contentEditable = 'plaintext-only';
		el.spellcheck = false;
		el.dataset.row = String(row);
		el.dataset.col = String(col);
		el.dataset.raw = raw;
		el.dataset.align = t.aligns[col] ?? '';
		if (t.aligns[col]) el.style.textAlign = t.aligns[col]!;
		if (raw) renderInlineInto(el, raw);
		el.setAttribute('aria-label', row < 0 ? `Column ${col + 1} heading` : `Row ${row + 1}, column ${col + 1}`);
		return el;
	};
	const head = table.createTHead().insertRow();
	t.header.forEach((c, i) => head.appendChild(cell('th', c, -1, i)));
	const body = table.createTBody();
	t.rows.forEach((r, ri) => { const tr = body.insertRow(); r.forEach((c, i) => tr.appendChild(cell('td', c, ri, i))); });
}

// Blocks of cells

/** The block of cells selected in each table, if any. */
const ranges = new WeakMap<HTMLElement, CellRange>();
/** The last focused cell in each table, so the floating toolbar always knows the active row/column. */
const activeCoords = new WeakMap<HTMLElement, { row: number; col: number }>();

/** Sync the floating table toolbar's active alignment and disabled states with the current table and selection. */
function syncToolbar(wrap: HTMLElement, t: Table): void {
	const bar = wrap.querySelector<HTMLElement>('.cm-table-toolbar');
	if (!bar) return;
	const r = ranges.get(wrap);
	const b = r ? rangeBounds(r) : null;
	const at = activeCoords.get(wrap);
	const row = b ? b.top : (at?.row ?? -1);
	const col = b ? b.left : (at?.col ?? 0);
	const left = b ? b.left : col;
	const right = b ? b.right : col;
	const cols = t.header.length;
	const aligns = new Set(t.aligns.slice(left, right + 1));
	const commonAlign = aligns.size === 1 ? [...aligns][0] : undefined;
	const setBtn = (action: string, disabled: boolean, active = false) => {
		const btn = bar.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
		if (!btn) return;
		btn.disabled = disabled;
		btn.classList.toggle('is-active', active);
		btn.setAttribute('aria-pressed', String(active));
	};
	setBtn('align-left', false, commonAlign === 'left');
	setBtn('align-center', false, commonAlign === 'center');
	setBtn('align-right', false, commonAlign === 'right');
	setBtn('move-row-up', !!b || row <= 0);
	setBtn('move-row-down', !!b || row < 0 || row >= t.rows.length - 1);
	setBtn('move-col-left', !!b || col <= 0);
	setBtn('move-col-right', !!b || col >= cols - 1);
	setBtn('sort-col', t.rows.length < 2);
	setBtn('dup-row', !!b || row < 0);
	setBtn('del-row', b ? b.bottom < 0 : row < 0);
	setBtn('del-col', b ? (b.left === 0 && b.right === cols - 1) : cols <= 1);
}

/** The hidden field that has the keyboard while a block is selected: it takes the keys, copy, cut and paste. */
const keysOf = (wrap: HTMLElement) => wrap.querySelector<HTMLTextAreaElement>('.cm-table-keys');

/** Mark the selected cells, and put their text in the hidden field (so copying works however it is asked for). */
function paint(wrap: HTMLElement, t: Table): void {
	let r = ranges.get(wrap);
	if (r) {
		// The table may have shrunk (undo, a row deleted): keep the block inside it.
		const fit = (p: { row: number; col: number }) => ({ row: Math.max(-1, Math.min(t.rows.length - 1, p.row)), col: Math.max(0, Math.min(t.header.length - 1, p.col)) });
		r = { a: fit(r.a), b: fit(r.b) };
		ranges.set(wrap, r);
	}
	const b = r && rangeBounds(r);
	wrap.classList.toggle('has-cell-range', !!b);
	for (const el of wrap.querySelectorAll<HTMLElement>('[data-row]')) {
		const { row, col } = cellPos(el);
		el.classList.toggle('is-selected', !!b && row >= b.top && row <= b.bottom && col >= b.left && col <= b.right);
	}
	const keys = keysOf(wrap);
	syncToolbar(wrap, t);
	if (!keys || !r || !b) return;
	keys.value = rangeText(t, r);
	keys.setAttribute('aria-label', `${b.bottom - b.top + 1} by ${b.right - b.left + 1} cells selected`);
	if (document.activeElement === keys) keys.select();
}

/** Select a block of cells (null: none), the keyboard going to the hidden field. */
function selectRange(wrap: HTMLElement, t: Table, r: CellRange | null): void {
	if (r) ranges.set(wrap, r);
	else ranges.delete(wrap);
	const keys = keysOf(wrap);
	if (r && keys && document.activeElement !== keys) keys.focus({ preventScroll: true });
	paint(wrap, t);
	if (r) cellEl(wrap, r.b.row, r.b.col)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** A block of cells as an HTML table, for pasting into a word processor. */
function rangeHTML(t: Table, r: CellRange): string {
	const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
	return `<table>${rangeCells(t, r).map((line) => `<tr>${line.map((c) => `<td>${esc(c.replace(/\\\|/g, '|'))}</td>`).join('')}</tr>`).join('')}</table>`;
}

/** Write `next` over the table at from..to (lines), keeping the keyboard where it is. */
function replaceTable(view: EditorView, t: { from: number; to: number }, next: Table): void {
	view.dispatch({ changes: tableChanges(view.state.doc, t.from, t.to, formatTable(next)), userEvent: 'input.table', annotations: fromCell.of(true) });
}

/** Write `next` over the table at from..to (lines), the note's selection in cell (row, col). */
function writeTable(view: EditorView, from: number, to: number, next: Table, row: number, col: number, keep: boolean): void {
	const doc = view.state.doc;
	const text = formatTable(next);
	const start = doc.line(from + 1).from;
	const lineNo = row < 0 ? 0 : row + 2;
	const before = text.slice(0, lineNo).reduce((sum, l) => sum + l.length + 1, 0);
	const anchor = start + before + cellStart(text[lineNo]!, col);
	view.dispatch({ changes: tableChanges(doc, from, to, text), selection: { anchor }, userEvent: 'input.table', annotations: fromCell.of(keep) });
}

/** The widget each table's DOM is drawing now (updateDOM hands the DOM on to the next one). */
const owners = new WeakMap<HTMLElement, TableWidget>();
let sizes: ResizeObserver | null = null;

/** Keep the widget drawing `wrap` told its height, as the table is drawn and redrawn. */
function watchHeight(wrap: HTMLElement, widget: TableWidget): void {
	owners.set(wrap, widget);
	sizes ??= new ResizeObserver((entries) => {
		for (const e of entries) {
			const w = owners.get(e.target as HTMLElement);
			if (w) w.height = (e.target as HTMLElement).getBoundingClientRect().height;
		}
	});
	sizes.observe(wrap);
}

export type TableLinkOpener = (link: { type: 'wiki' | 'url'; target: string }, newTab: boolean) => void;

class TableWidget extends WidgetType {
	/**
	 * The height the table was last drawn at (-1: not yet). Each edit makes a new widget, and without this the editor
	 * took the changed table for one line tall until it measured it again, losing its place in the note: the page
	 * jumped down by the table's height when the table ran past the top of the window.
	 */
	height: number;
	constructor(readonly source: string, height = -1, readonly onOpenLink?: TableLinkOpener) { super(); this.height = height; }
	override eq(other: WidgetType): boolean { return other instanceof TableWidget && other.source === this.source; }
	override get estimatedHeight(): number { return this.height; }

	toDOM(view: EditorView): HTMLElement {
		const wrap = document.createElement('div');
		wrap.className = 'cm-table-widget';
		const keys = wrap.appendChild(document.createElement('textarea'));
		keys.className = 'cm-table-keys';
		keys.tabIndex = -1;
		keys.readOnly = true;
		keys.setAttribute('aria-label', 'Selected cells');
		draw(wrap, parseTable(this.source.split('\n')));
		this.wire(view, wrap);
		watchHeight(wrap, this);
		return wrap;
	}

	override destroy(dom: HTMLElement): void {
		sizes?.unobserve(dom);
		owners.delete(dom);
	}

	/**
	 * The note's table changed. Typing in a cell changes only that cell (the rest is lining up), so the cells stay as
	 * they are and keep the caret; anything else (undo, a row added) draws the table again, the keyboard staying in the
	 * same cell.
	 */
	override updateDOM(wrap: HTMLElement): boolean {
		const was = owners.get(wrap);
		if (this.height < 0 && was) this.height = was.height;
		owners.set(wrap, this);
		const t = parseTable(this.source.split('\n'));
		const cells = [...wrap.querySelectorAll<HTMLElement>('[data-row]')];
		const same = cells.length === t.header.length * (t.rows.length + 1) && cells.every((el) => {
			const { row, col } = cellPos(el);
			return (row < 0 ? t.header[col] : t.rows[row]?.[col]) === el.dataset.raw
				&& (t.aligns[col] ?? '') === (el.dataset.align ?? '');
		});
		if (same) { syncToolbar(wrap, t); return true; }
		const active = document.activeElement instanceof HTMLElement && wrap.contains(document.activeElement) ? document.activeElement : null;
		const at = active?.dataset.row !== undefined ? { ...cellPos(active), offset: caretOffset(active) } : null;
		draw(wrap, t);
		paint(wrap, t);
		if (at) {
			const row = Math.min(at.row, t.rows.length - 1);
			const col = Math.min(at.col, t.header.length - 1);
			const el = cellEl(wrap, row, col);
			if (el) {
				el.dataset.editing = 'true';
				el.textContent = toTyped(el.dataset.raw ?? '');
				// Focusing runs focusin at once in WebKit, inside this update: follow() waits for it to end.
				redrawing.add(wrap);
				try { focusCell(wrap, row, col, at.offset); } finally { redrawing.delete(wrap); }
			}
		}
		syncToolbar(wrap, t);
		return true;
	}

	private wire(view: EditorView, wrap: HTMLElement): void {
		const cellOf = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>('[data-row]');
		/** Approximate click offset captured before focusin swaps rendered Markdown for raw text. */
		let pendingClick: { el: HTMLElement; offset: number } | null = null;
		/** Keep the note's selection in the cell being edited, so the table commands (and Alt+Enter) act on it. */
		const follow = (el: HTMLElement) => {
			if (preserveCmSelection.has(wrap)) return;
			const t = tableOf(view, wrap);
			if (!t) return;
			const { row, col } = cellPos(el);
			const line = view.state.doc.line(t.from + 1 + (row < 0 ? 0 : row + 2));
			view.dispatch({ selection: { anchor: line.from + cellStart(line.text, col) }, annotations: fromCell.of(true) });
		};
		/** follow(), but after the editor update in progress when the table is being redrawn (updateDOM). */
		const followSoon = (el: HTMLElement) => {
			if (redrawing.has(wrap)) queueMicrotask(() => { if (el.isConnected) follow(el); });
			else follow(el);
		};
		wrap.addEventListener('mousedown', (e) => {
			if (e.button !== 0 || e.shiftKey || e.metaKey || e.ctrlKey) { pendingClick = null; return; }
			const el = cellOf(e);
			if (!el || el.dataset.editing === 'true') { pendingClick = null; return; }
			const offset = clickOffsetInCell(el, e.clientX, e.clientY);
			pendingClick = offset !== null ? { el, offset } : null;
		}, true);
		wrap.addEventListener('focusin', (e) => {
			const el = cellOf(e);
			if (!el) return;
			const pos = cellPos(el);
			activeCoords.set(wrap, pos);
			setActiveColumn(wrap, pos.col);
			// Editing a cell lets a selected block go, however the cell was reached.
			const t = tableOf(view, wrap);
			if (ranges.has(wrap) && t) selectRange(wrap, t.table, null);
			wrap.classList.add('is-editing');
			// The cell's Markdown while it has the cursor (**bold** rather than bold).
			if (el.dataset.editing !== 'true') {
				el.dataset.editing = 'true';
				el.textContent = toTyped(el.dataset.raw ?? '');
				if (pendingClick && pendingClick.el === el) {
					const offset = pendingClick.offset;
					pendingClick = null;
					requestAnimationFrame(() => { if (document.activeElement === el) setCellSelection(el, offset); });
				}
			}
			pendingClick = null;
			if (t) syncToolbar(wrap, t.table);
			followSoon(el);
		});
		wrap.addEventListener('focusout', (e) => {
			const el = cellOf(e);
			if (!el) return;
			delete el.dataset.editing;
			el.textContent = '';
			if (el.dataset.raw) renderInlineInto(el, el.dataset.raw);
			if (!wrap.contains(e.relatedTarget as Node | null)) {
				wrap.classList.remove('is-editing');
				setActiveColumn(wrap, null);
			}
		});
		wrap.addEventListener('input', (e) => {
			const el = cellOf(e);
			const t = tableOf(view, wrap);
			if (!el || !t) return;
			const { row, col } = cellPos(el);
			const raw = toSource(el.textContent ?? '');
			el.dataset.raw = raw;
			const next: Table = { ...t.table, header: [...t.table.header], rows: t.table.rows.map((r) => [...r]) };
			if (row < 0) next.header[col] = raw;
			else next.rows[row]![col] = raw;
			writeTable(view, t.from, t.to, next, row, col, true);
		});
		wrap.addEventListener('keydown', (e) => {
			const el = cellOf(e);
			const t = tableOf(view, wrap);
			if (!el || !t) return;
			const { row, col } = cellPos(el);
			const cols = t.table.header.length;
			const last = t.table.rows.length - 1;
			const mod = e.metaKey || e.ctrlKey;
			const go = (r: number, c: number, offset?: number) => { e.preventDefault(); focusCell(wrap, r, c, offset); };
			const text = el.textContent ?? '';
			const caret = caretOffset(el);
			if (mod && !e.altKey && (e.key === 'z' || e.key === 'Z' || e.key === 'y')) {
				e.preventDefault();
				if (e.key === 'y' || e.shiftKey) redo(view); else undo(view);
				return;
			}
			// ⌘A with the cell's text all selected already: every cell of the table.
			if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a' && (window.getSelection()?.toString().length ?? 0) === text.length) {
				e.preventDefault();
				selectRange(wrap, t.table, { a: { row: -1, col: 0 }, b: { row: last, col: cols - 1 } });
				return;
			}
			// Inline Markdown formatting right inside the focused cell (Bold, Italics, Highlight, Code, Strikethrough).
			if (mod && !e.altKey) {
				const k = e.key.toLowerCase();
				const mark = !e.shiftKey && k === 'b' ? '**'
					: !e.shiftKey && k === 'i' ? '*'
					: e.shiftKey && k === 'h' ? '=='
					: e.shiftKey && k === 'x' ? '~~'
					: !e.shiftKey && k === '`' ? '`'
					: null;
				if (mark) {
					e.preventDefault();
					e.stopPropagation();
					wrapCellSelection(el, mark);
					return;
				}
			}
			// Alt+Arrows: reorder the current row up/down or column left/right, matching prose line movement.
			if (e.altKey && !mod && !e.shiftKey) {
				if (e.key === 'ArrowUp' && row > 0) {
					e.preventDefault(); e.stopPropagation();
					writeTable(view, t.from, t.to, moveRow(t.table, row, row - 1), row - 1, col, false);
					return;
				}
				if (e.key === 'ArrowDown' && row >= 0 && row < last) {
					e.preventDefault(); e.stopPropagation();
					writeTable(view, t.from, t.to, moveRow(t.table, row, row + 1), row + 1, col, false);
					return;
				}
				if (e.key === 'ArrowLeft' && col > 0) {
					e.preventDefault(); e.stopPropagation();
					writeTable(view, t.from, t.to, moveColumn(t.table, col, col - 1), row, col - 1, false);
					return;
				}
				if (e.key === 'ArrowRight' && col < cols - 1) {
					e.preventDefault(); e.stopPropagation();
					writeTable(view, t.from, t.to, moveColumn(t.table, col, col + 1), row, col + 1, false);
					return;
				}
			}
			if (e.altKey || mod) return; // Alt+Enter and the like: the table commands, through the app's keys.
			// Shift and an arrow from the cell's edge (up and down always): select this cell and the next.
			const step = STEPS[e.key];
			if (e.shiftKey && step) {
				const edge = step[0] !== 0 || (step[1] < 0 ? focusOffset(el) === 0 : focusOffset(el) === text.length);
				if (!edge) return; // selecting the cell's text
				e.preventDefault();
				const to = { row: Math.max(-1, Math.min(last, row + step[0])), col: Math.max(0, Math.min(cols - 1, col + step[1])) };
				selectRange(wrap, t.table, { a: { row, col }, b: to });
				return;
			}
			switch (e.key) {
				case 'Tab':
					if (e.shiftKey) {
						if (col > 0) go(row, col - 1);
						else if (row > -1) go(row - 1, cols - 1);
						else e.preventDefault();
					} else if (col < cols - 1) go(row, col + 1);
					else if (row < last) go(row + 1, 0);
					else { e.preventDefault(); writeTable(view, t.from, t.to, addRow(t.table, row), row + 1, 0, false); }
					return;
				case 'Enter':
					if (e.shiftKey) {
						e.preventDefault();
						insertCellBreak(el);
						return;
					}
					if (row < last) go(row + 1, col, 0);
					else if (row === last && t.table.rows.length > 1 && t.table.rows[row]!.every((c) => c === '')) {
						// Pressing Enter on an empty trailing row cleans it up and exits smoothly below the table.
						e.preventDefault();
						const trimmed = deleteRow(t.table, row);
						replaceTable(view, t, trimmed);
						leave(view, { from: t.from, to: t.to - 1 }, 'after');
					} else {
						e.preventDefault();
						writeTable(view, t.from, t.to, addRow(t.table, Math.max(row, last)), Math.max(row, last) + 1, col, false);
					}
					return;
				case 'ArrowUp':
					if (!atVerticalEdge(el, 'top')) return;
					if (row > -1) go(row - 1, col, caret);
					else { e.preventDefault(); leave(view, t, 'before'); }
					return;
				case 'ArrowDown':
					if (!atVerticalEdge(el, 'bottom')) return;
					if (row < last) go(row + 1, col, caret);
					else { e.preventDefault(); leave(view, t, 'after'); }
					return;
				case 'ArrowLeft':
					if (caret > 0 || window.getSelection()?.isCollapsed === false) return;
					if (col > 0) go(row, col - 1);
					else if (row > -1) go(row - 1, cols - 1);
					else { e.preventDefault(); leave(view, t, 'before'); }
					return;
				case 'ArrowRight':
					if (caret < text.length || window.getSelection()?.isCollapsed === false) return;
					if (col < cols - 1) go(row, col + 1, 0);
					else if (row < last) go(row + 1, 0, 0);
					else { e.preventDefault(); leave(view, t, 'after'); }
					return;
				case 'Escape':
					e.preventDefault();
					leave(view, t, 'after');
					return;
			}
		});
		this.wireRange(view, wrap, cellOf);
		this.wireToolbar(view, wrap);
		// The mouse's way to grow it: + at the right edge (a column) and at the foot (a row), focusing the new cell.
		const grow = (cls: string, title: string, run: (t: { from: number; to: number; table: Table }) => void) => {
			const b = wrap.appendChild(document.createElement('button'));
			b.className = `cm-table-add ${cls}`;
			b.type = 'button';
			b.textContent = '+';
			b.title = title;
			b.setAttribute('aria-label', title);
			b.tabIndex = -1;
			b.addEventListener('mousedown', (e) => {
				e.preventDefault();
				e.stopPropagation();
				const t = tableOf(view, wrap);
				if (t) run(t);
			});
		};
		grow('cm-table-add-column', 'Add a column', (t) => {
			const next = addColumn(t.table, t.table.header.length - 1);
			writeTable(view, t.from, t.to, next, -1, next.header.length - 1, false);
		});
		grow('cm-table-add-row', 'Add a row', (t) => {
			const next = addRow(t.table, t.table.rows.length - 1);
			writeTable(view, t.from, t.to, next, next.rows.length - 1, 0, false);
		});
	}

	/** Compact floating toolbar above the active table: alignment, reordering, sorting, duplicate and delete. */
	private wireToolbar(view: EditorView, wrap: HTMLElement): void {
		const bar = wrap.appendChild(document.createElement('div'));
		bar.className = 'cm-table-toolbar';
		bar.setAttribute('role', 'toolbar');
		bar.setAttribute('aria-label', 'Table controls');

		const sep = () => {
			const s = bar.appendChild(document.createElement('span'));
			s.className = 'cm-table-toolbar-sep';
			s.setAttribute('aria-hidden', 'true');
		};
		const btn = (action: string, icon: string, label: string, run: (t: { from: number; to: number; table: Table }, row: number, col: number, b: ReturnType<typeof rangeBounds> | null) => void) => {
			const el = bar.appendChild(document.createElement('button'));
			el.type = 'button';
			el.className = 'clickable-icon cm-table-toolbar-btn';
			el.dataset.action = action;
			el.title = label;
			el.setAttribute('aria-label', label);
			el.tabIndex = -1;
			setIcon(el, icon);
			el.addEventListener('mousedown', (e) => {
				e.preventDefault();
				e.stopPropagation();
				if (el.disabled) return;
				const t = tableOf(view, wrap);
				if (!t) return;
				const r = ranges.get(wrap);
				const b = r ? rangeBounds(r) : null;
				const at = activeCoords.get(wrap);
				const row = b ? b.top : (at?.row ?? -1);
				const col = b ? b.left : (at?.col ?? 0);
				run(t, row, col, b);
			});
		};

		const setAlign = (align: Align) => (t: { from: number; to: number; table: Table }, _row: number, col: number, b: ReturnType<typeof rangeBounds> | null) => {
			const left = b ? b.left : col;
			const right = b ? b.right : col;
			const current = new Set(t.table.aligns.slice(left, right + 1));
			const nextAlign: Align = current.size === 1 && current.has(align) ? null : align;
			replaceTable(view, t, { ...t.table, aligns: t.table.aligns.map((a, i) => (i >= left && i <= right ? nextAlign : a)) });
		};
		btn('align-left', 'align-left', 'Align column left', setAlign('left'));
		btn('align-center', 'align-center', 'Centre column', setAlign('center'));
		btn('align-right', 'align-right', 'Align column right', setAlign('right'));
		sep();
		btn('move-row-up', 'chevron-up', 'Move row up (Alt+↑)', (t, row, col) => {
			if (row > 0) writeTable(view, t.from, t.to, moveRow(t.table, row, row - 1), row - 1, col, false);
		});
		btn('move-row-down', 'chevron-down', 'Move row down (Alt+↓)', (t, row, col) => {
			if (row >= 0 && row < t.table.rows.length - 1) writeTable(view, t.from, t.to, moveRow(t.table, row, row + 1), row + 1, col, false);
		});
		btn('move-col-left', 'chevron-left', 'Move column left (Alt+←)', (t, row, col) => {
			if (col > 0) writeTable(view, t.from, t.to, moveColumn(t.table, col, col - 1), row, col - 1, false);
		});
		btn('move-col-right', 'chevron-right', 'Move column right (Alt+→)', (t, row, col) => {
			if (col < t.table.header.length - 1) writeTable(view, t.from, t.to, moveColumn(t.table, col, col + 1), row, col + 1, false);
		});
		sep();
		btn('sort-col', 'arrow-up-narrow-wide', 'Sort column (A→Z / Z→A)', (t, _row, col) => {
			const asc = sortByColumn(t.table, col, 'asc');
			const alreadyAsc = asc.rows.every((r, i) => r.every((c, j) => c === t.table.rows[i]?.[j]));
			replaceTable(view, t, alreadyAsc ? sortByColumn(t.table, col, 'desc') : asc);
		});
		btn('dup-row', 'copy', 'Duplicate row', (t, row, col) => {
			if (row >= 0) writeTable(view, t.from, t.to, duplicateRow(t.table, row), row + 1, col, false);
		});
		sep();
		btn('del-row', 'minus', 'Delete row', (t, row, col, b) => {
			if (b) {
				ranges.delete(wrap);
				replaceTable(view, t, { ...t.table, rows: t.table.rows.filter((_, i) => i < b.top || i > b.bottom) });
			} else if (row >= 0) {
				const next = deleteRow(t.table, row);
				writeTable(view, t.from, t.to, next, Math.min(row, next.rows.length - 1), col, false);
			}
		});
		btn('del-col', 'trash-2', 'Delete column', (t, row, col, b) => {
			if (b) {
				ranges.delete(wrap);
				let next = t.table;
				for (let c = b.right; c >= b.left; c--) next = deleteColumn(next, c);
				replaceTable(view, t, next);
			} else if (t.table.header.length > 1) {
				const next = deleteColumn(t.table, col);
				writeTable(view, t.from, t.to, next, row, Math.min(col, next.header.length - 1), false);
			}
		});
	}

	/** Blocks of cells: chosen with the mouse, then worked on from the keyboard and the clipboard. */
	private wireRange(view: EditorView, wrap: HTMLElement, cellOf: (e: Event) => HTMLElement | null): void {
		const keys = keysOf(wrap)!;
		const activeCell = () => {
			const a = document.activeElement;
			return a instanceof HTMLElement && a.dataset.row !== undefined && wrap.contains(a) ? a : null;
		};
		// Drag from one cell to another, or Shift+click from the cell being edited.
		let dragFrom: { row: number; col: number } | null = null;
		const endDrag = () => { dragFrom = null; document.removeEventListener('mouseup', endDrag, true); };
		wrap.addEventListener('mousedown', (e) => {
			if ((e.metaKey || e.ctrlKey) && e.button === 0 && this.onOpenLink) {
				const link = (e.target as HTMLElement | null)?.closest<HTMLAnchorElement>('a.internal-link, a.external-link');
				const href = link?.dataset.href ?? link?.getAttribute('href') ?? '';
				if (link && href) {
					e.preventDefault();
					e.stopPropagation();
					this.onOpenLink({ type: link.classList.contains('external-link') ? 'url' : 'wiki', target: href }, e.altKey);
					return;
				}
			}
			const el = cellOf(e);
			const t = tableOf(view, wrap);
			if (!el || !t) return;
			if (e.button === 2) {
				// A right-click in the block keeps it (for the menu); elsewhere the cell clicked is what the menu acts on.
				const r = ranges.get(wrap);
				const b = r && rangeBounds(r);
				const { row, col } = cellPos(el);
				if (b && row >= b.top && row <= b.bottom && col >= b.left && col <= b.right) e.preventDefault();
				else if (r) selectRange(wrap, t.table, null);
				return;
			}
			if (e.button !== 0) return;
			const active = activeCell();
			const from = ranges.get(wrap)?.a ?? (active ? cellPos(active) : null);
			if (e.shiftKey && from) {
				e.preventDefault();
				selectRange(wrap, t.table, { a: from, b: cellPos(el) });
				return;
			}
			if (ranges.has(wrap)) selectRange(wrap, t.table, null);
			dragFrom = cellPos(el);
			document.addEventListener('mouseup', endDrag, true);
		});
		wrap.addEventListener('mouseover', (e) => {
			const el = cellOf(e);
			if (!dragFrom || !el || !(e.buttons & 1)) { if (dragFrom && !(e.buttons & 1)) endDrag(); return; }
			const to = cellPos(el);
			if (to.row === dragFrom.row && to.col === dragFrom.col && !ranges.has(wrap)) return; // still in the first cell
			const t = tableOf(view, wrap);
			if (!t) return;
			window.getSelection()?.removeAllRanges();
			selectRange(wrap, t.table, { a: dragFrom, b: to });
		});
		// Focus leaving the table lets the block go.
		keys.addEventListener('focusout', (e) => {
			if (wrap.contains(e.relatedTarget as Node | null)) return;
			const t = tableOf(view, wrap);
			if (t) selectRange(wrap, t.table, null);
		});
		keys.addEventListener('keydown', (e) => {
			const r = ranges.get(wrap);
			const t = tableOf(view, wrap);
			if (!r || !t) return;
			const last = t.table.rows.length - 1;
			const cols = t.table.header.length;
			const fit = (row: number, col: number) => ({ row: Math.max(-1, Math.min(last, row)), col: Math.max(0, Math.min(cols - 1, col)) });
			const mod = e.metaKey || e.ctrlKey;
			const step = STEPS[e.key];
			const toCell = (p: { row: number; col: number }) => { e.preventDefault(); selectRange(wrap, t.table, null); focusCell(wrap, p.row, p.col); };
			if (mod && !e.altKey && (e.key === 'z' || e.key === 'Z' || e.key === 'y')) {
				e.preventDefault();
				if (e.key === 'y' || e.shiftKey) redo(view); else undo(view);
				return;
			}
			if (mod && !e.altKey && e.key === 'a') { e.preventDefault(); selectRange(wrap, t.table, { a: { row: -1, col: 0 }, b: { row: last, col: cols - 1 } }); return; }
			if (e.altKey || mod) return; // copy, cut and paste come as their own events
			if (step && e.shiftKey) { e.preventDefault(); selectRange(wrap, t.table, { a: r.a, b: fit(r.b.row + step[0], r.b.col + step[1]) }); return; }
			if (step) return toCell(fit(r.b.row + step[0], r.b.col + step[1]));
			switch (e.key) {
				case 'Escape': return toCell(r.a);
				case 'Enter': case 'Tab': case 'F2': return toCell(r.b);
				case 'Backspace': case 'Delete':
					// The whole table selected: delete it; otherwise empty the cells.
					e.preventDefault();
					if (wholeTable(t.table, r)) { ranges.delete(wrap); deleteTable(view, t); }
					else replaceTable(view, t, clearRange(t.table, r));
					return;
			}
			// Typing starts over in the first cell of the block, as in a spreadsheet.
			if (e.key.length === 1 && !e.isComposing) {
				toCell(r.a);
				const el = cellEl(wrap, r.a.row, r.a.col);
				if (!el) return;
				el.textContent = e.key;
				focusCell(wrap, r.a.row, r.a.col);
				el.dispatchEvent(new InputEvent('input', { bubbles: true }));
			}
		});
		const copy = (e: ClipboardEvent) => {
			const r = ranges.get(wrap);
			const t = tableOf(view, wrap);
			if (!r || !t || !e.clipboardData) return null;
			e.preventDefault();
			e.clipboardData.setData('text/plain', rangeText(t.table, r));
			e.clipboardData.setData('text/html', rangeHTML(t.table, r));
			return { r, t };
		};
		keys.addEventListener('copy', copy);
		keys.addEventListener('cut', (e) => {
			const got = copy(e);
			if (!got) return;
			if (wholeTable(got.t.table, got.r)) { ranges.delete(wrap); deleteTable(view, got.t); }
			else replaceTable(view, got.t, clearRange(got.t.table, got.r));
		});
		// Pasting cells: into the block, or from a cell when what is pasted has more than one (it has tabs).
		wrap.addEventListener('paste', (e) => {
			const text = e.clipboardData?.getData('text/plain') ?? '';
			const t = tableOf(view, wrap);
			const el = cellOf(e);
			const r = e.target === keys ? ranges.get(wrap) : el && text.includes('\t') ? { a: cellPos(el), b: cellPos(el) } : null;
			if (!r || !t || !text) return;
			e.preventDefault();
			const cells = parseCells(text);
			const next = fillRange(t.table, r, cells);
			const { top, left } = rangeBounds(r);
			const one = cells.length === 1 && cells[0]!.length === 1;
			const block = one ? r : { a: { row: top, col: left }, b: { row: top + cells.length - 1, col: left + Math.max(...cells.map((l) => l.length)) - 1 } };
			ranges.set(wrap, block); // what was pasted stays selected
			if (document.activeElement !== keys) keys.focus({ preventScroll: true });
			replaceTable(view, t, next);
		});
	}

	/** The editor handles nothing in the table but the right-click, for which it opens the table's menu. */
	override ignoreEvent(e: Event): boolean { return e.type !== 'contextmenu'; }
}

/** What the table's right-click menu acts on: the block of cells selected, or the cell clicked. */
export interface TableCells {
	/** More than one cell. */
	block: boolean;
	/** Whether the cells include the header row, and every column. */
	header: boolean;
	allColumns: boolean;
	/** Body rows and columns the cells cover. */
	rows: number;
	columns: number;
	/** The columns' alignment, when they all have the same one (null: none set; undefined: mixed). */
	align: Align | undefined;
	/** The cells as tab-separated text. */
	text(): string;
	clear(): void;
	/** Fill the cells from tab-separated text (one value fills them all). */
	paste(text: string): void;
	addRow(below: boolean): void;
	addColumn(right: boolean): void;
	duplicateRow(): void;
	moveRow(delta: -1 | 1): void;
	moveColumn(delta: -1 | 1): void;
	canMoveRow(delta: -1 | 1): boolean;
	canMoveColumn(delta: -1 | 1): boolean;
	sort(dir: 'asc' | 'desc'): void;
	canSort: boolean;
	deleteRows(): void;
	deleteColumns(): void;
	setAlign(align: Align): void;
	selectTable(): void;
	/** Take the whole table out of the note. */
	deleteTable(): void;
}

/** The cells a right-click on `target` in a live preview table acts on, or null when it was not on a table cell. */
export function tableCellsAt(view: EditorView, target: Element): TableCells | null {
	const wrap = target.closest<HTMLElement>('.cm-table-widget');
	if (!wrap || !view.contentDOM.contains(wrap)) return null;
	const t0 = tableOf(view, wrap);
	const el = target.closest<HTMLElement>('[data-row]');
	const held = ranges.get(wrap);
	const r: CellRange | null = held ?? (el ? { a: cellPos(el), b: cellPos(el) } : null);
	if (!r || !t0) return null;
	const b = rangeBounds(r);
	const cols = t0.table.header.length;
	const aligns = new Set(t0.table.aligns.slice(b.left, b.right + 1));
	/** Change the table; `keep`: the block stays selected (its cells are still where they were). */
	const change = (f: (t: Table) => Table, keep = true) => {
		const t = tableOf(view, wrap);
		if (!t) return;
		if (!keep) ranges.delete(wrap);
		replaceTable(view, t, f(t.table));
		if (!keep) { const now = tableOf(view, wrap); if (now) paint(wrap, now.table); }
	};
	return {
		block: b.top !== b.bottom || b.left !== b.right,
		header: b.top < 0,
		allColumns: b.left === 0 && b.right === cols - 1,
		rows: b.bottom - Math.max(0, b.top) + 1,
		columns: b.right - b.left + 1,
		align: aligns.size === 1 ? [...aligns][0] : undefined,
		text: () => { const t = tableOf(view, wrap); return t ? rangeText(t.table, r) : ''; },
		clear: () => change((t) => clearRange(t, r)),
		paste: (text) => change((t) => fillRange(t, r, parseCells(text))),
		addRow: (below) => change((t) => addRow(t, below ? b.bottom : Math.max(-1, b.top - 1)), false),
		addColumn: (right) => change((t) => addColumn(t, right ? b.right : b.left - 1), false),
		duplicateRow: () => change((t) => duplicateRow(t, b.bottom), false),
		moveRow: (delta) => change((t) => moveRow(t, b.top, b.top + delta), false),
		moveColumn: (delta) => change((t) => moveColumn(t, b.left, b.left + delta), false),
		canMoveRow: (delta) => b.top === b.bottom && b.top >= 0 && b.top + delta >= 0 && b.top + delta < t0.table.rows.length,
		canMoveColumn: (delta) => b.left === b.right && b.left + delta >= 0 && b.left + delta < cols,
		sort: (dir) => change((t) => sortByColumn(t, b.left, dir), false),
		canSort: t0.table.rows.length >= 2,
		deleteRows: () => change((t) => ({ ...t, rows: t.rows.filter((_, i) => i < b.top || i > b.bottom) }), false),
		deleteColumns: () => change((t) => { let n = t; for (let c = b.right; c >= b.left; c--) n = deleteColumn(n, c); return n; }, false),
		setAlign: (align) => change((t) => ({ ...t, aligns: t.aligns.map((a, i) => (i >= b.left && i <= b.right ? align : a)) })),
		deleteTable: () => { const t = tableOf(view, wrap); if (t) { ranges.delete(wrap); deleteTable(view, t); } },
		selectTable: () => { const t = tableOf(view, wrap); if (t) selectRange(wrap, t.table, { a: { row: -1, col: 0 }, b: { row: t.table.rows.length - 1, col: t.table.header.length - 1 } }); },
	};
}

/** Arrow keys as a step of [rows, columns]. */
const STEPS: Record<string, [number, number] | undefined> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

/** Leave the table for the line before or after it (making an empty line after a table that ends the note). */
function leave(view: EditorView, t: { from: number; to: number }, where: 'before' | 'after'): void {
	const doc = view.state.doc;
	if (where === 'before') {
		const anchor = t.from > 0 ? doc.line(t.from).to : doc.line(1).from;
		view.dispatch({ selection: { anchor }, scrollIntoView: true, annotations: fromCell.of(true) });
	} else if (t.to + 2 <= doc.lines) {
		view.dispatch({ selection: { anchor: doc.line(t.to + 2).from }, scrollIntoView: true, annotations: fromCell.of(true) });
	} else {
		const end = doc.line(t.to + 1).to;
		view.dispatch({ changes: { from: end, insert: '\n' }, selection: { anchor: end + 1 }, scrollIntoView: true, annotations: fromCell.of(true) });
	}
	view.focus();
}

/** Every table as a widget; `prev` and `changes`: the widgets before the change, whose heights the new ones keep. */
function build(state: EditorState, prev?: DecorationSet, changes?: ChangeDesc, onOpenLink?: TableLinkOpener): DecorationSet {
	const heights = new Map<number, number>();
	if (prev && changes) {
		for (const it = prev.iter(); it.value; it.next()) {
			const w = it.value.spec.widget;
			if (w instanceof TableWidget && w.height >= 0) heights.set(changes.mapPos(it.from, -1), w.height);
		}
	}
	const decos = [];
	for (const t of cachedTables(state.doc)) {
		const from = state.doc.line(t.from + 1).from;
		const to = state.doc.line(t.to + 1).to;
		decos.push(Decoration.replace({ widget: new TableWidget(docLines(state.doc, t.from, t.to).join('\n'), heights.get(from), onOpenLink), block: true }).range(from, to));
	}
	return Decoration.set(decos);
}

/** The widget drawing the table that starts at `pos`, if it is on screen. */
function widgetAt(view: EditorView, pos: number): HTMLElement | null {
	for (const w of view.contentDOM.querySelectorAll<HTMLElement>('.cm-table-widget')) {
		try { if (view.posAtDOM(w) === pos) return w; } catch { /* not in the view */ }
	}
	return null;
}

/**
 * The keyboard follows the note's selection into a table: when something puts the cursor in one (a table command,
 * a search result, undo), the matching cell takes the keyboard.
 */
const followSelection = ViewPlugin.fromClass(class {
	update(u: ViewUpdate) {
		if (!u.selectionSet || u.transactions.some((tr) => tr.annotation(fromCell))) return;
		if (!u.view.hasFocus && !u.transactions.some((tr) => tr.isUserEvent('input.table'))) return;
		const sel = u.state.selection.main;
		const here = tableHere(u.state);
		if (!here) return;
		let selectStart: number | undefined;
		let selectEnd: number | undefined;
		if (!sel.empty) {
			// Single-cell selection (e.g. /table selecting "Column 1"): focus that cell and mirror its text selection.
			const lineA = u.state.doc.lineAt(sel.from);
			const lineB = u.state.doc.lineAt(sel.to);
			if (lineA.number !== lineB.number) return;
			if (columnAt(lineA.text, sel.from - lineA.from) !== here.col) return;
			const cellFrom = cellStart(lineA.text, here.col);
			selectStart = Math.max(0, sel.from - lineA.from - cellFrom);
			selectEnd = Math.max(selectStart, sel.to - lineA.from - cellFrom);
		}
		const start = u.state.doc.line(here.from + 1).from;
		const view = u.view;
		requestAnimationFrame(() => {
			const w = widgetAt(view, start);
			if (!w) return;
			if (selectEnd !== undefined) {
				preserveCmSelection.add(w);
				try { focusCell(w, here.row, here.col, selectStart, selectEnd); } finally { preserveCmSelection.delete(w); }
			} else {
				focusCell(w, here.row, here.col);
			}
		});
	}
});

/** The arrow keys go into a table from the line above or below it (the cursor would jump over it otherwise). */
const enterKeys = Prec.high(keymap.of([
	{ key: 'ArrowDown', run: (v) => enter(v, true) },
	{ key: 'ArrowUp', run: (v) => enter(v, false) },
	{ key: 'ArrowRight', run: (v) => enterEdge(v, true) },
	{ key: 'ArrowLeft', run: (v) => enterEdge(v, false) },
]));

function enterEdge(view: EditorView, right: boolean): boolean {
	const sel = view.state.selection.main;
	if (!sel.empty) return false;
	const doc = view.state.doc;
	const line = doc.lineAt(sel.head);
	if (right ? sel.head !== line.to : sel.head !== line.from) return false;
	const tables = cachedTables(doc);
	for (const t of tables) {
		if (right && line.number === t.from) {
			const w = widgetAt(view, doc.line(t.from + 1).from);
			return w ? focusCell(w, -1, 0, 0) : false;
		}
		if (!right && line.number === t.to + 2) {
			const w = widgetAt(view, doc.line(t.from + 1).from);
			if (!w) return false;
			const rows = t.to - t.from - 1;
			const cols = parseTable(docLines(doc, t.from, t.to)).header.length;
			return focusCell(w, rows - 1, cols - 1);
		}
	}
	return false;
}

function enter(view: EditorView, down: boolean): boolean {
	const sel = view.state.selection.main;
	if (!sel.empty) return false;
	const tables = cachedTables(view.state.doc);
	if (!tables.length) return false;
	const target = view.moveVertically(sel, down).head;
	for (const t of tables) {
		const from = view.state.doc.line(t.from + 1).from;
		const to = view.state.doc.line(t.to + 1).to;
		const crosses = down ? sel.head < from && target >= from : sel.head > to && target <= to;
		if (!crosses) continue;
		const w = widgetAt(view, from);
		if (!w) return false;
		const rows = t.to - t.from - 1; // body rows
		return focusCell(w, down ? -1 : rows - 1, 0);
	}
	return false;
}

/** Draw tables as tables in live preview, edited in place. */
export function tablePreview(onOpenLink?: TableLinkOpener): Extension {
	return [
		StateField.define<DecorationSet>({
			create: (state) => build(state, undefined, undefined, onOpenLink),
			update: (deco, tr) => (tr.docChanged ? build(tr.state, deco, tr.changes, onOpenLink) : deco),
			provide: (f) => EditorView.decorations.from(f),
		}),
		followSelection,
		enterKeys,
	];
}
