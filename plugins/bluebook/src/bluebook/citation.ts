/**
 * Footnote / citation-sentence segmentation, Bluebook source matching, signal handling,
 * and next-element suggestion engine (for both Whitepages and Bluepages).
 */
import { SIGNALS, escapeRegExp } from './data';
import { type ElementSpec, SOURCE_SPECS, type SpecMatch, matchSpec } from './grammar';
import { lintCitation } from './lint';
import { MATERIALS } from './materials';
import { type BluebookOptions, type Issue, shiftIssue } from './types';

export interface Segment {
	from: number;
	to: number;
	raw: string;
	signal?: string;
	/** Offset of `body` within the footnote string. */
	bodyFrom: number;
	body: string;
	finished: boolean;
}

export interface Suggestion {
	label: string;
	detail: string;
	insert: string;
	ref?: string;
	required?: boolean;
}

const SIGNAL_RE = new RegExp(
	`^(?:(\\*|<u>)?(${SIGNALS.map(escapeRegExp).join('|')})(\\*|<\\/u>)?)(?:\\s+|$)`,
	'i',
);

/**
 * Split a footnote body into citation segments on top-level semicolons (`;`).
 * Respects parentheses, quotes, italics, and URLs so parenthetical semicolons stay intact.
 */
export function splitSegments(text: string): Segment[] {
	const out: Segment[] = [];
	let start = 0;
	let parens = 0;
	let inQuote = false;
	let inCode = false;

	const push = (end: number, finished: boolean) => {
		const rawSlice = text.slice(start, end);
		const leadSpaces = rawSlice.length - rawSlice.trimStart().length;
		const trimmed = rawSlice.trim();
		if (!trimmed) return;
		const from = start + leadSpaces;
		const to = from + trimmed.length;
		// Strip trailing closing period from body for grammar matching (closing-period rule checks raw end separately).
		const hasDot = trimmed.endsWith('.') && !/(?:U\.S\.|S\. Ct\.|F\.|Cir\.|Dist\.|Const\.|ed\.|Id\.\*?|et al\.|Rev\.|J\.|Code\.|P\.|Evid\.|Compl\.|Tr\.)$/.test(trimmed);
		const clean = hasDot ? trimmed.slice(0, -1).trimEnd() : trimmed;

		let bodyFrom = from;
		let body = clean;
		let signal: string | undefined;
		const sm = SIGNAL_RE.exec(clean);
		if (sm) {
			signal = sm[2]!;
			bodyFrom = from + sm[0].length;
			body = clean.slice(sm[0].length);
		}
		out.push({ from, to, raw: trimmed, signal, bodyFrom, body, finished });
	};

	for (let i = 0; i < text.length; i++) {
		const ch = text[i]!;
		if (ch === '`') { inCode = !inCode; continue; }
		if (inCode) continue;
		if (ch === '"' || ch === '“' || ch === '”') { inQuote = !inQuote; continue; }
		if (inQuote) continue;
		if (ch === '(') { parens++; continue; }
		if (ch === ')' && parens > 0) { parens--; continue; }
		if (ch === ';' && parens === 0) {
			push(i, true);
			start = i + 1;
		}
	}
	push(text.length, text.trimEnd().endsWith('.'));
	return out;
}

/** Rank candidate SourceSpec matches for a segment body: complete+consumed > claimed > partial. */
export function rankMatches(body: string, opts: BluebookOptions): SpecMatch[] {
	return SOURCE_SPECS
		.map((spec) => matchSpec(spec, body, opts))
		.filter((m) => m.elements.length > 0)
		.sort((a, b) => {
			if (a.complete !== b.complete) return a.complete ? -1 : 1;
			if (a.claimed !== b.claimed) return a.claimed ? -1 : 1;
			if (a.pos !== b.pos) return b.pos - a.pos;
			return b.elements.length - a.elements.length;
		});
}

export interface SegmentAnalysis {
	segment: Segment;
	match: SpecMatch | null;
	issues: Issue[];
}

export interface FootnoteAnalysis {
	segments: SegmentAnalysis[];
	issues: Issue[];
}

/** Analyse one citation segment against Bluebook grammar specs. */
export function analyseSegment(segment: Segment, opts: BluebookOptions, inProgress = false): SegmentAnalysis {
	const ranked = rankMatches(segment.body, opts);
	const best = ranked[0] ?? null;
	const issues: Issue[] = [];

	if (best && best.claimed) {
		for (const iss of best.issues) issues.push(shiftIssue(iss, segment.bodyFrom));
		if (!inProgress && !best.complete) {
			const missing = best.next.find((e) => !e.optional);
			if (missing) {
				issues.push({
					rule: 'incomplete-citation',
					severity: 'warning',
					from: segment.bodyFrom + best.pos,
					to: segment.to,
					message: `${best.spec.label}: expected ${missing.label}.`,
					ref: missing.ref,
				});
			}
		}
	}
	return { segment, match: best?.claimed ? best : null, issues };
}

/** Analyse a whole footnote or citation sentence (lint rules + grammar + closing period). */
export function analyseFootnote(text: string, opts: BluebookOptions, inProgress = false): FootnoteAnalysis {
	const issues: Issue[] = [...lintCitation(text, opts)];
	const segments = splitSegments(text).map((seg) => analyseSegment(seg, opts, inProgress));
	for (const sa of segments) issues.push(...sa.issues);

	// Closing period check on citation sentences (Rule 1.1 / B1.1) when not actively typing.
	const trimmed = text.trimEnd();
	if (!inProgress && trimmed.length > 0 && segments.some((s) => s.match !== null)) {
		const endsWithStop = /[.!?]["”’*]*$/.test(trimmed);
		if (!endsWithStop) {
			issues.push({
				rule: 'closing-period',
				severity: 'error',
				from: Math.max(0, trimmed.length - 1),
				to: trimmed.length,
				message: 'Bluebook citation sentences end with a period.',
				ref: opts.mode === 'bluepages' ? 'B1.1' : 'R 1.1',
				fix: { from: trimmed.length, to: trimmed.length, insert: '.', label: 'Add closing period' },
			});
		}
	}

	return { segments, issues };
}

/** Suggestions at the start of an empty citation or after a signal. */
function startSuggestions(opts: BluebookOptions): Suggestion[] {
	return MATERIALS.slice(0, 10).map((m) => ({
		label: m.label,
		detail: m.detail,
		insert: m.template(opts.mode),
		ref: m.ref,
	}));
}

/** Suggest the next Bluebook citation element(s) given the text before the cursor inside a footnote. */
export function suggestNext(before: string, opts: BluebookOptions): Suggestion[] {
	const segs = splitSegments(before);
	const current = segs[segs.length - 1];
	if (!current || current.body.trim() === '') return startSuggestions(opts);

	const ranked = rankMatches(current.body, opts);
	const best = ranked[0];
	if (!best) return startSuggestions(opts);

	const out: Suggestion[] = [];
	const add = (el: ElementSpec) => {
		if (!el.insert) return;
		out.push({
			label: el.label,
			detail: el.insert.replace(/\$\{([^}]+)\}/g, '$1'),
			insert: el.insert,
			ref: el.ref,
			required: !el.optional,
		});
	};
	for (const el of best.next) add(el);
	if (best.complete && !before.trimEnd().endsWith('.')) {
		out.push({ label: 'Close citation (.)', detail: 'End citation sentence with a period', insert: '.', ref: 'R 1.1' });
		out.push({ label: 'Another authority (; )', detail: 'Append another citation in the string', insert: '; ', ref: 'R 1.4' });
	}
	return out;
}

/** Short label for the status bar / ghost hint showing the next expected element. */
export function nextRequired(before: string, opts: BluebookOptions): string | null {
	const list = suggestNext(before, opts);
	const req = list.find((s) => s.required);
	return req ? req.label : null;
}
