/**
 * Bluebook outline heading numbering (`I.` / `A.` / `1.` / `a.` / `(1)`) for both
 * Whitepages (law review) and Bluepages (court briefs & memoranda), plus back-matter detection.
 */

const ROMAN: [number, string][] = [
	[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
	[100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
	[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
];

export function toRoman(n: number): string {
	let rem = Math.max(1, Math.floor(n));
	let out = '';
	for (const [val, sym] of ROMAN) {
		while (rem >= val) { out += sym; rem -= val; }
	}
	return out;
}

export function toAlpha(n: number, upper: boolean): string {
	let rem = Math.max(1, Math.floor(n));
	let out = '';
	while (rem > 0) {
		rem--;
		out = String.fromCharCode((upper ? 65 : 97) + (rem % 26)) + out;
		rem = Math.floor(rem / 26);
	}
	return out;
}

const BACK_MATTER = /^(?:table of authorities|bibliography|appendix|appendices|references|works cited)\b/i;

export function isBackMatterHeading(text: string): boolean {
	return BACK_MATTER.test(text.trim());
}

/** Strip an already-typed Bluebook outline prefix (`I. `, `A. `, `1. `, `a. `, `(1) `) from a heading. */
export function stripHeadingNumber(text: string): string {
	return text.replace(/^(?:[IVX]+\.\s+|[A-Z]\.\s+|\d+\.\s+|[a-z]\.\s+|\(\d+\)\s+)/, '');
}

export interface NumberedHeading {
	/** 1-based effective Bluebook level (0 = document title). */
	level: number;
	number: string;
	title: string;
	backMatter: boolean;
}

/**
 * Assign Bluebook outline numbers to an ordered sequence of Markdown headings `{ level, text }`.
 * If the document has a single `#` heading at the start, it is treated as the unnumbered document title
 * and `##` becomes Level 1 (`I.`), `###` Level 2 (`A.`), `####` Level 3 (`1.`), `#####` Level 4 (`a.`), `######` Level 5 (`(1)`).
 */
export function numberHeadings(headings: { level: number; text: string }[]): NumberedHeading[] {
	const h1Count = headings.filter((h) => h.level === 1 && !isBackMatterHeading(h.text)).length;
	const hasTitle = h1Count === 1 && headings[0]?.level === 1;
	const counters = [0, 0, 0, 0, 0];
	const out: NumberedHeading[] = [];

	for (let i = 0; i < headings.length; i++) {
		const h = headings[i]!;
		const clean = stripHeadingNumber(h.text.trim());
		if (hasTitle && i === 0) {
			out.push({ level: 0, number: '', title: clean, backMatter: false });
			continue;
		}
		if (isBackMatterHeading(clean)) {
			out.push({ level: 1, number: '', title: clean, backMatter: true });
			continue;
		}
		const eff = Math.max(1, Math.min(5, hasTitle ? h.level - 1 : h.level));
		counters[eff - 1] = (counters[eff - 1] ?? 0) + 1;
		for (let k = eff; k < counters.length; k++) counters[k] = 0;
		const n = counters[eff - 1]!;
		const number = eff === 1 ? `${toRoman(n)}.`
			: eff === 2 ? `${toAlpha(n, true)}.`
			: eff === 3 ? `${n}.`
			: eff === 4 ? `${toAlpha(n, false)}.`
			: `(${n})`;
		out.push({ level: eff, number, title: clean, backMatter: false });
	}
	return out;
}
