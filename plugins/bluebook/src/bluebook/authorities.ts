/**
 * US Table of Authorities (TOA) generator following federal/state appellate brief order:
 *   1. Cases
 *   2. Constitutions
 *   3. Statutes & Rules
 *   4. Administrative & Executive Materials
 *   5. Other Authorities (Books, Law Review Articles, Restatements, Legislative & Internet)
 */
import { scanFootnotes } from '../footnotes';
import { analyseFootnote } from './citation';
import type { SourceKind } from './grammar';
import type { BluebookOptions } from './types';

export type AuthorityCategory =
	| 'Cases'
	| 'Constitutions'
	| 'Statutes & Rules'
	| 'Administrative & Executive Materials'
	| 'Other Authorities';

export const TOA_ORDER: AuthorityCategory[] = [
	'Cases',
	'Constitutions',
	'Statutes & Rules',
	'Administrative & Executive Materials',
	'Other Authorities',
];

export interface AuthorityEntry {
	category: AuthorityCategory;
	/** Clean authority text (pinpoints and explanatory parentheticals stripped). */
	citation: string;
	/** Sort key (stripped of Markdown formatting). */
	sortKey: string;
	/** 1-based footnote numbers where cited (empty if only inline). */
	notes: number[];
}

export interface TableOfAuthorities {
	sections: { category: AuthorityCategory; entries: AuthorityEntry[] }[];
}

function categoryOf(kind: SourceKind): AuthorityCategory | null {
	switch (kind) {
		case 'case-full':
		case 'case-wl':
			return 'Cases';
		case 'constitution':
			return 'Constitutions';
		case 'statute':
		case 'rule':
			return 'Statutes & Rules';
		case 'regulation':
			return 'Administrative & Executive Materials';
		case 'journal':
		case 'book':
		case 'restatement':
		case 'legislative':
		case 'internet':
			return 'Other Authorities';
		default:
			return null;
	}
}

/** Strip trailing explanatory parentheticals and pinpoints for a clean TOA listing. */
function cleanForToa(raw: string, kind: SourceKind): string {
	let s = raw.replace(/\.$/, '').trim();
	// Strip trailing explanatory parentheticals after the date parenthetical.
	s = s.replace(/(\(\s*[^()]*\d{4}\s*\))(?:\s+\([^)]+\))+$/, '$1');
	if (kind === 'case-full') {
		// Strip pinpoint between start page and (Court Year): "347 U.S. 483, 495 (1954)" → "347 U.S. 483 (1954)"
		s = s.replace(/(\d+),\s+\d+(?:[–-]\d+)?(?:\s+n\.\d+)?(?=\s+\()/, '$1');
	} else if (kind === 'journal') {
		s = s.replace(/(\d+),\s+\d+(?:[–-]\d+)?(?=\s+\(\d{4}\))/, '$1');
	}
	return s;
}

const collator = new Intl.Collator('en-US', { sensitivity: 'base', numeric: true });

/** Extract and group every full authority cited in the note's footnotes. */
export function buildTableOfAuthorities(doc: string, opts: BluebookOptions): TableOfAuthorities {
	const scan = scanFootnotes(doc);
	const byKey = new Map<string, AuthorityEntry>();

	for (const def of scan.defs) {
		const fnNum = scan.order.get(def.label) ?? 0;
		const fa = analyseFootnote(def.body, opts, false);
		for (const sa of fa.segments) {
			const kind = sa.match?.spec.kind;
			if (!kind) continue;
			const cat = categoryOf(kind);
			if (!cat) continue;
			const citation = cleanForToa(sa.segment.body, kind);
			if (!citation) continue;
			const sortKey = citation.replace(/\*|<\/?u>/g, '').trim();
			const mapKey = `${cat}::${sortKey.toLowerCase()}`;
			const existing = byKey.get(mapKey);
			if (existing) {
				if (fnNum > 0 && !existing.notes.includes(fnNum)) existing.notes.push(fnNum);
			} else {
				byKey.set(mapKey, { category: cat, citation, sortKey, notes: fnNum > 0 ? [fnNum] : [] });
			}
		}
	}

	const sections: { category: AuthorityCategory; entries: AuthorityEntry[] }[] = [];
	for (const category of TOA_ORDER) {
		const entries = [...byKey.values()]
			.filter((e) => e.category === category)
			.sort((a, b) => collator.compare(a.sortKey, b.sortKey));
		for (const e of entries) e.notes.sort((a, b) => a - b);
		if (entries.length > 0) sections.push({ category, entries });
	}
	return { sections };
}

/** Format note references (`n. 1`, `nn. 1, 4`, or `passim` when cited 5+ times). */
export function formatNoteRefs(notes: number[]): string {
	if (notes.length === 0) return '';
	if (notes.length >= 5) return 'passim';
	return notes.length === 1 ? `n. ${notes[0]}` : `nn. ${notes.join(', ')}`;
}

/** Render the Table of Authorities as Markdown. */
export function renderAuthoritiesMarkdown(toa: TableOfAuthorities): string {
	if (toa.sections.length === 0) return '';
	const lines: string[] = ['## Table of Authorities', ''];
	for (const sec of toa.sections) {
		lines.push(`### ${sec.category}`, '');
		for (const entry of sec.entries) {
			const refs = formatNoteRefs(entry.notes);
			lines.push(refs ? `- ${entry.citation} (${refs})` : `- ${entry.citation}`);
		}
		lines.push('');
	}
	return lines.join('\n').trimEnd();
}

/** Insert or replace the `## Table of Authorities` section in a Markdown note. */
export function withTableOfAuthorities(doc: string, opts: BluebookOptions): { text: string; count: number } {
	const toa = buildTableOfAuthorities(doc, opts);
	const count = toa.sections.reduce((n, s) => n + s.entries.length, 0);
	if (count === 0) return { text: doc, count: 0 };
	const rendered = renderAuthoritiesMarkdown(toa);
	const existing = /\n*^#{1,2}\s+Table of Authorities\b[\s\S]*$/im.exec(doc);
	if (existing && existing.index !== undefined) {
		const before = doc.slice(0, existing.index).replace(/\n+$/, '');
		return { text: `${before}\n\n${rendered}\n`, count };
	}
	return { text: `${doc.replace(/\n+$/, '')}\n\n${rendered}\n`, count };
}
