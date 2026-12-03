/** Editor cursor context helpers for footnotes, snippet expansion, and stale-fix safety. */
import type { Text } from '@codemirror/state';
import type { Fix } from '../bluebook/types';
import { type FootnoteDef, scanFootnotes } from '../footnotes';

export interface FootnoteCursor {
	def: FootnoteDef;
	/** Text of the footnote body before the cursor. */
	before: string;
	/** Cursor offset relative to `def.bodyFrom`. */
	offset: number;
}

/** Return the footnote definition enclosing `pos`, if the cursor is inside a footnote body. */
export function footnoteAt(doc: string, pos: number): FootnoteCursor | null {
	const scan = scanFootnotes(doc);
	for (const def of scan.defs) {
		if (pos >= def.bodyFrom && pos <= def.bodyTo) {
			return { def, before: doc.slice(def.bodyFrom, pos), offset: pos - def.bodyFrom };
		}
	}
	return null;
}

export interface ExpandedSnippet {
	text: string;
	/** Placeholder ranges relative to the start of `text`. */
	stops: { from: number; to: number }[];
}

/** Expand `${Placeholder}` markers into plain text and track each placeholder's selection range. */
export function expandSnippet(template: string): ExpandedSnippet {
	let text = '';
	const stops: { from: number; to: number }[] = [];
	let i = 0;
	while (i < template.length) {
		if (template[i] === '$' && template[i + 1] === '{') {
			const end = template.indexOf('}', i + 2);
			if (end > i + 2) {
				const label = template.slice(i + 2, end);
				const from = text.length;
				text += label;
				stops.push({ from, to: text.length });
				i = end + 1;
				continue;
			}
		}
		text += template[i]!;
		i++;
	}
	return { text, stops };
}

/**
 * Guard against stale hover tooltips: only return a CM6 change spec if the document still matches
 * the snapshot from which the fix was computed (at least on the target range).
 */
export function fixChange(doc: Text, shownDoc: string, fix: Fix): { from: number; to: number; insert: string } | null {
	if (doc.length !== shownDoc.length) return null;
	if (fix.from < 0 || fix.to > doc.length || fix.from > fix.to) return null;
	if (doc.sliceString(fix.from, fix.to) !== shownDoc.slice(fix.from, fix.to)) return null;
	return { from: fix.from, to: fix.to, insert: fix.insert };
}

/** Return the offset of the `[^label]` reference corresponding to a footnote definition. */
export function referenceFor(doc: string, label: string): number | null {
	const scan = scanFootnotes(doc);
	const ref = scan.refs.find((r) => !r.inline && r.label === label);
	return ref ? ref.to : null;
}
