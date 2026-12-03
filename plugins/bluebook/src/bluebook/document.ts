/**
 * Whole-document Bluebook (21st ed.) analysis:
 * - Footnote marker placement (Rule 1.1(a): after punctuation, no leading space), undefined/unused defs
 * - Every footnote's grammar & style rules (Whitepages or Bluepages)
 * - Cross-footnote rules: Id. in fn 1, Id. after multi-authority fn, supra note X missing/forward,
 *   prohibited supra for cases/statutes/constitutions (Rule 4.2 / B4), repeat full citations
 * - In Bluepages mode with `checkInline`, also checks inline brief/memo citation sentences in body prose
 * - Multi-pass non-overlapping `applyFixes()`.
 */
import { type FootnoteDef, excludedRanges, inRanges, scanFootnotes } from '../footnotes';
import { type FootnoteAnalysis, analyseFootnote } from './citation';
import { US_REPORTERS, escapeRegExp } from './data';
import { type BluebookOptions, type Fix, type Issue, shiftIssue } from './types';

export interface DocumentAnalysis {
	issues: Issue[];
	footnotes: Map<string, FootnoteAnalysis>;
}

/** Identify a canonical key for a full authority to detect repeats and track Id./supra targets. */
function authorityKey(body: string, kind: string): string | null {
	if (kind === 'id' || kind === 'supra' || kind === 'infra' || kind === 'case-short') return null;
	if (kind === 'case-full' || kind === 'case-wl') {
		const name = body.split(',')[0]?.replace(/\*|<\/?u>/g, '').trim().toLowerCase() ?? '';
		return name ? `case:${name}` : null;
	}
	if (kind === 'statute' || kind === 'constitution' || kind === 'rule' || kind === 'regulation') {
		return `${kind}:${body.replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase()}`;
	}
	return `${kind}:${body.slice(0, 60).toLowerCase().trim()}`;
}

/** Kinds for which Bluebook Rule 4.2 / B4 forbids `supra` short forms. */
const NO_SUPRA_KINDS = new Set(['case-full', 'case-wl', 'statute', 'constitution', 'rule', 'regulation']);

const INLINE_CITE_RE = new RegExp(
	`(?:\\*[^*\\n]{3,90}?\\s+v\\.\\s+[^*\\n]{2,90}?\\*|<u>[^<\\n]{3,90}?\\s+v\\.\\s+[^<\\n]{2,90}?<\\/u>|[A-Z][^.\\n;]{1,80}?\\s+vs?\\.?\\s+[A-Z][^,\\n]{1,80}?),\\s+\\d+\\s+(?:${US_REPORTERS.map(escapeRegExp).join('|')})\\s+\\d+[^.\\n]*\\.?`,
	'g',
);

/** Widen zero-width or single-punctuation issues so underlines are clearly visible and hoverable. */
function visible(issue: Issue, docLen: number): Issue {
	if (issue.to > issue.from) return issue;
	const from = Math.max(0, issue.from - 1);
	const to = Math.min(docLen, Math.max(issue.to, from + 1));
	return { ...issue, from, to };
}

/** Analyse an entire Markdown note under Bluebook rules. */
export function analyseDocument(doc: string, opts: BluebookOptions, cursor = -1): DocumentAnalysis {
	const scan = scanFootnotes(doc);
	const issues: Issue[] = [];
	const footnotes = new Map<string, FootnoteAnalysis>();
	const defByLabel = new Map<string, FootnoteDef>();
	for (const d of scan.defs) {
		if (!defByLabel.has(d.label)) defByLabel.set(d.label, d);
	}

	const refCounts = new Map<string, number>();
	for (const r of scan.refs) {
		refCounts.set(r.label, (refCounts.get(r.label) ?? 0) + 1);
		if (!r.inline && !defByLabel.has(r.label)) {
			issues.push({
				rule: 'ref-undefined',
				severity: 'error',
				from: r.from,
				to: r.to,
				message: `Footnote [^${r.label}] has no definition.`,
			});
		}
		if (!r.inline && (refCounts.get(r.label) ?? 0) > 1) {
			issues.push({
				rule: 'ref-reused',
				severity: 'warning',
				from: r.from,
				to: r.to,
				message: `Footnote [^${r.label}] is referenced more than once.`,
			});
		}
		// Rule 1.1(a): no space before footnote call number.
		if (r.from > 0 && doc[r.from - 1] === ' ') {
			issues.push({
				rule: 'ref-space',
				severity: 'warning',
				from: r.from - 1,
				to: r.to,
				message: 'Remove the space before the footnote call number.',
				ref: 'R 1.1(a)',
				fix: { from: r.from - 1, to: r.from, insert: '', label: 'Remove space before footnote' },
			});
		}
		// Rule 1.1(a): footnote call number goes after closing punctuation (period, comma, quotation mark).
		const after = doc[r.to];
		if (after === '.' || after === ',' || after === ';' || after === ':') {
			issues.push({
				rule: 'ref-after-punct',
				severity: 'warning',
				from: r.from,
				to: r.to + 1,
				message: `Place the footnote call number after "${after}".`,
				ref: 'R 1.1(a)',
				fix: { from: r.from, to: r.to + 1, insert: `${after}${doc.slice(r.from, r.to)}`, label: `Move after "${after}"` },
			});
		}
	}

	for (const d of scan.defs) {
		if (!refCounts.has(d.label)) {
			issues.push({
				rule: 'def-unused',
				severity: 'info',
				from: d.from,
				to: Math.min(d.to, d.from + d.label.length + 4),
				message: `Footnote [^${d.label}] is defined but never referenced in the text.`,
			});
		}
	}

	// Track per-footnote authorities in reading order for cross-footnote Id. / supra / repeat checks.
	interface FnRecord {
		num: number;
		label: string;
		kinds: string[];
		keys: string[];
	}
	const seenNotes = new Map<number, FnRecord>();
	const firstCited = new Map<string, number>();
	let prevFn: FnRecord | null = null;

	const orderedLabels: string[] = [];
	for (const r of scan.refs) {
		if (!r.inline && !orderedLabels.includes(r.label) && defByLabel.has(r.label)) orderedLabels.push(r.label);
	}
	for (const d of scan.defs) {
		if (!orderedLabels.includes(d.label)) orderedLabels.push(d.label);
	}

	for (const label of orderedLabels) {
		const def = defByLabel.get(label);
		if (!def) continue;
		const fnNum = scan.order.get(label) ?? 0;
		const inProgress = cursor >= def.bodyFrom && cursor <= def.bodyTo;
		const fa = analyseFootnote(def.body, opts, inProgress);
		footnotes.set(label, fa);
		for (const iss of fa.issues) issues.push(shiftIssue(iss, def.bodyFrom));

		const kinds: string[] = [];
		const keys: string[] = [];
		for (const sa of fa.segments) {
			const kind = sa.match?.spec.kind;
			if (!kind) continue;
			kinds.push(kind);

			// Cross-footnote Id. checks (Rule 4.1)
			if (kind === 'id') {
				if (!prevFn || prevFn.kinds.length === 0) {
					issues.push({
						rule: 'id-no-source',
						severity: 'error',
						from: def.bodyFrom + sa.segment.from,
						to: def.bodyFrom + sa.segment.to,
						message: 'Cannot use "Id." here: there is no immediately preceding authority.',
						ref: 'R 4.1 / B4',
					});
				} else if (prevFn.kinds.length > 1) {
					issues.push({
						rule: 'id-multiple',
						severity: 'warning',
						from: def.bodyFrom + sa.segment.from,
						to: def.bodyFrom + sa.segment.to,
						message: `Footnote ${prevFn.num} cites multiple authorities; avoid "Id." when the referent is ambiguous.`,
						ref: 'R 4.1',
					});
				}
			}

			// Cross-footnote supra checks (Rule 4.2 / B4)
			if (kind === 'supra') {
				const nm = /\bnote\s+(\d+)\b/i.exec(sa.segment.body);
				if (nm) {
					const targetNum = Number(nm[1]);
					if (fnNum > 0 && targetNum >= fnNum) {
						issues.push({
							rule: 'supra-forward',
							severity: 'error',
							from: def.bodyFrom + sa.segment.from,
							to: def.bodyFrom + sa.segment.to,
							message: `"supra note ${targetNum}" points forward (use "infra" for later notes).`,
							ref: 'R 4.2 / R 3.5',
						});
					} else {
						const target = seenNotes.get(targetNum);
						if (!target) {
							issues.push({
								rule: 'supra-missing',
								severity: 'error',
								from: def.bodyFrom + sa.segment.from,
								to: def.bodyFrom + sa.segment.to,
								message: `Footnote ${targetNum} referenced by "supra note ${targetNum}" does not exist.`,
								ref: 'R 4.2',
							});
						} else if (target.kinds.length > 0 && target.kinds.every((k) => NO_SUPRA_KINDS.has(k))) {
							issues.push({
								rule: 'supra-disallowed-source',
								severity: 'error',
								from: def.bodyFrom + sa.segment.from,
								to: def.bodyFrom + sa.segment.to,
								message: 'Bluebook Rule 4.2 forbids "supra" for cases, statutes, constitutions, and regulations; use a short-form citation instead.',
								ref: 'R 4.2 / B4',
							});
						}
					}
				}
			}

			// Track repeat full citations
			const key = authorityKey(sa.segment.body, kind);
			if (key) {
				keys.push(key);
				const prevCited = firstCited.get(key);
				if (prevCited !== undefined && prevFn && prevFn.keys.length === 1 && prevFn.keys[0] === key) {
					issues.push({
						rule: 'use-id',
						severity: 'info',
						from: def.bodyFrom + sa.segment.from,
						to: def.bodyFrom + sa.segment.to,
						message: `Same authority as footnote ${prevFn.num}; consider using "*Id.*" here.`,
						ref: 'R 4.1',
					});
				} else if (prevCited !== undefined && (kind === 'case-full' || kind === 'journal' || kind === 'book')) {
					issues.push({
						rule: 'repeat-citation',
						severity: 'info',
						from: def.bodyFrom + sa.segment.from,
						to: def.bodyFrom + sa.segment.to,
						message: `Already cited in full at footnote ${prevCited}; consider a Bluebook short form.`,
						ref: kind === 'case-full' ? 'R 10.9 / B10.2' : 'R 4.2',
					});
				} else if (fnNum > 0) {
					firstCited.set(key, fnNum);
				}
			}
		}

		const rec: FnRecord = { num: fnNum, label, kinds, keys };
		if (fnNum > 0) seenNotes.set(fnNum, rec);
		prevFn = rec;
	}

	// Bluepages mode: optionally check inline citation sentences in body prose (court briefs / memos).
	if (opts.mode === 'bluepages' && opts.checkInline) {
		const skip = [...excludedRanges(doc), ...scan.defs.map((d): [number, number] => [d.from, d.to])].sort((a, b) => a[0] - b[0]);
		for (const m of doc.matchAll(INLINE_CITE_RE)) {
			const from = m.index ?? 0;
			if (inRanges(from, skip)) continue;
			const raw = m[0];
			const inProg = cursor >= from && cursor <= from + raw.length;
			const fa = analyseFootnote(raw, opts, inProg);
			for (const iss of fa.issues) issues.push(shiftIssue(iss, from));
		}
	}

	// Deduplicate by (rule, from, to), sort by offset, and widen zero-width spans.
	const seen = new Set<string>();
	const deduped: Issue[] = [];
	for (const iss of issues) {
		const k = `${iss.rule}:${iss.from}:${iss.to}`;
		if (seen.has(k)) continue;
		seen.add(k);
		deduped.push(visible(iss, doc.length));
	}
	deduped.sort((a, b) => a.from - b.from || a.to - b.to);
	return { issues: deduped, footnotes };
}

/** Apply all non-overlapping fixes from back to front, returning the updated text and count applied. */
export function applyFixes(doc: string, issues: Issue[]): { text: string; count: number } {
	const fixes: Fix[] = issues
		.map((i) => i.fix)
		.filter((f): f is Fix => !!f)
		.sort((a, b) => a.from - b.from || a.to - b.to);

	const chosen: Fix[] = [];
	let lastEnd = -1;
	for (const f of fixes) {
		if (f.from < lastEnd) continue;
		chosen.push(f);
		lastEnd = Math.max(lastEnd, f.to);
	}
	let out = doc;
	for (let i = chosen.length - 1; i >= 0; i--) {
		const f = chosen[i]!;
		out = out.slice(0, f.from) + f.insert + out.slice(f.to);
	}
	return { text: out, count: chosen.length };
}

/** Run up to 4 fix passes (fixing one issue can expose or resolve another). */
export function fixAll(doc: string, opts: BluebookOptions): { text: string; total: number } {
	let text = doc;
	let total = 0;
	for (let pass = 0; pass < 4; pass++) {
		const { issues } = analyseDocument(text, opts);
		const res = applyFixes(text, issues);
		if (res.count === 0) break;
		text = res.text;
		total += res.count;
	}
	return { text, total };
}
