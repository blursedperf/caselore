/**
 * Whole-citation Bluebook (21st ed.) style rules (Rules 1–6, B1–B6, T1, T12, T16).
 * Every rule produces exact character ranges and one-click fixes where unambiguous.
 */
import { SPACING_FIXES, T12_MONTHS, T12_WRONG_ABBRS, shortenBluebookSpan } from './data';
import type { BluebookOptions, Issue } from './types';

/** Find spans to protect from style linting (inline code, URLs, and quoted prose). */
function protectedRanges(text: string): [number, number][] {
	const ranges: [number, number][] = [];
	for (const re of [/`[^`]+`/g, /https?:\/\/[^\s,;)<>]+/g, /["“][^"”]+["”]/g]) {
		for (const m of text.matchAll(re)) {
			const s = m.index ?? 0;
			ranges.push([s, s + m[0].length]);
		}
	}
	ranges.sort((a, b) => a[0] - b[0]);
	return ranges;
}

function inside(pos: number, ranges: [number, number][]): boolean {
	for (const [a, b] of ranges) {
		if (pos < a) return false;
		if (pos >= a && pos < b) return true;
	}
	return false;
}

/** Run all Bluebook style rules over a citation text (footnote body or inline citation sentence). */
export function lintCitation(text: string, opts: BluebookOptions): Issue[] {
	const issues: Issue[] = [];
	const skip = protectedRanges(text);

	// 1. Ibid. → *Id.* (Bluebook Rule 4.1: never uses "Ibid.")
	for (const m of text.matchAll(/\b(\*?Ibid\.?\*?)\b\.?/gi)) {
		const from = m.index ?? 0;
		if (inside(from, skip)) continue;
		const want = opts.mode === 'bluepages' && opts.emphasis === 'underline' ? '<u>Id.</u>' : '*Id.*';
		issues.push({
			rule: 'no-ibid',
			severity: 'error',
			from,
			to: from + m[0].length,
			message: `Bluebook uses ${want}, not "Ibid.".`,
			ref: 'R 4.1 / B4',
			fix: { from, to: from + m[0].length, insert: want, label: `Replace with ${want}` },
		});
	}

	// 2. Comma after Id. / Ibid. (*Id.*, at → *Id.* at) — Rule 4.1
	for (const m of text.matchAll(/(\*Id\.\*|<u>Id\.<\/u>|Id\.|Ibid\.)(,\s+at\b)/gi)) {
		const from = (m.index ?? 0) + m[1]!.length;
		if (inside(from, skip)) continue;
		issues.push({
			rule: 'id-no-comma',
			severity: 'error',
			from,
			to: from + m[2]!.length,
			message: 'Do not place a comma after "Id." before "at".',
			ref: 'R 4.1',
			fix: { from, to: from + m[2]!.length, insert: ' at', label: 'Remove comma after Id.' },
		});
	}

	// 3. "v" without period or "vs." → "v." (Rule 10.2 / B10.1.1 — exact opposite of AGLC4!)
	for (const m of text.matchAll(/(?<=[A-Za-z.)']\s)(vs\.?|v)(?=\s+[A-Z])/g)) {
		const from = m.index ?? 0;
		if (inside(from, skip)) continue;
		issues.push({
			rule: 'versus-period',
			severity: 'error',
			from,
			to: from + m[0].length,
			message: 'Use "v." (with a period) between party names in Bluebook citations.',
			ref: 'R 10.2 / B10.1.1',
			fix: { from, to: from + m[0].length, insert: 'v.', label: 'Change to "v."' },
		});
	}

	// 4. Ordinals "2nd" / "3rd" → "2d" / "3d" in reporters, circuits, editions, and series (Rule 6.2(b) / T16)
	for (const m of text.matchAll(/\b(\d*)(2nd|3rd)\b/g)) {
		const from = m.index ?? 0;
		if (inside(from, skip)) continue;
		const fixed = m[0].endsWith('2nd') ? `${m[1]}2d` : `${m[1]}3d`;
		issues.push({
			rule: 'ordinal-2d-3d',
			severity: 'error',
			from,
			to: from + m[0].length,
			message: `Bluebook uses "${fixed}" rather than "${m[0]}".`,
			ref: 'R 6.2(b) / T16',
			fix: { from, to: from + m[0].length, insert: fixed, label: `Change to ${fixed}` },
		});
	}

	// 5. Reporter & court spacing (Rule 6.1(a))
	for (const [re, replacement, msg] of SPACING_FIXES) {
		for (const m of text.matchAll(re)) {
			const from = m.index ?? 0;
			if (inside(from, skip)) continue;
			issues.push({
				rule: 'spacing-rule-6-1',
				severity: 'warning',
				from,
				to: from + m[0].length,
				message: msg,
				ref: 'R 6.1(a)',
				fix: { from, to: from + m[0].length, insert: replacement, label: `Change to "${replacement}"` },
			});
		}
	}

	// 6. Missing space after § or ¶ (Rule 6.2(c): "§1983" → "§ 1983")
	for (const m of text.matchAll(/(§§?|¶¶?)(\d)/g)) {
		const from = m.index ?? 0;
		if (inside(from, skip)) continue;
		const fixed = `${m[1]} ${m[2]}`;
		issues.push({
			rule: 'section-symbol-space',
			severity: 'error',
			from,
			to: from + m[0].length,
			message: `Insert a space after "${m[1]}".`,
			ref: 'R 6.2(c)',
			fix: { from, to: from + m[0].length, insert: fixed, label: `Insert space (${fixed})` },
		});
	}

	// 7. "sec." / "s." → "§" and "para." → "¶" in citations (Rule 3.3 / 6.2(c); lowercase s. only so U.S. 483 is never touched)
	for (const m of text.matchAll(/(?<![A-Za-z]\.)\b([Ss]ecs?\.|s\.)\s+(\d)/g)) {
		const from = m.index ?? 0;
		if (inside(from, skip)) continue;
		const sym = m[1]!.toLowerCase().startsWith('secs') ? '§§' : '§';
		issues.push({
			rule: 'use-section-symbol',
			severity: 'warning',
			from,
			to: from + m[0].length,
			message: `Use "${sym}" rather than "${m[1]}" in citations.`,
			ref: 'R 3.3 / R 6.2(c)',
			fix: { from, to: from + m[0].length, insert: `${sym} ${m[2]}`, label: `Use "${sym} ${m[2]}"` },
		});
	}
	for (const m of text.matchAll(/\b(paras?\.)\s+(\d)/gi)) {
		const from = m.index ?? 0;
		if (inside(from, skip)) continue;
		const sym = m[1]!.toLowerCase().startsWith('paras') ? '¶¶' : '¶';
		issues.push({
			rule: 'use-para-symbol',
			severity: 'warning',
			from,
			to: from + m[0].length,
			message: `Use "${sym}" rather than "${m[1]}" in citations.`,
			ref: 'R 3.3',
			fix: { from, to: from + m[0].length, insert: `${sym} ${m[2]}`, label: `Use "${sym} ${m[2]}"` },
		});
	}

	// 8. "at §" or "at ¶" → drop "at" (Rule 3.3)
	for (const m of text.matchAll(/\bat\s+(§§?|¶¶?)/g)) {
		const from = m.index ?? 0;
		if (inside(from, skip)) continue;
		issues.push({
			rule: 'no-at-before-symbol',
			severity: 'warning',
			from,
			to: from + m[0].length,
			message: `Omit "at" before "${m[1]}".`,
			ref: 'R 3.3',
			fix: { from, to: from + m[0].length, insert: m[1]!, label: `Remove "at"` },
		});
	}

	// 9. "p." / "pp." for page pinpoints → "at" (Rule 3.2(a))
	for (const m of text.matchAll(/\b(pp?\.)\s+(\d+)/g)) {
		const from = m.index ?? 0;
		if (inside(from, skip)) continue;
		issues.push({
			rule: 'no-p-pp',
			severity: 'error',
			from,
			to: from + m[0].length,
			message: 'Do not use "p." or "pp." for page citations; use "at" or the page number directly.',
			ref: 'R 3.2(a)',
			fix: { from, to: from + m[0].length, insert: `at ${m[2]}`, label: `Replace with "at ${m[2]}"` },
		});
	}

	// 10. Page ranges: hyphen → en-dash and Bluebook Rule 3.2(a) two-digit shortening
	for (const m of text.matchAll(/(?<![\dA-Za-z-])(\d{2,4})([-–])(\d{2,4})(?![\dA-Za-z-])/g)) {
		const from = m.index ?? 0;
		if (inside(from, skip)) continue;
		// Skip docket numbers ("No. 21-1234"), statutory/CFR sections ("240.10b-5", "115-466"), and years ("1995-2000").
		const before = text.slice(Math.max(0, from - 10), from);
		if (/(?:No\.|§|U\.S\.C\.|C\.F\.R\.|Pub\.\s+L\.)\s*$/.test(before)) continue;
		const a = m[1]!;
		const sep = m[2]!;
		const b = m[3]!;
		const shortened = shortenBluebookSpan(a, b);
		if (sep === '-' || shortened !== m[0]) {
			const msg = sep === '-'
				? `Use an en-dash and retain the last two digits: "${shortened}".`
				: `Drop repetitious digits in page span (keeping the last two): "${shortened}".`;
			issues.push({
				rule: 'page-span',
				severity: 'warning',
				from,
				to: from + m[0].length,
				message: msg,
				ref: 'R 3.2(a)',
				fix: { from, to: from + m[0].length, insert: shortened, label: `Change to ${shortened}` },
			});
		}
	}

	// 11. Table T12 month abbreviations (inside date parentheticals or after commas)
	for (const [fullMonth, abbr] of Object.entries(T12_MONTHS)) {
		if (fullMonth === abbr) continue;
		const re = new RegExp(`\\b${fullMonth}\\b(?=\\s+\\d{1,2},\\s+\\d{4})`, 'g');
		for (const m of text.matchAll(re)) {
			const from = m.index ?? 0;
			if (inside(from, skip)) continue;
			issues.push({
				rule: 't12-month',
				severity: 'warning',
				from,
				to: from + m[0].length,
				message: `Abbreviate "${fullMonth}" to "${abbr}" in citations (Table T12).`,
				ref: 'T12',
				fix: { from, to: from + m[0].length, insert: abbr, label: `Abbreviate to ${abbr}` },
			});
		}
	}
	for (const [wrong, right] of Object.entries(T12_WRONG_ABBRS)) {
		const re = new RegExp(`\\b${wrong.replace('.', '\\.')}(?=\\s+\\d{1,2},\\s+\\d{4})`, 'g');
		for (const m of text.matchAll(re)) {
			const from = m.index ?? 0;
			if (inside(from, skip)) continue;
			issues.push({
				rule: 't12-month-form',
				severity: 'warning',
				from,
				to: from + m[0].length,
				message: `Table T12 uses "${right}" rather than "${wrong}".`,
				ref: 'T12',
				fix: { from, to: from + m[0].length, insert: right, label: `Change to ${right}` },
			});
		}
	}

	// 12. Unitalicised "supra", "infra", "hereinafter" (Rules 4.2, 3.5)
	for (const m of text.matchAll(/(?<!\*)\b(supra|infra|hereinafter)\b(?!\*)/g)) {
		const from = m.index ?? 0;
		if (inside(from, skip)) continue;
		const word = m[1]!;
		// Skip if already wrapped in <u>...</u>
		if (text.slice(Math.max(0, from - 3), from) === '<u>') continue;
		issues.push({
			rule: 'latin-italics',
			severity: 'warning',
			from,
			to: from + word.length,
			message: `Italicise "${word}".`,
			ref: word === 'infra' ? 'R 3.5' : 'R 4.2',
			fix: { from, to: from + word.length, insert: `*${word}*`, label: `Italicise ${word}` },
		});
	}

	// 13. Unitalicised introductory signals at start of citation or after semicolon (Rule 1.2 / B1.2)
	for (const m of text.matchAll(/(^|;\s+)(See,\s+e\.g\.,|See\s+generally|See\s+also|But\s+see|But\s+cf\.|See|Cf\.|Accord|Contra|E\.g\.,)(?=\s)/g)) {
		const from = (m.index ?? 0) + m[1]!.length;
		if (inside(from, skip)) continue;
		const sig = m[2]!;
		const want = opts.mode === 'bluepages' && opts.emphasis === 'underline' ? `<u>${sig}</u>` : `*${sig}*`;
		issues.push({
			rule: 'signal-italics',
			severity: 'warning',
			from,
			to: from + sig.length,
			message: `Italicise introductory signal "${sig}" (Rule 1.2 / B1.2).`,
			ref: opts.mode === 'bluepages' ? 'B1.2' : 'R 1.2',
			fix: { from, to: from + sig.length, insert: want, label: `Format as ${want}` },
		});
	}

	// 14. "See e.g." missing commas → "See, e.g.," (Rule 1.2(a))
	for (const m of text.matchAll(/(\*?)(See\s+e\.g\.?,?)(\*?)/g)) {
		const from = m.index ?? 0;
		if (inside(from, skip)) continue;
		const want = `${m[1] || '*'}See, e.g.,${m[3] || '*'}`;
		issues.push({
			rule: 'signal-see-eg',
			severity: 'error',
			from,
			to: from + m[0].length,
			message: '"See, e.g.," requires commas before and after "e.g.".',
			ref: 'R 1.2(a)',
			fix: { from, to: from + m[0].length, insert: want, label: `Fix to ${want}` },
		});
	}

	// 15. Double spaces
	for (const m of text.matchAll(/  +/g)) {
		const from = m.index ?? 0;
		if (inside(from, skip)) continue;
		issues.push({
			rule: 'double-space',
			severity: 'info',
			from,
			to: from + m[0].length,
			message: 'Remove extra space.',
			fix: { from, to: from + m[0].length, insert: ' ', label: 'Use single space' },
		});
	}

	return issues;
}
