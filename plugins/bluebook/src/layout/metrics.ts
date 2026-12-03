/**
 * Shared US Letter / A4 page geometry and typography metrics for both Page Preview and Word export.
 * US Letter (8.5 × 11 in = 612 × 792 pt, 1 in = 72 pt margins) is standard for US courts & law reviews.
 */
import type { EffectiveExportStyle } from '../scope';

export interface PageGeometry {
	/** Width in typographic points (72 pt = 1 in). */
	width: number;
	height: number;
	marginTop: number;
	marginBottom: number;
	marginLeft: number;
	marginRight: number;
	contentWidth: number;
	contentHeight: number;
}

export function pageGeometry(paper: 'letter' | 'a4'): PageGeometry {
	const width = paper === 'a4' ? 595.28 : 612;
	const height = paper === 'a4' ? 841.89 : 792;
	const margin = 72; // 1 inch on all sides (standard US brief & law review)
	return {
		width,
		height,
		marginTop: margin,
		marginBottom: margin,
		marginLeft: margin,
		marginRight: margin,
		contentWidth: width - margin * 2,
		contentHeight: height - margin * 2,
	};
}

/** Convert typographic points to OOXML twips (1 pt = 20 twips). */
export function twips(pt: number): number {
	return Math.round(pt * 20);
}

/** Font hhea line-height factors for Word-accurate line height calculation. */
const LINE_FACTORS: Record<string, number> = {
	'Times New Roman': 2355 / 2048,
	'Century Schoolbook': 2400 / 2048,
	Garamond: 2300 / 2048,
	Georgia: 2327 / 2048,
	Calibri: 2500 / 2048,
};

export function lineHeightPt(font: string, fontSizePt: number, spacing: number): number {
	const factor = LINE_FACTORS[font] ?? 1.15;
	return fontSizePt * factor * spacing;
}

export function cssFontStack(font: string): string {
	switch (font) {
		case 'Century Schoolbook':
			return '"Century Schoolbook", "New Century Schoolbook", Georgia, serif';
		case 'Garamond':
			return 'Garamond, "EB Garamond", "Apple Garamond", Georgia, serif';
		case 'Georgia':
			return 'Georgia, "Times New Roman", serif';
		case 'Calibri':
			return 'Calibri, "Inter", system-ui, sans-serif';
		default:
			return '"Times New Roman", Times, "Liberation Serif", Georgia, serif';
	}
}

export interface ParaStyle {
	fontSize: number;
	lineHeight: number;
	spaceBefore: number;
	spaceAfter: number;
	indentLeft: number;
	indentRight: number;
	firstLineIndent: number;
	align: 'left' | 'center' | 'justify';
	bold?: boolean;
	italic?: boolean;
	smallCaps?: boolean;
}

export interface DocumentStyles {
	body: ParaStyle;
	quote: ParaStyle;
	footnote: ParaStyle;
	title: ParaStyle;
	headings: Record<number, ParaStyle>;
	footnoteSeparatorHeight: number;
}

/** Compute shared paragraph styles for a given EffectiveExportStyle. */
export function documentStyles(s: EffectiveExportStyle): DocumentStyles {
	const bodyLH = lineHeightPt(s.font, s.bodyFontSize, s.lineSpacing);
	const singleLH = lineHeightPt(s.font, s.bodyFontSize, 1.15);
	const fnLH = lineHeightPt(s.font, s.footnoteFontSize, 1.15);

	return {
		body: {
			fontSize: s.bodyFontSize,
			lineHeight: bodyLH,
			spaceBefore: 0,
			spaceAfter: 6,
			indentLeft: 0,
			indentRight: 0,
			firstLineIndent: 0,
			align: 'left',
		},
		// Bluebook Rule 5.1(a): block quotes ≥ 50 words indented 0.5 in (36 pt) left & right, single-spaced.
		quote: {
			fontSize: s.bodyFontSize,
			lineHeight: singleLH,
			spaceBefore: 6,
			spaceAfter: 10,
			indentLeft: 36,
			indentRight: 36,
			firstLineIndent: 0,
			align: 'left',
		},
		footnote: {
			fontSize: s.footnoteFontSize,
			lineHeight: fnLH,
			spaceBefore: 0,
			spaceAfter: 3,
			indentLeft: 0,
			indentRight: 0,
			firstLineIndent: 18,
			align: 'left',
		},
		title: {
			fontSize: s.bodyFontSize + 2,
			lineHeight: lineHeightPt(s.font, s.bodyFontSize + 2, 1.25),
			spaceBefore: 0,
			spaceAfter: 16,
			indentLeft: 0,
			indentRight: 0,
			firstLineIndent: 0,
			align: 'center',
			bold: true,
			smallCaps: s.whitepagesSmallCaps,
		},
		headings: {
			// I. Centred Small Caps (Whitepages) or Centred Bold (Bluepages)
			1: {
				fontSize: s.bodyFontSize,
				lineHeight: singleLH,
				spaceBefore: 16,
				spaceAfter: 8,
				indentLeft: 0,
				indentRight: 0,
				firstLineIndent: 0,
				align: 'center',
				bold: s.mode === 'bluepages',
				smallCaps: s.whitepagesSmallCaps,
			},
			// A. Left-aligned Italics (Whitepages) or Bold (Bluepages)
			2: {
				fontSize: s.bodyFontSize,
				lineHeight: singleLH,
				spaceBefore: 14,
				spaceAfter: 6,
				indentLeft: 0,
				indentRight: 0,
				firstLineIndent: 0,
				align: 'left',
				italic: s.mode === 'whitepages',
				bold: s.mode === 'bluepages',
			},
			// 1. Left-aligned Bold/Italic
			3: {
				fontSize: s.bodyFontSize,
				lineHeight: singleLH,
				spaceBefore: 12,
				spaceAfter: 4,
				indentLeft: 0,
				indentRight: 0,
				firstLineIndent: 0,
				align: 'left',
				italic: true,
			},
			4: {
				fontSize: s.bodyFontSize,
				lineHeight: singleLH,
				spaceBefore: 10,
				spaceAfter: 4,
				indentLeft: 18,
				indentRight: 0,
				firstLineIndent: 0,
				align: 'left',
				italic: true,
			},
			5: {
				fontSize: s.bodyFontSize,
				lineHeight: singleLH,
				spaceBefore: 8,
				spaceAfter: 4,
				indentLeft: 36,
				indentRight: 0,
				firstLineIndent: 0,
				align: 'left',
			},
		},
		footnoteSeparatorHeight: 16,
	};
}

/** Estimate whether a footnote is short enough (≤ 2 lines) to keep together on one page. */
export function keepFootnoteTogether(plainText: string, charsPerLine = 85): boolean {
	return plainText.length <= charsPerLine * 2;
}
