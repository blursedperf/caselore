/**
 * Pure Word-fidelity pagination engine for Bluebook Page Preview.
 * Implements widow/orphan control, keepNext (headings stay with next paragraph),
 * pageBreakBefore (e.g. Table of Authorities), footnote separator rule, and footnote
 * splitting & carry-over to the next page.
 */

export interface PBlock {
	index: number;
	lines: number;
	lineHeight: number;
	spaceBefore: number;
	spaceAfter: number;
	keepNext?: boolean;
	keepLines?: boolean;
	widowControl?: boolean;
	pageBreakBefore?: boolean;
	/** Footnote IDs referenced on each 0-based line index of this block. */
	refsByLine?: Map<number, number[]>;
}

export interface PNote {
	id: number;
	lines: number;
	lineHeight: number;
	spaceAfter: number;
	keepTogether?: boolean;
}

export interface BlockSlice {
	blockIndex: number;
	startLine: number;
	endLine: number;
	spaceBefore: number;
	spaceAfter: number;
}

export interface NoteSlice {
	noteId: number;
	startLine: number;
	endLine: number;
	continued?: boolean;
}

export interface PagePlan {
	pageNumber: number;
	blocks: BlockSlice[];
	notes: NoteSlice[];
}

export function paginate(
	blocks: PBlock[],
	notes: Map<number, PNote>,
	pageHeight: number,
	separatorHeight: number,
): PagePlan[] {
	const pages: PagePlan[] = [];
	let curBlocks: BlockSlice[] = [];
	let curNotes: NoteSlice[] = [];
	let bodyUsed = 0;
	let noteUsed = 0;
	let lastSpaceAfter = 0;
	let carryNotes: { note: PNote; fromLine: number }[] = [];

	const noteHeight = () => (curNotes.length > 0 ? separatorHeight + noteUsed : 0);
	const remaining = () => Math.max(0, pageHeight - bodyUsed - noteHeight());

	const flushPage = () => {
		if (curBlocks.length === 0 && curNotes.length === 0) return;
		pages.push({ pageNumber: pages.length + 1, blocks: curBlocks, notes: curNotes });
		curBlocks = [];
		curNotes = [];
		bodyUsed = 0;
		noteUsed = 0;
		lastSpaceAfter = 0;
		placeCarryNotes();
	};

	const placeNoteSlice = (note: PNote, fromLine: number) => {
		const totalLines = note.lines - fromLine;
		const sep = curNotes.length === 0 ? separatorHeight : 0;
		const avail = Math.max(0, pageHeight - bodyUsed - noteUsed - sep);
		const fullH = totalLines * note.lineHeight + note.spaceAfter;
		if (fullH <= avail + 0.5) {
			curNotes.push({ noteId: note.id, startLine: fromLine, endLine: note.lines, continued: fromLine > 0 });
			noteUsed += fullH;
			return;
		}
		if (note.keepTogether && fromLine === 0 && note.lines * note.lineHeight <= pageHeight - separatorHeight) {
			carryNotes.push({ note, fromLine: 0 });
			return;
		}
		const fit = Math.floor(avail / note.lineHeight);
		if (fit >= 1) {
			curNotes.push({ noteId: note.id, startLine: fromLine, endLine: fromLine + fit, continued: fromLine > 0 });
			noteUsed += fit * note.lineHeight;
			carryNotes.push({ note, fromLine: fromLine + fit });
		} else {
			carryNotes.push({ note, fromLine });
		}
	};

	const placeCarryNotes = () => {
		const queue = carryNotes;
		carryNotes = [];
		for (const item of queue) placeNoteSlice(item.note, item.fromLine);
	};

	for (let bi = 0; bi < blocks.length; bi++) {
		const b = blocks[bi]!;
		if (b.pageBreakBefore && (curBlocks.length > 0 || curNotes.length > 0)) flushPage();

		const collapsedBefore = curBlocks.length === 0 ? 0 : Math.max(0, b.spaceBefore - lastSpaceAfter);
		const minFollowH = b.keepNext && bi + 1 < blocks.length
			? Math.min(2, blocks[bi + 1]!.lines) * blocks[bi + 1]!.lineHeight + blocks[bi + 1]!.spaceBefore
			: 0;

		// Check if keepNext or keepLines requires moving the whole block to the next page.
		const totalH = collapsedBefore + b.lines * b.lineHeight + b.spaceAfter;
		if ((b.keepLines || b.keepNext) && totalH + minFollowH > remaining() && curBlocks.length > 0) {
			flushPage();
		}

		let startLine = 0;
		while (startLine < b.lines) {
			const sb = startLine === 0 && curBlocks.length > 0 ? Math.max(0, b.spaceBefore - lastSpaceAfter) : 0;
			const avail = remaining() - sb;
			let fit = Math.floor(avail / b.lineHeight);
			const left = b.lines - startLine;

			// Widow/orphan control: avoid leaving 1 line alone at bottom or top of a multi-line paragraph.
			if (b.widowControl && b.lines >= 4) {
				if (fit === 1) fit = 0;
				else if (fit < left && left - fit === 1) fit = Math.max(0, fit - 1);
			}

			if (fit <= 0) {
				if (curBlocks.length === 0) {
					// Block taller than a single page: force at least 1 line so pagination always makes progress.
					fit = Math.min(left, Math.max(1, Math.floor((pageHeight - noteHeight()) / b.lineHeight)));
				} else {
					flushPage();
					continue;
				}
			}

			const endLine = Math.min(b.lines, startLine + fit);
			const sa = endLine === b.lines ? b.spaceAfter : 0;
			curBlocks.push({ blockIndex: b.index, startLine, endLine, spaceBefore: sb, spaceAfter: sa });
			bodyUsed += sb + (endLine - startLine) * b.lineHeight + sa;
			lastSpaceAfter = sa;

			// Attach footnotes referenced on lines [startLine, endLine).
			if (b.refsByLine) {
				for (let ln = startLine; ln < endLine; ln++) {
					const refIds = b.refsByLine.get(ln);
					if (!refIds) continue;
					for (const id of refIds) {
						const n = notes.get(id);
						if (n) placeNoteSlice(n, 0);
					}
				}
			}

			startLine = endLine;
			if (startLine < b.lines) flushPage();
		}
	}

	flushPage();
	while (carryNotes.length > 0) {
		placeCarryNotes();
		flushPage();
	}
	return pages;
}
