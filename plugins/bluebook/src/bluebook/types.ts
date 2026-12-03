/** Core types for Bluebook (21st ed.) Whitepages and Bluepages citation analysis. */

export type Severity = 'error' | 'warning' | 'info';

/**
 * Bluebook citation style mode:
 * - `whitepages`: Academic / Law Review rules (Rules 1–21): roman full case names in footnotes,
 *   italicised short case names, Large & Small Caps for books, journals, constitutions, and statutes.
 * - `bluepages`: Practitioner / Court Filing & Legal Memorandum rules (Rules B1–B21): italicised or
 *   underlined case names in all citations, no Small Caps, supports inline citation sentences and footnotes.
 */
export type BluebookMode = 'whitepages' | 'bluepages';

/** Case/signal emphasis style in Bluepages mode (Rule B2). */
export type EmphasisStyle = 'italic' | 'underline';

export interface BluebookOptions {
	mode: BluebookMode;
	emphasis: EmphasisStyle;
	/** In Bluepages mode, also check inline citation sentences in body paragraphs (not just footnotes). */
	checkInline: boolean;
}

export const DEFAULT_BLUEBOOK_OPTIONS: BluebookOptions = {
	mode: 'whitepages',
	emphasis: 'italic',
	checkInline: true,
};

export interface Fix {
	/** 0-based character offset in the enclosing string (shifted to document offsets by shiftIssue). */
	from: number;
	to: number;
	insert: string;
	label?: string;
}

export interface Issue {
	rule: string;
	severity: Severity;
	from: number;
	to: number;
	message: string;
	/** Bluebook 21st ed. rule citation (e.g. "R 10.2.1(c) / T6", "B2", "R 4.1"). */
	ref?: string;
	fix?: Fix;
}

export function shiftIssue(issue: Issue, delta: number): Issue {
	return {
		...issue,
		from: issue.from + delta,
		to: issue.to + delta,
		fix: issue.fix ? { ...issue.fix, from: issue.fix.from + delta, to: issue.fix.to + delta } : undefined,
	};
}
