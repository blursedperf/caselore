import { describe, expect, it } from 'vitest';
import { buildTableOfAuthorities, withTableOfAuthorities } from '../src/bluebook/authorities';
import { analyseFootnote, nextRequired, suggestNext } from '../src/bluebook/citation';
import { shortenBluebookSpan } from '../src/bluebook/data';
import { analyseDocument, fixAll } from '../src/bluebook/document';
import type { BluebookOptions } from '../src/bluebook/types';
import { EXAMPLE_PAPER } from '../src/example';
import { tidyFootnotes } from '../src/footnotes';
import { exportStyleForNote, noteEnabled, optionsForNote, setFrontmatterProp } from '../src/scope';
import { DEFAULT_SETTINGS } from '../src/settings';

const WP: BluebookOptions = { mode: 'whitepages', emphasis: 'italic', checkInline: true };
const BP_ITALIC: BluebookOptions = { mode: 'bluepages', emphasis: 'italic', checkInline: true };
const BP_UNDERLINE: BluebookOptions = { mode: 'bluepages', emphasis: 'underline', checkInline: true };

describe('Bluebook 21st ed. Whitepages & Bluepages citation rules', () => {
	it('accepts clean Whitepages footnotes across US source kinds', () => {
		const valid = [
			'Brown v. Bd. of Educ., 347 U.S. 483, 495 (1954).',
			'United States v. Carroll Towing Co., 159 F.2d 169, 173 (2d Cir. 1947).',
			'*Brown*, 347 U.S. at 495.',
			'*Id.* at 495.',
			'U.S. Const. amend. XIV, § 1.',
			'42 U.S.C. § 1983 (2018).',
			'Fed. R. Civ. P. 12(b)(6).',
			'17 C.F.R. § 240.10b-5 (2023).',
			'Samuel D. Warren & Louis D. Brandeis, *The Right to Privacy*, 4 Harv. L. Rev. 193, 195 (1890).',
			'Erwin Chemerinsky, Constitutional Law: Principles and Policies 542 (6th ed. 2019).',
			'Restatement (Third) of Torts § 7 (Am. L. Inst. 2010).',
			'H.R. Rep. No. 115-466, at 212 (2017) (Conf. Rep.).',
			'Compl. ¶ 12.',
		];
		for (const cite of valid) {
			const res = analyseFootnote(cite, WP);
			expect(res.issues, `unexpected issues on "${cite}"`).toEqual([]);
		}
	});

	it('distinguishes Whitepages roman full case names from Bluepages italicised / underlined full case names', () => {
		const romanCase = 'Brown v. Bd. of Educ., 347 U.S. 483, 495 (1954).';
		const italicCase = '*Brown v. Bd. of Educ.*, 347 U.S. 483, 495 (1954).';
		const underlineCase = '<u>Brown v. Bd. of Educ.</u>, 347 U.S. 483, 495 (1954).';

		// Whitepages: roman full case clean; italic flagged with fix
		expect(analyseFootnote(romanCase, WP).issues).toEqual([]);
		expect(analyseFootnote(italicCase, WP).issues.some((i) => i.rule === 'whitepages-full-case-roman')).toBe(true);

		// Bluepages (italic): italic clean; roman flagged with fix
		expect(analyseFootnote(italicCase, BP_ITALIC).issues).toEqual([]);
		expect(analyseFootnote(romanCase, BP_ITALIC).issues.some((i) => i.rule === 'bluepages-case-italic')).toBe(true);

		// Bluepages (underline): underline clean; roman flagged with fix
		expect(analyseFootnote(underlineCase, BP_UNDERLINE).issues).toEqual([]);
		expect(analyseFootnote(romanCase, BP_UNDERLINE).issues.some((i) => i.rule === 'bluepages-case-underline')).toBe(true);
	});

	it('flags and auto-fixes core Bluebook lint errors (Ibid, v without stop, 2nd/3rd, § spacing, T6, T12, spans, signals)', () => {
		const doc = [
			'Text.[^1] More.[^2]',
			'',
			'[^1]: See Roe v Wade, 410 U.S. 113, 152-154 (1973); 42 U.S.C. §1983 (2018)',
			'[^2]: Ibid., at 153; United States v. Carroll Towing Company, 159 F.2nd 169, p. 173 (2nd Cir. 1947).',
		].join('\n');

		const { issues } = analyseDocument(doc, WP);
		const rules = new Set(issues.map((i) => i.rule));
		expect(rules.has('signal-italics')).toBe(true);
		expect(rules.has('versus-period')).toBe(true);
		expect(rules.has('page-span')).toBe(true);
		expect(rules.has('section-symbol-space')).toBe(true);
		expect(rules.has('closing-period')).toBe(true);
		expect(rules.has('no-ibid')).toBe(true);
		expect(rules.has('id-no-comma')).toBe(true);
		expect(rules.has('t6-abbreviation')).toBe(true);
		expect(rules.has('ordinal-2d-3d')).toBe(true);
		expect(rules.has('no-p-pp')).toBe(true);

		const fixed = fixAll(doc, WP);
		expect(fixed.total).toBeGreaterThanOrEqual(9);
		expect(fixed.text).toContain('*See* Roe v. Wade, 410 U.S. 113, 152–54 (1973); 42 U.S.C. § 1983 (2018).');
		expect(fixed.text).toContain('*Id.* at 153; United States v. Carroll Towing Co., 159 F.2d 169, at 173 (2d Cir. 1947).');
	});

	it('shortens page spans per Rule 3.2(a) retaining at least the last two digits', () => {
		expect(shortenBluebookSpan('193', '195')).toBe('193–95');
		expect(shortenBluebookSpan('1024', '1029')).toBe('1024–29');
		expect(shortenBluebookSpan('100', '102')).toBe('100–02');
		expect(shortenBluebookSpan('483', '501')).toBe('483–501');
	});

	it('enforces cross-footnote Id. and supra rules (Rule 4.1 / 4.2)', () => {
		const doc = [
			'A.[^1] B.[^2] C.[^3]',
			'',
			'[^1]: *Id.* at 12.',
			'[^2]: Brown v. Bd. of Educ., 347 U.S. 483, 495 (1954).',
			'[^3]: Brown, *supra* note 2, at 496.',
		].join('\n');
		const { issues } = analyseDocument(doc, WP);
		expect(issues.some((i) => i.rule === 'id-no-source')).toBe(true);
		expect(issues.some((i) => i.rule === 'supra-disallowed-source')).toBe(true);
	});

	it('checks inline citation sentences in Bluepages mode', () => {
		const brief = 'In this circuit, the rule is clear. Roe v Wade, 410 U.S. 113, 153 (1973).';
		const { issues } = analyseDocument(brief, BP_ITALIC);
		expect(issues.some((i) => i.rule === 'versus-period')).toBe(true);
		expect(issues.some((i) => i.rule === 'bluepages-case-italic')).toBe(true);
	});

	it('suggests next Bluebook citation elements accurately', () => {
		const s1 = suggestNext('Brown v. Bd. of Educ., 347 U.S. 483', WP);
		expect(s1.some((s) => s.label.includes('Court Year'))).toBe(true);
		expect(nextRequired('Brown v. Bd. of Educ., 347 U.S. 483', WP)).toContain('Court Year');
	});

	it('builds a categorised US Table of Authorities and inserts it cleanly', () => {
		const toa = buildTableOfAuthorities(EXAMPLE_PAPER, WP);
		const cats = toa.sections.map((s) => s.category);
		expect(cats).toContain('Cases');
		expect(cats).toContain('Constitutions');
		expect(cats).toContain('Statutes & Rules');
		expect(cats).toContain('Other Authorities');
		const inserted = withTableOfAuthorities(EXAMPLE_PAPER, WP);
		expect(inserted.count).toBeGreaterThanOrEqual(7);
		expect(inserted.text).toContain('## Table of Authorities');
		expect(inserted.text).toContain('### Cases');
	});

	it('tidies footnotes and remaps supra cross-references', () => {
		const messy = 'First.[^b] Second.[^a]\n\n[^a]: Chemerinsky, *supra* note 9, at 5.\n[^b]: Erwin Chemerinsky, Constitutional Law 1 (2019).\n';
		const tidied = tidyFootnotes(messy, true);
		expect(tidied.changed).toBe(true);
		expect(tidied.text).toContain('First.[^1] Second.[^2]');
		expect(tidied.text.indexOf('[^1]:')).toBeLessThan(tidied.text.indexOf('[^2]:'));
	});

	it('resolves per-note scope and frontmatter overrides', () => {
		const note = setFrontmatterProp('# Brief\n\nBody.', 'bluebook-mode', 'bluepages');
		expect(optionsForNote(note, DEFAULT_SETTINGS).mode).toBe('bluepages');
		expect(exportStyleForNote(note, DEFAULT_SETTINGS).whitepagesSmallCaps).toBe(false);
		expect(noteEnabled('Briefs/Motion.md', note, { ...DEFAULT_SETTINGS, scope: 'folders', folders: 'Briefs, Memos' })).toBe(true);
		expect(noteEnabled('Personal/Diary.md', note, { ...DEFAULT_SETTINGS, scope: 'folders', folders: 'Briefs, Memos' })).toBe(false);
	});
});
