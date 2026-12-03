/**
 * Word (.docx) exporter for Bluebook Citations (Whitepages & Bluepages).
 * Emits authentic OOXML Word documents via `docx` with real Word footnotes, US Letter or A4
 * 1-inch margins, Bluebook outline headings, 0.5-inch block quotes, Whitepages Large & Small Caps,
 * optional Bluepages underlining, centred footer page numbers, and optional Table of Authorities.
 */
import {
	AlignmentType, BorderStyle, Document, ExternalHyperlink, Footer, FootnoteReferenceRun,
	HeadingLevel, LevelFormat, Packer, PageNumber, Paragraph, Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx';
import { buildTableOfAuthorities, formatNoteRefs } from '../bluebook/authorities';
import { numberHeadings } from '../layout/headings';
import { keepFootnoteTogether, pageGeometry, twips } from '../layout/metrics';
import type { EffectiveExportStyle } from '../scope';
import { type BlockNode, type InlineNode, inlineToPlain, parseInline, parseMarkdown } from './markdown';

interface RunStyle {
	font: string;
	sizeHalfPt: number;
	italics?: boolean;
	bold?: boolean;
	underline?: boolean;
	smallCaps?: boolean;
	strike?: boolean;
	highlight?: boolean;
	/** In Bluepages underline mode, render emphasis as underline instead of italics. */
	underlineEmphasis?: boolean;
}

function inlineToRuns(nodes: InlineNode[], st: RunStyle): (TextRun | FootnoteReferenceRun | ExternalHyperlink)[] {
	const out: (TextRun | FootnoteReferenceRun | ExternalHyperlink)[] = [];
	for (const n of nodes) {
		switch (n.type) {
			case 'text':
				out.push(new TextRun({
					text: n.text,
					font: st.font,
					size: st.sizeHalfPt,
					italics: st.italics,
					bold: st.bold,
					underline: st.underline ? {} : undefined,
					smallCaps: st.smallCaps,
					strike: st.strike,
					highlight: st.highlight ? 'yellow' : undefined,
				}));
				break;
			case 'em':
				if (st.underlineEmphasis) {
					out.push(...inlineToRuns(n.children, { ...st, underline: !st.underline }));
				} else {
					out.push(...inlineToRuns(n.children, { ...st, italics: !st.italics }));
				}
				break;
			case 'strong':
				out.push(...inlineToRuns(n.children, { ...st, bold: true }));
				break;
			case 'underline':
				out.push(...inlineToRuns(n.children, { ...st, underline: true }));
				break;
			case 'smallcaps':
				out.push(...inlineToRuns(n.children, { ...st, smallCaps: true }));
				break;
			case 'strike':
				out.push(...inlineToRuns(n.children, { ...st, strike: true }));
				break;
			case 'highlight':
				out.push(...inlineToRuns(n.children, { ...st, highlight: true }));
				break;
			case 'code':
				out.push(new TextRun({ text: n.text, font: 'Courier New', size: Math.max(16, st.sizeHalfPt - 2) }));
				break;
			case 'break':
				out.push(new TextRun({ break: 1 }));
				break;
			case 'footnoteRef':
				out.push(new FootnoteReferenceRun(n.id));
				break;
			case 'link': {
				const children = inlineToRuns(n.text, st).filter((r): r is TextRun => r instanceof TextRun);
				out.push(new ExternalHyperlink({ link: n.url, children }));
				break;
			}
		}
	}
	return out;
}

const HEADING_LEVELS = [
	HeadingLevel.TITLE,
	HeadingLevel.HEADING_1,
	HeadingLevel.HEADING_2,
	HeadingLevel.HEADING_3,
	HeadingLevel.HEADING_4,
	HeadingLevel.HEADING_5,
];

/** Export Markdown text as a Word (.docx) binary Uint8Array with real Bluebook footnotes. */
export async function exportDocx(markdown: string, style: EffectiveExportStyle): Promise<Uint8Array> {
	const parsed = parseMarkdown(markdown, style.whitepagesSmallCaps);
	const geom = pageGeometry(style.paperSize);
	const bodySize = style.bodyFontSize * 2;
	const fnSize = style.footnoteFontSize * 2;
	const lineTwips = Math.round(240 * style.lineSpacing);
	const singleTwips = Math.round(240 * 1.15);
	const underlineEmphasis = style.mode === 'bluepages' && style.emphasis === 'underline';

	const baseRun: RunStyle = { font: style.font, sizeHalfPt: bodySize, underlineEmphasis };
	const fnRun: RunStyle = { font: style.font, sizeHalfPt: fnSize, underlineEmphasis };

	// Precompute Bluebook heading numbers for all headings in document order.
	const rawHeadings = parsed.blocks
		.filter((b): b is Extract<BlockNode, { type: 'heading' }> => b.type === 'heading')
		.map((h) => ({ level: h.level, text: h.plain }));
	const numbered = numberHeadings(rawHeadings);
	let headingIdx = 0;

	const children: (Paragraph | Table)[] = [];
	let prevWasHeading = false;

	const pushBlocks = (blocks: BlockNode[], inQuote = false) => {
		for (const b of blocks) {
			if (b.type === 'heading') {
				const nh = numbered[headingIdx++]!;
				const isTitle = nh.level === 0;
				const isL1 = nh.level === 1;
				const isL2 = nh.level === 2;
				const useNumber = style.headingStyle === 'bluebook' && nh.number;
				const runs: (TextRun | FootnoteReferenceRun | ExternalHyperlink)[] = [];
				if (useNumber) {
					runs.push(new TextRun({
						text: `${nh.number} `,
						font: style.font,
						size: isTitle ? bodySize + 4 : bodySize,
						bold: style.mode === 'bluepages' && (isL1 || isL2),
						smallCaps: style.whitepagesSmallCaps && isL1,
					}));
				}
				runs.push(...inlineToRuns(b.children, {
					font: style.font,
					sizeHalfPt: isTitle ? bodySize + 4 : bodySize,
					bold: isTitle || (style.mode === 'bluepages' && (isL1 || isL2)),
					italics: !isTitle && ((style.mode === 'whitepages' && isL2) || nh.level === 3 || nh.level === 4),
					smallCaps: style.whitepagesSmallCaps && (isTitle || isL1),
					underlineEmphasis,
				}));
				children.push(new Paragraph({
					heading: HEADING_LEVELS[Math.min(5, nh.level)] ?? HeadingLevel.HEADING_5,
					alignment: isTitle || isL1 ? AlignmentType.CENTER : AlignmentType.LEFT,
					keepNext: true,
					keepLines: true,
					pageBreakBefore: nh.backMatter,
					spacing: {
						before: isTitle ? 0 : twips(isL1 ? 16 : isL2 ? 14 : 10),
						after: twips(isTitle ? 16 : isL1 ? 8 : 4),
						line: singleTwips,
					},
					indent: nh.level === 4 ? { left: twips(18) } : nh.level >= 5 ? { left: twips(36) } : undefined,
					children: runs,
				}));
				prevWasHeading = true;
				continue;
			}

			if (b.type === 'paragraph') {
				children.push(new Paragraph({
					widowControl: !prevWasHeading,
					indent: inQuote ? { left: twips(36), right: twips(36) } : undefined,
					spacing: {
						before: inQuote ? twips(4) : 0,
						after: twips(inQuote ? 8 : 6),
						line: inQuote ? singleTwips : lineTwips,
					},
					children: inlineToRuns(b.children, baseRun),
				}));
				prevWasHeading = false;
				continue;
			}

			if (b.type === 'blockquote') {
				pushBlocks(b.blocks, true);
				continue;
			}

			if (b.type === 'code') {
				for (const line of b.text.split('\n')) {
					children.push(new Paragraph({
						spacing: { before: 0, after: 0, line: singleTwips },
						indent: { left: twips(24) },
						children: [new TextRun({ text: line || ' ', font: 'Courier New', size: Math.max(16, bodySize - 4) })],
					}));
				}
				prevWasHeading = false;
				continue;
			}

			if (b.type === 'hr') {
				children.push(new Paragraph({
					border: { bottom: { color: '999999', space: 1, style: BorderStyle.SINGLE, size: 6 } },
					spacing: { before: twips(8), after: twips(8) },
				}));
				prevWasHeading = false;
				continue;
			}

			if (b.type === 'list') {
				for (const item of b.items) {
					const first = item.blocks[0];
					const runs = first && first.type === 'paragraph' ? inlineToRuns(first.children, baseRun) : [];
					children.push(new Paragraph({
						numbering: b.ordered ? { reference: 'bb-ordered', level: 0 } : undefined,
						bullet: b.ordered ? undefined : { level: 0 },
						spacing: { before: 0, after: twips(4), line: lineTwips },
						children: runs,
					}));
				}
				prevWasHeading = false;
				continue;
			}

			if (b.type === 'table') {
				const alignOf = (a: 'left' | 'center' | 'right' | null) =>
					a === 'center' ? AlignmentType.CENTER : a === 'right' ? AlignmentType.RIGHT : AlignmentType.LEFT;
				const makeRow = (cells: InlineNode[][], isHeader: boolean) => new TableRow({
					tableHeader: isHeader,
					children: cells.map((c, idx) => new TableCell({
						children: [new Paragraph({
							alignment: alignOf(b.aligns[idx] ?? null),
							spacing: { before: twips(2), after: twips(2), line: singleTwips },
							children: inlineToRuns(c, { ...baseRun, bold: isHeader }),
						})],
					})),
				});
				children.push(new Table({
					width: { size: 100, type: WidthType.PERCENTAGE },
					rows: [makeRow(b.header, true), ...b.rows.map((r) => makeRow(r, false))],
				}));
				prevWasHeading = false;
			}
		}
	};

	pushBlocks(parsed.blocks);

	// Optional Table of Authorities on a new page (unless the note already contains a Table of Authorities heading).
	const hasToaHeading = rawHeadings.some((h) => /^table of authorities\b/i.test(h.text.trim()));
	if (style.includeTableOfAuthorities && !hasToaHeading) {
		const toa = buildTableOfAuthorities(markdown, { mode: style.mode, emphasis: style.emphasis, checkInline: false });
		if (toa.sections.length > 0) {
			children.push(new Paragraph({
				heading: HeadingLevel.HEADING_1,
				alignment: AlignmentType.CENTER,
				pageBreakBefore: true,
				keepNext: true,
				spacing: { before: 0, after: twips(12), line: singleTwips },
				children: [new TextRun({ text: 'Table of Authorities', font: style.font, size: bodySize, bold: true, smallCaps: style.whitepagesSmallCaps })],
			}));
			for (const sec of toa.sections) {
				children.push(new Paragraph({
					heading: HeadingLevel.HEADING_2,
					keepNext: true,
					spacing: { before: twips(12), after: twips(4), line: singleTwips },
					children: [new TextRun({ text: sec.category, font: style.font, size: bodySize, bold: true, italics: style.mode === 'whitepages' })],
				}));
				for (const entry of sec.entries) {
					const refs = formatNoteRefs(entry.notes);
					const nodes = parseInline(refs ? `${entry.citation} (${refs})` : entry.citation);
					children.push(new Paragraph({
						indent: { left: twips(36), hanging: twips(36) },
						spacing: { before: 0, after: twips(4), line: singleTwips },
						children: inlineToRuns(nodes, baseRun),
					}));
				}
			}
		}
	}

	// Build real OOXML footnotes map.
	const footnotes: Record<number, { children: Paragraph[] }> = {};
	for (const fn of parsed.footnotes) {
		const plain = fn.paragraphs.map(inlineToPlain).join(' ');
		const keepTogether = style.keepFootnotesTogether && keepFootnoteTogether(plain);
		footnotes[fn.id] = {
			children: fn.paragraphs.map((p, idx) => new Paragraph({
				style: 'FootnoteText',
				keepLines: keepTogether,
				keepNext: keepTogether && idx < fn.paragraphs.length - 1,
				indent: { firstLine: twips(18) },
				spacing: { before: 0, after: twips(3), line: singleTwips },
				children: [
					new TextRun({ text: ' ', font: style.font, size: fnSize }),
					...inlineToRuns(p, fnRun),
				],
			})),
		};
	}

	const doc = new Document({
		footnotes,
		numbering: {
			config: [{
				reference: 'bb-ordered',
				levels: [{
					level: 0,
					format: LevelFormat.DECIMAL,
					text: '%1.',
					alignment: AlignmentType.LEFT,
					style: { paragraph: { indent: { left: twips(36), hanging: twips(18) } } },
				}],
			}],
		},
		styles: {
			default: {
				document: {
					run: { font: style.font, size: bodySize },
					paragraph: { spacing: { line: lineTwips, after: twips(6) } },
				},
			},
			paragraphStyles: [
				{
					id: 'FootnoteText',
					name: 'Footnote Text',
					basedOn: 'Normal',
					run: { font: style.font, size: fnSize },
					paragraph: { spacing: { line: singleTwips, after: twips(3) } },
				},
			],
		},
		sections: [{
			properties: {
				page: {
					size: { width: twips(geom.width), height: twips(geom.height) },
					margin: {
						top: twips(geom.marginTop),
						bottom: twips(geom.marginBottom),
						left: twips(geom.marginLeft),
						right: twips(geom.marginRight),
					},
				},
			},
			footers: style.includePageNumbers ? {
				default: new Footer({
					children: [new Paragraph({
						alignment: AlignmentType.CENTER,
						children: [new TextRun({ children: [PageNumber.CURRENT], font: style.font, size: fnSize })],
					})],
				}),
			} : undefined,
			children,
		}],
	});

	const buf = await Packer.toArrayBuffer(doc);
	return new Uint8Array(buf);
}
