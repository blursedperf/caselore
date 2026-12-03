/**
 * Bluebook (21st ed.) citation grammar for Whitepages (Rules 1–21) and Bluepages (Rules B1–B21).
 * Ordered sticky-regex SourceSpecs parse citation segments element by element, checking mode-aware
 * formatting and driving next-element suggestions.
 */
import { SCOTUS_REPORTERS, T6_ABBREVIATIONS, US_REPORTERS, escapeRegExp } from './data';
import type { BluebookOptions, Issue } from './types';

export type SourceKind =
	| 'id'
	| 'supra'
	| 'infra'
	| 'constitution'
	| 'rule'
	| 'statute'
	| 'regulation'
	| 'case-wl'
	| 'case-full'
	| 'case-short'
	| 'restatement'
	| 'legislative'
	| 'journal'
	| 'book'
	| 'internet'
	| 'court-doc';

export interface ElementSpec {
	id: string;
	label: string;
	/** Sticky regex consuming separator + element from current offset. */
	pattern: RegExp;
	optional?: boolean;
	repeat?: boolean;
	/** Template inserted when the user accepts this next-element suggestion. */
	insert?: string;
	ref?: string;
	check?: (m: RegExpExecArray, from: number, opts: BluebookOptions, prev: Record<string, string>) => Issue[];
}

export interface SourceSpec {
	kind: SourceKind;
	label: string;
	/** Element id that unambiguously claims this segment as a citation (not prose). */
	claimAfter: string;
	elements: ElementSpec[];
}

export interface MatchedElement {
	spec: ElementSpec;
	from: number;
	to: number;
	raw: string;
	value: string;
}

export interface SpecMatch {
	spec: SourceSpec;
	elements: MatchedElement[];
	pos: number;
	next: ElementSpec[];
	complete: boolean;
	claimed: boolean;
	issues: Issue[];
}

const REPORTER_ALT = [...US_REPORTERS]
	.sort((a, b) => b.length - a.length)
	.map(escapeRegExp)
	.join('|');

const REPORTER_RE = new RegExp(`([1-9]\\d{0,3})\\s+(${REPORTER_ALT}|[A-Z][A-Za-z.]*\\s*(?:2nd|3rd))\\s+(\\d+)`, 'y');
const SHORT_REPORTER_RE = new RegExp(`,\\s+([1-9]\\d{0,3})\\s+(${REPORTER_ALT})\\s+at\\s+(\\d+(?:[–-]\\d+)?)`, 'y');

/** Check T6 abbreviations inside a case name used in a citation (Rule 10.2.1(c) / T6). */
function checkCaseName(raw: string, from: number, opts: BluebookOptions, isShort: boolean): Issue[] {
	const issues: Issue[] = [];
	const italic = raw.startsWith('*') && raw.endsWith('*') && raw.length > 2;
	const underlined = raw.startsWith('<u>') && raw.endsWith('</u>') && raw.length > 7;
	const inner = italic ? raw.slice(1, -1) : underlined ? raw.slice(3, -4) : raw;
	const innerOffset = italic ? 1 : underlined ? 3 : 0;

	if (isShort) {
		if (!italic && !underlined) {
			const wrap = opts.mode === 'bluepages' && opts.emphasis === 'underline' ? `<u>${inner}</u>` : `*${inner}*`;
			issues.push({
				rule: 'case-short-emphasis',
				severity: 'warning',
				from,
				to: from + raw.length,
				message: 'Short-form case names are italicised (or underlined in Bluepages).',
				ref: opts.mode === 'bluepages' ? 'B10.2' : 'R 10.9(a)(i)',
				fix: { from, to: from + raw.length, insert: wrap, label: `Format as ${wrap}` },
			});
		}
	} else if (opts.mode === 'whitepages') {
		if (italic || underlined) {
			issues.push({
				rule: 'whitepages-full-case-roman',
				severity: 'warning',
				from,
				to: from + raw.length,
				message: 'In Whitepages footnotes, full case names appear in ordinary roman type (not italicised).',
				ref: 'R 2.1(a) / R 10.2',
				fix: { from, to: from + raw.length, insert: inner, label: 'Use roman type (Whitepages)' },
			});
		}
	} else {
		// Bluepages mode: all case names are italicised (or underlined if configured per B2).
		if (opts.emphasis === 'italic' && !italic) {
			issues.push({
				rule: 'bluepages-case-italic',
				severity: 'warning',
				from,
				to: from + raw.length,
				message: 'In Bluepages, italicise full case names in citations.',
				ref: 'B2 / B10.1.1',
				fix: { from, to: from + raw.length, insert: `*${inner}*`, label: 'Italicise case name (Bluepages)' },
			});
		} else if (opts.emphasis === 'underline' && !underlined) {
			issues.push({
				rule: 'bluepages-case-underline',
				severity: 'warning',
				from,
				to: from + raw.length,
				message: 'Your Bluepages emphasis setting is underline: underline full case names in citations.',
				ref: 'B2',
				fix: { from, to: from + raw.length, insert: `<u>${inner}</u>`, label: 'Underline case name (Bluepages)' },
			});
		}
	}

	// Table T6 abbreviations in full case citations (skip first word of a party only where T6 applies; flag unambiguous T6 words).
	if (!isShort) {
		for (const m of inner.matchAll(/\b([A-Z][a-z]{3,})\b/g)) {
			const word = m[1]!;
			const abbr = T6_ABBREVIATIONS[word];
			if (!abbr || abbr === word) continue;
			// Do not abbreviate "United States" as a standalone party (R 10.2.2).
			const idx = m.index ?? 0;
			if (word === 'United' && inner.slice(idx).startsWith('United States')) continue;
			const wFrom = from + innerOffset + idx;
			issues.push({
				rule: 't6-abbreviation',
				severity: 'info',
				from: wFrom,
				to: wFrom + word.length,
				message: `Abbreviate "${word}" to "${abbr}" in a cited case name (Table T6).`,
				ref: 'R 10.2.1(c) / T6',
				fix: { from: wFrom, to: wFrom + word.length, insert: abbr, label: `Abbreviate to ${abbr}` },
			});
		}
	}
	return issues;
}

/** Check court/year parenthetical on full cases (R 10.4 / R 10.5). */
function checkCaseParen(m: RegExpExecArray, from: number, _opts: BluebookOptions, prev: Record<string, string>): Issue[] {
	const issues: Issue[] = [];
	const full = m[0];
	const court = (m[1] ?? '').trim();
	const year = (m[2] ?? '').trim();
	const reporter = prev.reporter ?? '';

	if (SCOTUS_REPORTERS.has(reporter) && court) {
		// U.S. Supreme Court reporter uniquely identifies the court; omit court in parenthetical (R 10.4(a)).
		issues.push({
			rule: 'scotus-omit-court',
			severity: 'warning',
			from,
			to: from + full.length,
			message: `Omit the court name when citing ${reporter} — the reporter uniquely identifies the U.S. Supreme Court.`,
			ref: 'R 10.4(a)',
			fix: { from, to: from + full.length, insert: ` (${year})`, label: `Use (${year})` },
		});
	}
	return issues;
}

/** Ordered Bluebook 21st ed. source specifications. */
export const SOURCE_SPECS: SourceSpec[] = [
	// 1. Id. (Rule 4.1 / B4)
	{
		kind: 'id',
		label: 'Id.',
		claimAfter: 'id',
		elements: [
			{
				id: 'id',
				label: '*Id.*',
				pattern: /(\*Id\.\*|<u>Id\.<\/u>|Id\.?)/y,
				insert: '*Id.*',
				ref: 'R 4.1 / B4',
				check: (m, from, opts) => {
					const raw = m[1]!;
					if (raw === '*Id.*' || (opts.mode === 'bluepages' && opts.emphasis === 'underline' && raw === '<u>Id.</u>')) return [];
					const want = opts.mode === 'bluepages' && opts.emphasis === 'underline' ? '<u>Id.</u>' : '*Id.*';
					return [{
						rule: 'id-format',
						severity: 'error',
						from,
						to: from + raw.length,
						message: `Format "Id." as ${want} (capitalised, italicised with the period).`,
						ref: 'R 4.1 / B4',
						fix: { from, to: from + raw.length, insert: want, label: `Format as ${want}` },
					}];
				},
			},
			{
				id: 'pinpoint',
				label: 'Pinpoint (at page / § / ¶)',
				pattern: /\s+(?:at\s+\d+(?:[–-]\d+)?|§§?\s*[\dA-Za-z.()-]+|¶¶?\s*\d+(?:[–-]\d+)?)/y,
				optional: true,
				insert: ' at ${Page}',
				ref: 'R 4.1',
			},
			{
				id: 'paren',
				label: 'Explanatory parenthetical',
				pattern: /\s+\([^)]+\)/y,
				optional: true,
				repeat: true,
				insert: ' (${explanation})',
				ref: 'R 1.5',
			},
		],
	},

	// 2. Supra (Rule 4.2 / B4)
	{
		kind: 'supra',
		label: 'Supra short form',
		claimAfter: 'supra',
		elements: [
			{
				id: 'author',
				label: 'Author or short title',
				pattern: /([^,;]+),\s+/y,
				insert: '${Author}, ',
				ref: 'R 4.2',
			},
			{
				id: 'supra',
				label: '*supra* note X',
				pattern: /(\*?supra\*?|<u>supra<\/u>)\s+note\s+(\d+)/y,
				insert: '*supra* note ${Note #}',
				ref: 'R 4.2',
				check: (m, from) => {
					if (m[1] === '*supra*' || m[1] === '<u>supra</u>') return [];
					return [{
						rule: 'supra-italics',
						severity: 'warning',
						from,
						to: from + m[1]!.length,
						message: 'Italicise "supra".',
						ref: 'R 4.2',
						fix: { from, to: from + m[1]!.length, insert: '*supra*', label: 'Italicise supra' },
					}];
				},
			},
			{
				id: 'pinpoint',
				label: 'Pinpoint (, at page)',
				pattern: /,\s+(?:at\s+\d+(?:[–-]\d+)?|§§?\s*[\dA-Za-z.()-]+)/y,
				optional: true,
				insert: ', at ${Page}',
				ref: 'R 4.2',
			},
		],
	},

	// 3. Infra (Rule 3.5)
	{
		kind: 'infra',
		label: 'Infra cross-reference',
		claimAfter: 'infra',
		elements: [
			{
				id: 'infra',
				label: '*infra* Part / note',
				pattern: /(\*?infra\*?|<u>infra<\/u>)\s+(?:Part\s+[IVXLA-Za-z0-9.]+|Section\s+[\w.]+|note\s+\d+|notes\s+\d+[–-]\d+|text\s+accompanying\s+notes?\s+\d+(?:[–-]\d+)?)/y,
				insert: '*infra* Part ${Part}',
				ref: 'R 3.5',
				check: (m, from) => {
					if (m[1] === '*infra*' || m[1] === '<u>infra</u>') return [];
					return [{
						rule: 'infra-italics',
						severity: 'warning',
						from,
						to: from + m[1]!.length,
						message: 'Italicise "infra".',
						ref: 'R 3.5',
						fix: { from, to: from + m[1]!.length, insert: '*infra*', label: 'Italicise infra' },
					}];
				},
			},
		],
	},

	// 4. Constitutions (Rule 11 / B11)
	{
		kind: 'constitution',
		label: 'Constitution',
		claimAfter: 'const',
		elements: [
			{
				id: 'const',
				label: 'Constitution (e.g. U.S. Const.)',
				pattern: /((?:U\.S\.|[A-Z][a-z]+\.?)\s+Const\.)/y,
				insert: 'U.S. Const.',
				ref: 'R 11 / B11',
			},
			{
				id: 'part',
				label: 'Article / Amendment',
				pattern: /\s+(?:art\.\s+[IVX]+|amend\.\s+[IVX]+|pmbl\.)/y,
				insert: ' amend. ${XIV}',
				ref: 'R 11',
			},
			{
				id: 'section',
				label: 'Section / Clause',
				pattern: /,\s+(?:§§?\s*[\dA-Za-z-]+|cl\.\s+\d+)/y,
				optional: true,
				repeat: true,
				insert: ', § ${1}',
				ref: 'R 11',
			},
		],
	},

	// 5. Federal Rules of Procedure / Evidence (Rule 12.9.3 / B12.1.3)
	{
		kind: 'rule',
		label: 'Federal Rule',
		claimAfter: 'ruleName',
		elements: [
			{
				id: 'ruleName',
				label: 'Rule set (e.g. Fed. R. Civ. P.)',
				pattern: /(Fed\.\s+R\.\s+(?:Civ|Crim|App|Bankr)\.\s+P\.|Fed\.\s+R\.\s+Evid\.)/y,
				insert: 'Fed. R. Civ. P.',
				ref: 'R 12.9.3 / B12.1.3',
			},
			{
				id: 'ruleNum',
				label: 'Rule number',
				pattern: /\s+(\d+(?:\([a-z0-9]+\))*)/y,
				insert: ' ${12(b)(6)}',
				ref: 'R 12.9.3',
			},
			{
				id: 'paren',
				label: 'Parenthetical',
				pattern: /\s+\([^)]+\)/y,
				optional: true,
				insert: ' (${explanation})',
			},
		],
	},

	// 6. Statutes (Rule 12 / B12)
	{
		kind: 'statute',
		label: 'Statute',
		claimAfter: 'code',
		elements: [
			{
				id: 'name',
				label: 'Statute name (optional)',
				pattern: /([^,;]+?),\s+(?=\d+\s+U\.S\.C|Pub\.\s+L\.)/y,
				optional: true,
				insert: '${Act Name}, ',
				ref: 'R 12.3.1',
			},
			{
				id: 'code',
				label: 'Title & Code (e.g. 42 U.S.C.)',
				pattern: /(\d+\s+U\.S\.C\.(?:A\.|S\.)?|[A-Z][a-z]+\.\s+(?:[A-Z][a-z.]+\s+)*Code(?:\s+Ann\.)?|Pub\.\s+L\.\s+No\.\s+\d+-\d+)/y,
				insert: '${42} U.S.C.',
				ref: 'R 12.3 / B12.1.1',
			},
			{
				id: 'section',
				label: 'Section (§)',
				pattern: /\s+(§§?\s*[\dA-Za-z.()-]+(?:[–-][\dA-Za-z.()-]+)?)/y,
				insert: ' § ${1983}',
				ref: 'R 12.3',
			},
			{
				id: 'year',
				label: 'Code year / publisher (optional)',
				pattern: /\s+\((?:(?:West|LexisNexis)\s+)?\d{4}(?:\s*&\s*Supp\.\s+[IVX]+\s+\d{4})?\)/y,
				optional: true,
				insert: ' (${Year})',
				ref: 'R 12.3.2',
			},
			{
				id: 'paren',
				label: 'Explanatory parenthetical',
				pattern: /\s+\([^)]+\)/y,
				optional: true,
				repeat: true,
				insert: ' (${explanation})',
			},
		],
	},

	// 7. Regulations (Rule 14 / B14)
	{
		kind: 'regulation',
		label: 'Federal Regulation',
		claimAfter: 'regCode',
		elements: [
			{
				id: 'regCode',
				label: 'Title & C.F.R. / Fed. Reg.',
				pattern: /(\d+\s+(?:C\.F\.R\.|Fed\.\s+Reg\.))/y,
				insert: '${17} C.F.R.',
				ref: 'R 14.2 / B14',
			},
			{
				id: 'section',
				label: 'Section or page',
				pattern: /\s+(§§?\s*[\dA-Za-z.()-]+|[\d,]+)/y,
				insert: ' § ${240.10b-5}',
				ref: 'R 14.2',
			},
			{
				id: 'date',
				label: '(Year / Date)',
				pattern: /\s+\([^)]*\d{4}\)/y,
				optional: true,
				insert: ' (${Year})',
				ref: 'R 14.2',
			},
		],
	},

	// 8. Unreported Westlaw / Lexis Case (Rule 10.8.1 / B10.1.4)
	{
		kind: 'case-wl',
		label: 'Unreported case (Westlaw / Lexis)',
		claimAfter: 'database',
		elements: [
			{
				id: 'name',
				label: 'Case name',
				pattern: /((?:\*|<u>)?[^,;]+?\s+v\.\s+[^,;]+?(?:\*|<\/u>)?),\s+/y,
				insert: '${Party} v. ${Party}, ',
				ref: 'R 10.2 / B10.1.1',
				check: (m, from, opts) => checkCaseName(m[1]!, from, opts, false),
			},
			{
				id: 'docket',
				label: 'Docket number',
				pattern: /(No\.\s+[^,]+),\s+/y,
				optional: true,
				insert: 'No. ${Docket}, ',
				ref: 'R 10.8.1',
			},
			{
				id: 'database',
				label: 'WL / LEXIS identifier',
				pattern: /(\d{4}\s+(?:WL|U\.S\.\s+(?:App\.|Dist\.)\s+LEXIS)\s+\d+)/y,
				insert: '${Year} WL ${Number}',
				ref: 'R 10.8.1',
			},
			{
				id: 'pinpoint',
				label: 'Star page (, at *X)',
				pattern: /,\s+at\s+\*\d+(?:[–-]\d+)?/y,
				optional: true,
				insert: ', at *${Page}',
				ref: 'R 10.8.1',
			},
			{
				id: 'courtDate',
				label: '(Court Date)',
				pattern: /\s+\([^)]+\d{4}\)/y,
				insert: ' (${Court} ${Date})',
				ref: 'R 10.8.1',
			},
		],
	},

	// 9. Full Reported Case (Rule 10 / B10)
	{
		kind: 'case-full',
		label: 'Case (full citation)',
		claimAfter: 'reporter',
		elements: [
			{
				id: 'name',
				label: 'Case name (Party v. Party)',
				pattern: /((?:\*|<u>)?(?:In re\s+|Ex parte\s+|State ex rel\.\s+)?[^,;]+?(?:\s+v\.\s+[^,;]+?)?(?:\*|<\/u>)?),\s+(?=\d+\s+)/y,
				insert: '${Party} v. ${Party}, ',
				ref: 'R 10.2 / B10.1.1',
				check: (m, from, opts) => {
					const raw = m[1]!;
					// Must look like a case name (v./v/vs., In re, Ex parte) to avoid claiming articles.
					if (!/\b(?:vs?\.?|In re|Ex parte|Estate of|Matter of)\b/.test(raw)) return [];
					return checkCaseName(raw, from, opts, false);
				},
			},
			{
				id: 'reporter',
				label: 'Volume, Reporter, Page',
				pattern: REPORTER_RE,
				insert: '${Vol} ${Reporter} ${Page}',
				ref: 'R 10.3 / T1',
			},
			{
				id: 'pinpoint',
				label: 'Pinpoint page',
				pattern: /,\s+(\d+(?:[–-]\d+)?(?:\s+n\.\d+)?)/y,
				optional: true,
				insert: ', ${Pinpoint}',
				ref: 'R 10.3.2',
			},
			{
				id: 'courtYear',
				label: '(Court Year)',
				pattern: /\s+\(([^()]*?)\s*(\d{4})\)/y,
				insert: ' (${Court Year})',
				ref: 'R 10.4 / R 10.5',
				check: checkCaseParen,
			},
			{
				id: 'paren',
				label: 'Explanatory parenthetical',
				pattern: /\s+\([^)]+\)/y,
				optional: true,
				repeat: true,
				insert: ' (${explanation})',
				ref: 'R 1.5',
			},
		],
	},

	// 10. Short-Form Case (Rule 10.9 / B10.2)
	{
		kind: 'case-short',
		label: 'Case (short form)',
		claimAfter: 'reporter',
		elements: [
			{
				id: 'name',
				label: 'Short party name',
				pattern: /((?:\*|<u>)?[^,;]+?(?:\*|<\/u>)?)(?=,\s+\d+\s+)/y,
				insert: '*${Party}*',
				ref: 'R 10.9 / B10.2',
				check: (m, from, opts) => checkCaseName(m[1]!, from, opts, true),
			},
			{
				id: 'reporter',
				label: ', Vol. Reporter at Page',
				pattern: SHORT_REPORTER_RE,
				insert: ', ${Vol} ${Reporter} at ${Page}',
				ref: 'R 10.9',
			},
			{
				id: 'paren',
				label: 'Explanatory parenthetical',
				pattern: /\s+\([^)]+\)/y,
				optional: true,
				repeat: true,
				insert: ' (${explanation})',
			},
		],
	},

	// 11. Restatement (Rule 12.9.4)
	{
		kind: 'restatement',
		label: 'Restatement',
		claimAfter: 'restatement',
		elements: [
			{
				id: 'restatement',
				label: 'Restatement title',
				pattern: /(Restatement\s+\((?:First|Second|Third|Fourth)\)\s+of\s+[^§(]+?)\s+/y,
				insert: 'Restatement (Third) of ${Subject} ',
				ref: 'R 12.9.4',
			},
			{
				id: 'section',
				label: 'Section (§)',
				pattern: /(§§?\s*[\dA-Za-z.-]+(?:\s+cmt\.\s+[a-z])?)/y,
				insert: '§ ${Section}',
				ref: 'R 12.9.4',
			},
			{
				id: 'pub',
				label: '(Am. L. Inst. Year)',
				pattern: /\s+\(Am\.\s+L\.\s+Inst\.\s+\d{4}\)/y,
				insert: ' (Am. L. Inst. ${Year})',
				ref: 'R 12.9.4',
			},
		],
	},

	// 12. Legislative Materials (Rule 13)
	{
		kind: 'legislative',
		label: 'Legislative material',
		claimAfter: 'doc',
		elements: [
			{
				id: 'doc',
				label: 'Report / Bill (H.R. Rep. No. / S. Rep. No.)',
				pattern: /((?:H\.R\.|S\.)\s+(?:Rep\.|Doc\.|Res\.)\s+No\.\s+\d+-\d+|(?:H\.R\.|S\.)\s+\d+)/y,
				insert: 'H.R. Rep. No. ${Cong-Num}',
				ref: 'R 13.4',
			},
			{
				id: 'pinpoint',
				label: ', at Page',
				pattern: /,\s+(?:at\s+\d+(?:[–-]\d+)?|§§?\s*[\dA-Za-z.-]+)/y,
				optional: true,
				insert: ', at ${Page}',
				ref: 'R 13.4',
			},
			{
				id: 'year',
				label: '(Year)',
				pattern: /\s+\(\d{4}\)/y,
				insert: ' (${Year})',
				ref: 'R 13.4',
			},
			{
				id: 'paren',
				label: 'Parenthetical',
				pattern: /\s+\([^)]+\)/y,
				optional: true,
				repeat: true,
				insert: ' (${Conf. Rep.})',
			},
		],
	},

	// 13. Law Review / Journal Article (Rule 16.4 / B16)
	{
		kind: 'journal',
		label: 'Law review article',
		claimAfter: 'journal',
		elements: [
			{
				id: 'author',
				label: 'Author(s)',
				pattern: /([^,*]+),\s+(?=\*)/y,
				insert: '${Author}, ',
				ref: 'R 16.2 / R 15.1',
			},
			{
				id: 'title',
				label: '*Article Title*',
				pattern: /(\*[^*]+\*),\s+/y,
				insert: '*${Article Title}*, ',
				ref: 'R 16.3',
			},
			{
				id: 'journal',
				label: 'Vol. Journal Start Page',
				pattern: /(\d+)\s+([A-Z][A-Za-z.&'\- ]+\.)\s+(\d+)/y,
				insert: '${Vol} ${Journal Abbr.} ${Page}',
				ref: 'R 16.4 / T13',
			},
			{
				id: 'pinpoint',
				label: 'Pinpoint page',
				pattern: /,\s+(\d+(?:[–-]\d+)?)/y,
				optional: true,
				insert: ', ${Pinpoint}',
				ref: 'R 16.4',
			},
			{
				id: 'year',
				label: '(Year)',
				pattern: /\s+\(\d{4}\)/y,
				insert: ' (${Year})',
				ref: 'R 16.4',
			},
			{
				id: 'paren',
				label: 'Explanatory parenthetical',
				pattern: /\s+\([^)]+\)/y,
				optional: true,
				repeat: true,
				insert: ' (${explanation})',
			},
		],
	},

	// 14. Book / Treatise (Rule 15 / B15)
	{
		kind: 'book',
		label: 'Book / Treatise',
		claimAfter: 'editionYear',
		elements: [
			{
				id: 'author',
				label: 'Author(s)',
				pattern: /([^,;]+),\s+/y,
				insert: '${Author}, ',
				ref: 'R 15.1',
			},
			{
				id: 'title',
				label: 'Book title',
				pattern: /([^()]+?)(?=\s+(?:\d+(?:[–-]\d+)?\s+)?\()/y,
				insert: '${Book Title}',
				ref: 'R 15.3',
			},
			{
				id: 'pinpoint',
				label: 'Pinpoint page',
				pattern: /\s+(\d+(?:[–-]\d+)?|§§?\s*[\dA-Za-z.-]+)/y,
				optional: true,
				insert: ' ${Page}',
				ref: 'R 15.3',
			},
			{
				id: 'editionYear',
				label: '(Edition Year)',
				pattern: /\s+\((?:(?:\d+(?:st|d|th)\s+ed\.\s+)?(?:\d{4}))\)/y,
				insert: ' (${Year})',
				ref: 'R 15.4',
			},
			{
				id: 'paren',
				label: 'Explanatory parenthetical',
				pattern: /\s+\([^)]+\)/y,
				optional: true,
				repeat: true,
				insert: ' (${explanation})',
			},
		],
	},

	// 15. Internet Source (Rule 18.2.2 / B18)
	{
		kind: 'internet',
		label: 'Internet source',
		claimAfter: 'url',
		elements: [
			{
				id: 'lead',
				label: 'Author, *Title*, Site (Date), ',
				pattern: /(.+?),\s+(?=https?:\/\/)/y,
				insert: '${Author}, *${Title}*, ${Site} (${Date}), ',
				ref: 'R 18.2.2',
			},
			{
				id: 'url',
				label: 'URL',
				pattern: /(https?:\/\/[^\s,;)<>]+)/y,
				insert: '${https://example.com}',
				ref: 'R 18.2.2(d)',
			},
		],
	},

	// 16. Court Documents & Record Citations (Bluepages B17)
	{
		kind: 'court-doc',
		label: 'Court document (Bluepages B17)',
		claimAfter: 'doc',
		elements: [
			{
				id: 'doc',
				label: 'Document abbreviation (Compl., Tr., Decl., Aff., Mot.)',
				pattern: /((?:(?:Pl\.|Pls\.|Def\.|Defs\.)'\s+)?(?:Compl\.|Am\.\s+Compl\.|Answer|Mot\.|Mem\.|Decl\.|Aff\.|Tr\.|Dep\.|Ex\.|R\.|App\.|Br\.|Op\.))/y,
				insert: 'Compl.',
				ref: 'B17 / BT1',
			},
			{
				id: 'pinpoint',
				label: 'Pinpoint (¶ / at page / line)',
				pattern: /\s+(?:¶¶?\s*\d+(?:[–-]\d+)?|at\s+\d+(?:[–-]\d+)?|\d+:\d+(?:[–-]\d+)?|[A-Z0-9]+)/y,
				insert: ' ¶ ${12}',
				ref: 'B17.1.2',
			},
		],
	},
];

/** Run a sticky ElementSpec at `pos` inside `text`, returning the match without mutating shared RegExp state. */
function execSticky(re: RegExp, text: string, pos: number): RegExpExecArray | null {
	const clone = new RegExp(re.source, re.flags.includes('y') ? re.flags : `${re.flags}y`);
	clone.lastIndex = pos;
	return clone.exec(text);
}

/** Match a single SourceSpec left-to-right across `segment` (with any signal already stripped). */
export function matchSpec(spec: SourceSpec, segment: string, opts: BluebookOptions): SpecMatch {
	let pos = 0;
	const elements: MatchedElement[] = [];
	const issues: Issue[] = [];
	const prev: Record<string, string> = {};
	let claimed = false;
	const next: ElementSpec[] = [];

	for (let i = 0; i < spec.elements.length; i++) {
		const el = spec.elements[i]!;
		const m = execSticky(el.pattern, segment, pos);
		if (m && m[0].length > 0) {
			const val = (m[2] && el.id === 'reporter') ? m[2] : (m[1] ?? m[0]);
			elements.push({ spec: el, from: pos, to: pos + m[0].length, raw: m[0], value: val });
			if (el.check) issues.push(...el.check(m, pos, opts, prev));
			prev[el.id] = val;
			if (el.id === spec.claimAfter) claimed = true;
			pos += m[0].length;
			if (el.repeat) {
				i--;
			}
			continue;
		}
		if (el.optional) {
			if (pos >= segment.length) next.push(el);
			continue;
		}
		// Required element missing: record it as the next expected element and stop.
		next.push(el);
		break;
	}

	const requiredAfter = next.some((e) => !e.optional);
	const complete = claimed && !requiredAfter && pos === segment.length;
	return { spec, elements, pos, next, complete, claimed, issues };
}
