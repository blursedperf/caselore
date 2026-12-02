import { describe, expect, it } from 'vitest';
import { addColumn, addRow, allTables, cellStart, clearRange, columnAt, deleteColumn, deleteRow, duplicateRow, fillRange, formatTable, moveColumn, moveRow, parseCells, parseTable, rangeText, sortByColumn, splitRow, tableAt } from '../src/tables';

const doc = ['Intro', '', '| Case | Year |', '| --- | ---: |', '| Mabo | 1992 |', '| Wik | 1996 |', '', 'After | not a table'];

describe('tables', () => {
	it('splits rows into cells, keeping escaped pipes', () => {
		expect(splitRow('| a | b |')).toEqual(['a', 'b']);
		expect(splitRow('a | b')).toEqual(['a', 'b']);
		expect(splitRow('| a \\| b | c |')).toEqual(['a \\| b', 'c']);
	});
	it('finds the table a line is in, and every table', () => {
		expect(tableAt(doc, 4)).toEqual({ from: 2, to: 5 });
		expect(tableAt(doc, 2)).toEqual({ from: 2, to: 5 });
		expect(tableAt(doc, 7)).toBeNull();
		expect(tableAt(doc, 0)).toBeNull();
		expect(allTables(doc)).toEqual([{ from: 2, to: 5 }]);
		expect(allTables(['| a | b |', '| --- |'])).toEqual([]);
	});
	it('reads header, alignment and rows, padding short rows', () => {
		const t = parseTable(['| Case | Year | Court |', '| :-- | ---: | :-: |', '| Mabo | 1992 |']);
		expect(t.header).toEqual(['Case', 'Year', 'Court']);
		expect(t.aligns).toEqual(['left', 'right', 'center']);
		expect(t.rows).toEqual([['Mabo', '1992', '']]);
	});
	it('writes it back lined up, keeping alignment', () => {
		expect(formatTable(parseTable(doc.slice(2, 6)))).toEqual([
			'| Case | Year |',
			'| ---- | ---: |',
			'| Mabo | 1992 |',
			'| Wik  | 1996 |',
		]);
	});
	it('adds and deletes rows and columns', () => {
		const t = parseTable(doc.slice(2, 6));
		expect(addRow(t, 0).rows).toEqual([['Mabo', '1992'], ['', ''], ['Wik', '1996']]);
		expect(addRow(t, -1).rows[0]).toEqual(['', '']);
		const c = addColumn(t, 0, 'Court');
		expect(c.header).toEqual(['Case', 'Court', 'Year']);
		expect(c.aligns).toEqual([null, null, 'right']);
		expect(c.rows[0]).toEqual(['Mabo', '', '1992']);
		expect(deleteRow(t, 0).rows).toEqual([['Wik', '1996']]);
		expect(deleteColumn(t, 1).header).toEqual(['Case']);
		expect(deleteColumn(deleteColumn(t, 1), 0).header).toEqual(['Case']);
	});
	it('knows the column at a position and where a cell starts', () => {
		const line = '| Mabo | 1992 |';
		expect(columnAt(line, 2)).toBe(0);
		expect(columnAt(line, 9)).toBe(1);
		expect(cellStart(line, 0)).toBe(2);
		expect(cellStart(line, 1)).toBe(9);
		expect(cellStart(line, 5)).toBe(line.length);
	});
	it('copies, clears and fills blocks of cells', () => {
		const t = parseTable(doc.slice(2, 6));
		expect(rangeText(t, { a: { row: 1, col: 1 }, b: { row: -1, col: 0 } })).toBe('Case\tYear\nMabo\t1992\nWik\t1996');
		expect(clearRange(t, { a: { row: 0, col: 0 }, b: { row: 1, col: 0 } }).rows).toEqual([['', '1992'], ['', '1996']]);
		expect(t.rows[0]).toEqual(['Mabo', '1992']); // not changed in place
		// One cell over a block fills it; a block pasted past the edges grows the table.
		expect(fillRange(t, { a: { row: 0, col: 1 }, b: { row: 1, col: 1 } }, [['HCA']]).rows).toEqual([['Mabo', 'HCA'], ['Wik', 'HCA']]);
		const grown = fillRange(t, { a: { row: 1, col: 1 }, b: { row: 1, col: 1 } }, parseCells('1996\tHCA\r\n2001\tFCA\n'));
		expect(grown.header).toEqual(['Case', 'Year', '']);
		expect(grown.rows).toEqual([['Mabo', '1992', ''], ['Wik', '1996', 'HCA'], ['', '2001', 'FCA']]);
		expect(parseCells('a | b\tc')).toEqual([['a \\| b', 'c']]);
	});
	it('skips tables inside fenced code blocks and YAML frontmatter', () => {
		const fenced = [
			'---',
			'| Fake | Frontmatter |',
			'| --- | --- |',
			'---',
			'```markdown',
			'| Code | Table |',
			'| --- | --- |',
			'| A | B |',
			'```',
			'| Real | Table |',
			'| --- | --- |',
			'| C | D |',
		];
		expect(allTables(fenced)).toEqual([{ from: 9, to: 11 }]);
		expect(tableAt(fenced, 6)).toBeNull();
		expect(tableAt(fenced, 10)).toEqual({ from: 9, to: 11 });
	});
	it('moves rows and columns, duplicates rows, and sorts naturally with blanks last', () => {
		const t = parseTable([
			'| Case | Year |',
			'| --- | ---: |',
			'| *Wik* | 1996 |',
			'|  |  |',
			'| **Mabo** | 1992 |',
			'| Donoghue | 1932 |',
		]);
		expect(moveRow(t, 2, 0).rows.map((r) => r[0])).toEqual(['**Mabo**', '*Wik*', '', 'Donoghue']);
		const movedCol = moveColumn(t, 1, 0);
		expect(movedCol.header).toEqual(['Year', 'Case']);
		expect(movedCol.aligns).toEqual(['right', null]);
		expect(movedCol.rows[0]).toEqual(['1996', '*Wik*']);
		expect(duplicateRow(t, 0).rows.slice(0, 2)).toEqual([['*Wik*', '1996'], ['*Wik*', '1996']]);
		expect(sortByColumn(t, 0, 'asc').rows.map((r) => r[0])).toEqual(['Donoghue', '**Mabo**', '*Wik*', '']);
		expect(sortByColumn(t, 1, 'desc').rows.map((r) => r[1])).toEqual(['1996', '1992', '1932', '']);
	});
});
