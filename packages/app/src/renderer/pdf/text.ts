/** Text helpers for the PDF view, kept apart so they can be tested without a page. */

/** The page in a link subpath ("#page=12"), or null. */
export function pageFromSubpath(subpath: string): number | null {
	const m = /^#page=(\d+)/.exec(subpath.trim());
	return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

/** Selected text cleaned up: hyphenation at line ends removed, single line breaks joined, paragraph breaks kept. */
export function cleanSelection(text: string): string {
	return text
		.replace(/(\w)-\s*\r?\n\s*(?=[a-z])/g, '$1')
		.split(/\r?\n[ \t]*\r?\n+/)
		.map((p) => p.replace(/\s+/g, ' ').trim())
		.filter(Boolean)
		.join('\n\n');
}

/** Leading or inline judgment paragraph marker like "[42]" in selected text, or null. */
export function paragraphFromSelection(text: string): string | null {
	const m = /(?:^|\s)\[(\d{1,5})\](?=\s|$)/.exec(text);
	return m ? m[1]! : null;
}
