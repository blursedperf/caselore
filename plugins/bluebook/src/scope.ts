/**
 * Per-note Bluebook scope and YAML frontmatter overrides:
 *   bluebook: true | false
 *   bluebook-mode: whitepages | bluepages
 *   bluebook-emphasis: italic | underline
 *   bluebook-paper: letter | a4
 *   bluebook-font: Times New Roman | Century Schoolbook | ...
 *   bluebook-spacing: 2 | 1.5 | 1.15
 *   bluebook-headings: bluebook | plain
 *   bluebook-toa: true | false
 */
import type { BluebookMode, BluebookOptions, EmphasisStyle } from './bluebook/types';
import type { BluebookSettings, HeadingStyle, PaperSize } from './settings';

/** Parse simple top-level YAML frontmatter key: value pairs without external dependencies. */
export function parseFrontmatterProps(doc: string): Record<string, string> {
	const m = /^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)(?:\r?\n|$)/.exec(doc);
	if (!m) return {};
	const out: Record<string, string> = {};
	for (const line of m[1]!.split(/\r?\n/)) {
		const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
		if (!kv) continue;
		const val = kv[2]!.trim().replace(/^["']|["']$/g, '');
		out[kv[1]!.toLowerCase()] = val;
	}
	return out;
}

/** Whether Bluebook checking is active for a note at `path` with contents `doc`. */
export function noteEnabled(path: string, doc: string, settings: BluebookSettings): boolean {
	const fm = parseFrontmatterProps(doc);
	const prop = fm['bluebook'];
	if (prop !== undefined) {
		const lower = prop.toLowerCase();
		if (lower === 'false' || lower === 'off' || lower === 'no') return false;
		if (lower === 'true' || lower === 'on' || lower === 'yes') return true;
	}
	if (settings.scope === 'all') return true;
	const folders = settings.folders
		.split(/[,\n]/)
		.map((f) => f.trim().replace(/^\/+|\/+$/g, ''))
		.filter(Boolean);
	return folders.some((f) => path === f || path.startsWith(`${f}/`));
}

/** Resolve effective Bluebook checking options for a note (frontmatter overrides global settings). */
export function optionsForNote(doc: string, settings: BluebookSettings): BluebookOptions {
	const fm = parseFrontmatterProps(doc);
	const modeRaw = fm['bluebook-mode']?.toLowerCase();
	const mode: BluebookMode = modeRaw === 'bluepages' || modeRaw === 'whitepages' ? modeRaw : settings.mode;
	const empRaw = fm['bluebook-emphasis']?.toLowerCase();
	const emphasis: EmphasisStyle = empRaw === 'underline' || empRaw === 'italic' ? empRaw : settings.bluepagesEmphasis;
	return { mode, emphasis, checkInline: settings.checkInline };
}

export interface EffectiveExportStyle {
	mode: BluebookMode;
	emphasis: EmphasisStyle;
	paperSize: PaperSize;
	font: string;
	bodyFontSize: number;
	footnoteFontSize: number;
	lineSpacing: number;
	headingStyle: HeadingStyle;
	includePageNumbers: boolean;
	includeTableOfAuthorities: boolean;
	keepFootnotesTogether: boolean;
	whitepagesSmallCaps: boolean;
}

/** Resolve effective export & page-preview style for a note. */
export function exportStyleForNote(doc: string, settings: BluebookSettings): EffectiveExportStyle {
	const fm = parseFrontmatterProps(doc);
	const opts = optionsForNote(doc, settings);
	const paperRaw = fm['bluebook-paper']?.toLowerCase();
	const paperSize: PaperSize = paperRaw === 'a4' || paperRaw === 'letter' ? paperRaw : settings.paperSize;
	const headRaw = fm['bluebook-headings']?.toLowerCase();
	const headingStyle: HeadingStyle = headRaw === 'plain' || headRaw === 'bluebook' ? headRaw : settings.headingStyle;
	const spacingNum = Number(fm['bluebook-spacing']);
	const lineSpacing = Number.isFinite(spacingNum) && spacingNum >= 1 && spacingNum <= 3 ? spacingNum : settings.lineSpacing;
	const toaRaw = fm['bluebook-toa']?.toLowerCase();
	const includeTableOfAuthorities = toaRaw === 'true' ? true : toaRaw === 'false' ? false : settings.includeTableOfAuthorities;

	return {
		mode: opts.mode,
		emphasis: opts.emphasis,
		paperSize,
		font: fm['bluebook-font'] || settings.exportFont,
		bodyFontSize: settings.bodyFontSize,
		footnoteFontSize: settings.footnoteFontSize,
		lineSpacing,
		headingStyle,
		includePageNumbers: settings.includePageNumbers,
		includeTableOfAuthorities,
		keepFootnotesTogether: settings.keepFootnotesTogether,
		whitepagesSmallCaps: settings.whitepagesSmallCaps && opts.mode === 'whitepages',
	};
}

/** Set or update a top-level frontmatter property (`bluebook: true/false` or `bluebook-mode`). */
export function setFrontmatterProp(doc: string, key: string, value: string): string {
	const m = /^---\r?\n([\s\S]*?)\r?\n(---|\.\.\.)(\r?\n|$)/.exec(doc);
	if (!m) return `---\n${key}: ${value}\n---\n\n${doc}`;
	const lines = m[1]!.split(/\r?\n/);
	const re = new RegExp(`^${key}\\s*:`, 'i');
	const idx = lines.findIndex((l) => re.test(l.trim()));
	if (idx >= 0) lines[idx] = `${key}: ${value}`;
	else lines.push(`${key}: ${value}`);
	return `---\n${lines.join('\n')}\n${m[2]}${m[3]}${doc.slice(m[0].length)}`;
}
