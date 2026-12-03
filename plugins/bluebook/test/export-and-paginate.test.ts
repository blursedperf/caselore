import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { EXAMPLE_PAPER } from '../src/example';
import { exportDocx } from '../src/export/docx';
import { exportHtml } from '../src/export/html';
import { applyWhitepagesSmallCaps, parseMarkdown } from '../src/export/markdown';
import { importDocx } from '../src/import/docx';
import { numberHeadings } from '../src/layout/headings';
import { paginate } from '../src/layout/paginate';
import { exportStyleForNote } from '../src/scope';
import { DEFAULT_SETTINGS } from '../src/settings';

describe('Bluebook export, import, headings, and pagination', () => {
	it('numbers Bluebook outline headings (I. / A. / 1. / a.) and skips single title & back matter', () => {
		const out = numberHeadings([
			{ level: 1, text: 'Paper Title' },
			{ level: 2, text: 'Background' },
			{ level: 3, text: 'History' },
			{ level: 4, text: 'Early Cases' },
			{ level: 2, text: 'Analysis' },
			{ level: 2, text: 'Table of Authorities' },
		]);
		expect(out.map((h) => h.number)).toEqual(['', 'I.', 'A.', '1.', 'II.', '']);
		expect(out[5]?.backMatter).toBe(true);
	});

	it('tags Whitepages Small Caps on journals, constitutions, and statutes', () => {
		const nodes = applyWhitepagesSmallCaps([{ type: 'text', text: 'See 4 Harv. L. Rev. 193; 42 U.S.C. § 1983; U.S. Const. amend. XIV.' }]);
		const sc = nodes.filter((n) => n.type === 'smallcaps').map((n) => (n.children[0] as { text: string }).text);
		expect(sc).toContain('Harv. L. Rev.');
		expect(sc).toContain('U.S.C.');
		expect(sc).toContain('U.S. Const.');
	});

	it('exports a valid US Letter Word (.docx) with real footnotes, Whitepages Small Caps, and Table of Authorities', async () => {
		const style = exportStyleForNote(EXAMPLE_PAPER, { ...DEFAULT_SETTINGS, includeTableOfAuthorities: true });
		const bytes = await exportDocx(EXAMPLE_PAPER, style);
		const zip = await JSZip.loadAsync(bytes);
		const docXml = await zip.file('word/document.xml')!.async('string');
		const fnXml = await zip.file('word/footnotes.xml')!.async('string');

		// US Letter dimensions in twips: 612*20 = 12240 wide, 792*20 = 15840 tall, 1in = 1440 margins
		expect(docXml).toContain('w:w="12240"');
		expect(docXml).toContain('w:h="15840"');
		expect(docXml).toContain('w:top="1440"');
		expect(docXml).toContain('footnoteReference');
		expect(docXml).toContain('Table of Authorities');
		expect(fnXml).toContain('U.S. Const.');
		expect(fnXml).toContain('w:smallCaps');
	});

	it('exports Bluepages underline emphasis cleanly into Word (.docx) without Small Caps', async () => {
		const md = 'See *Brown v. Bd. of Educ.*, 347 U.S. 483 (1954).[^1]\n\n[^1]: *Brown v. Bd. of Educ.*, 347 U.S. 483, 495 (1954).\n';
		const style = exportStyleForNote(md, { ...DEFAULT_SETTINGS, mode: 'bluepages', bluepagesEmphasis: 'underline' });
		const bytes = await exportDocx(md, style);
		const zip = await JSZip.loadAsync(bytes);
		const fnXml = await zip.file('word/footnotes.xml')!.async('string');
		expect(fnXml).toContain('<w:u');
		expect(fnXml).not.toContain('w:smallCaps');
	});

	it('round-trips exported .docx back to Markdown with footnotes intact', async () => {
		const md = '# Motion to Dismiss\n\n## Standard of Review\n\nA claim must be plausible.[^1]\n\n[^1]: *Bell Atl. Corp. v. Twombly*, 550 U.S. 544, 570 (2007).\n';
		const style = exportStyleForNote(md, { ...DEFAULT_SETTINGS, mode: 'bluepages' });
		const bytes = await exportDocx(md, style);
		const imported = importDocx(bytes);
		expect(imported).toContain('# Motion to Dismiss');
		expect(imported).toContain('## Standard of Review');
		expect(imported).toContain('[^1]');
		expect(imported).toContain('Twombly');
	});

	it('exports standalone print-ready US Letter HTML with Whitepages Small Caps and footnotes', () => {
		const style = exportStyleForNote(EXAMPLE_PAPER, DEFAULT_SETTINGS);
		const html = exportHtml(EXAMPLE_PAPER, 'Bluebook Example', style);
		expect(html).toContain('@page { size: letter; margin: 1in; }');
		expect(html).toContain('<span class="sc">');
		expect(html).toContain('class="footnotes"');
		expect(html).toContain('Table of Authorities');
	});

	it('paginates blocks and splits/carries over long footnotes faithfully', () => {
		const blocks = [
			{ index: 0, lines: 2, lineHeight: 20, spaceBefore: 0, spaceAfter: 6, keepNext: true, keepLines: true },
			{ index: 1, lines: 8, lineHeight: 20, spaceBefore: 0, spaceAfter: 6, widowControl: true, refsByLine: new Map([[1, [1]]]) },
			{ index: 2, lines: 8, lineHeight: 20, spaceBefore: 0, spaceAfter: 6, widowControl: true },
		];
		const notes = new Map([[1, { id: 1, lines: 6, lineHeight: 12, spaceAfter: 3, keepTogether: false }]]);
		const pages = paginate(blocks, notes, 200, 16);
		expect(pages.length).toBeGreaterThanOrEqual(2);
		expect(pages[0]!.blocks[0]!.blockIndex).toBe(0);
		expect(pages[0]!.notes.some((n) => n.noteId === 1)).toBe(true);
		const parsed = parseMarkdown(EXAMPLE_PAPER, true);
		expect(parsed.footnotes.length).toBe(9);
	});
});
