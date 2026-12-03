/** Bluebook Citations plugin settings and Settings tab. */
import { type App, PluginSettingTab, Setting, type SettingDefinitionItem } from '@obiterism/api';
import type { BluebookMode, EmphasisStyle } from './bluebook/types';

export type PaperSize = 'letter' | 'a4';
export type HeadingStyle = 'bluebook' | 'plain';

export interface BluebookSettings {
	/** Default citation rule set: Whitepages (law review) or Bluepages (practitioner briefs & memos). */
	mode: BluebookMode;
	/** Bluepages emphasis style for case names and signals (Rule B2). */
	bluepagesEmphasis: EmphasisStyle;
	/** In Bluepages mode, also check inline citation sentences in body paragraphs. */
	checkInline: boolean;
	/** Enable checking in all notes or only opted-in folders/notes. */
	scope: 'all' | 'folders';
	/** Comma- or newline-separated folder prefixes when scope === 'folders'. */
	folders: string;
	/** Underline citation issues in the editor. */
	showUnderlines: boolean;
	/** Show subtle inline ghost hint of next expected element while typing a footnote. */
	showHints: boolean;
	/** Show auto-popup next-element suggestions inside footnotes. */
	autoSuggest: boolean;
	/** Show faint Bluebook heading numbers (I. / A. / 1. / a.) beside Markdown headings. */
	showHeadingNumbers: boolean;
	/** Rule IDs ignored by the user. */
	ignoredRules: string[];
	/** Open footnotes in a horizontal split pane when inserting. */
	splitFootnotes: boolean;
	/** Automatically renumber footnotes sequentially when tidying. */
	renumberOnTidy: boolean;
	/** Export & Page Preview typography. */
	paperSize: PaperSize;
	exportFont: string;
	bodyFontSize: number;
	footnoteFontSize: number;
	lineSpacing: number;
	headingStyle: HeadingStyle;
	includePageNumbers: boolean;
	includeTableOfAuthorities: boolean;
	keepFootnotesTogether: boolean;
	/** In Whitepages Word/HTML export, apply Large & Small Caps to law reviews, books, statutes & constitutions. */
	whitepagesSmallCaps: boolean;
	/** Map of exported `.docx` vault paths to `{ mtime, size }` for overwrite protection. */
	exportedFiles: Record<string, { mtime: number; size: number }>;
}

export const DEFAULT_SETTINGS: BluebookSettings = {
	mode: 'whitepages',
	bluepagesEmphasis: 'italic',
	checkInline: true,
	scope: 'all',
	folders: '',
	showUnderlines: true,
	showHints: true,
	autoSuggest: true,
	showHeadingNumbers: true,
	ignoredRules: [],
	splitFootnotes: false,
	renumberOnTidy: true,
	paperSize: 'letter',
	exportFont: 'Times New Roman',
	bodyFontSize: 12,
	footnoteFontSize: 10,
	lineSpacing: 2.0,
	headingStyle: 'bluebook',
	includePageNumbers: true,
	includeTableOfAuthorities: false,
	keepFootnotesTogether: true,
	whitepagesSmallCaps: true,
	exportedFiles: {},
};

export interface BluebookPluginHost {
	settings: BluebookSettings;
	saveSettings(): Promise<void>;
	createExamplePaper(): Promise<void>;
}

export class BluebookSettingTab extends PluginSettingTab {
	constructor(app: App, private host: BluebookPluginHost) {
		super(app, host as never);
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			{
				type: 'group',
				heading: 'Getting started',
				items: [
					{
						name: 'Example Bluebook paper',
						desc: 'Create a sample US legal paper demonstrating Whitepages & Bluepages citations, Table of Authorities, US Letter page preview, and Word export — plus a practice section with intentional mistakes to fix.',
						action: () => { void this.host.createExamplePaper(); },
					},
				],
			},
			{
				type: 'group',
				heading: 'Bluebook Style (21st ed.)',
				items: [
					{
						name: 'Rule set',
						desc: 'Whitepages (Rules 1–21): law review & academic footnotes with roman full case names and Small Caps. Bluepages (Rules B1–B21): practitioner briefs & memoranda with italicised/underlined case names and inline citation checking.',
						control: { type: 'dropdown', key: 'mode', options: { whitepages: 'Whitepages (Law Review / Academic)', bluepages: 'Bluepages (Practitioner / Briefs & Memos)' } },
					},
					{
						name: 'Bluepages emphasis (Rule B2)',
						desc: 'Whether case names, signals and Id. are italicised or underlined in Bluepages mode.',
						control: { type: 'dropdown', key: 'bluepagesEmphasis', options: { italic: 'Italics (*Case v. Case*)', underline: 'Underlining (<u>Case v. Case</u>)' } },
					},
					{
						name: 'Check inline citations (Bluepages)',
						desc: 'Also check citation sentences written directly inside body paragraphs when in Bluepages mode.',
						control: { type: 'toggle', key: 'checkInline' },
					},
				],
			},
			{
				type: 'group',
				heading: 'Checking & Editor',
				items: [
					{
						name: 'Active notes',
						desc: 'Run Bluebook checking across all notes or only inside selected folders (override any note with frontmatter `bluebook: true` or `false`).',
						control: { type: 'dropdown', key: 'scope', options: { all: 'All notes', folders: 'Selected folders only' } },
					},
					{
						name: 'Folders',
						desc: 'Comma-separated folder paths when Active notes is "Selected folders only".',
						control: { type: 'text', key: 'folders', placeholder: 'Law Review, Briefs, Memos' },
					},
					{ name: 'Underline citation issues', desc: 'Highlight Bluebook errors, warnings and suggestions in the editor.', control: { type: 'toggle', key: 'showUnderlines' } },
					{ name: 'Next-element ghost hints', desc: 'Show a subtle inline hint of the next required Bluebook element while typing.', control: { type: 'toggle', key: 'showHints' } },
					{ name: 'Auto-popup element suggestions', desc: 'Suggest the next Bluebook citation element automatically while typing footnotes.', control: { type: 'toggle', key: 'autoSuggest' } },
					{ name: 'Heading numbers in editor', desc: 'Display faint Bluebook outline numbers (I. / A. / 1. / a.) next to Markdown headings.', control: { type: 'toggle', key: 'showHeadingNumbers' } },
					{ name: 'Split pane for footnotes', desc: 'Open footnotes in a horizontal split pane so your place in the body stays visible.', control: { type: 'toggle', key: 'splitFootnotes' } },
					{ name: 'Renumber on tidy', desc: 'Renumber footnotes sequentially (1..N) and update supra/infra cross-references when tidying.', control: { type: 'toggle', key: 'renumberOnTidy' } },
				],
			},
			{
				type: 'group',
				heading: 'Page Preview & Word Export',
				items: [
					{
						name: 'Paper size',
						desc: 'US Letter (8.5 × 11 in, 1 in margins) is standard for US courts and law schools.',
						control: { type: 'dropdown', key: 'paperSize', options: { letter: 'US Letter (8.5 × 11 in)', a4: 'A4 (210 × 297 mm)' } },
					},
					{
						name: 'Document font',
						desc: 'Font used in Page Preview and Word / HTML / PDF export.',
						control: {
							type: 'dropdown',
							key: 'exportFont',
							options: {
								'Times New Roman': 'Times New Roman',
								'Century Schoolbook': 'Century Schoolbook (SCOTUS brief)',
								Garamond: 'Garamond',
								Georgia: 'Georgia',
								Calibri: 'Calibri',
							},
						},
					},
					{ name: 'Body text size (pt)', desc: '12 pt is standard for US briefs, memos, and law review submissions.', control: { type: 'slider', key: 'bodyFontSize', min: 10, max: 14, step: 1 } },
					{ name: 'Footnote text size (pt)', desc: '10 pt is standard for law review footnotes.', control: { type: 'slider', key: 'footnoteFontSize', min: 8, max: 12, step: 1 } },
					{
						name: 'Body line spacing',
						desc: 'Double-spaced (2.0) is standard for US law review submissions and court briefs.',
						control: { type: 'dropdown', key: 'lineSpacing', options: { '2': 'Double (2.0)', '1.5': '1.5×', '1.15': '1.15× (single-like)' } },
					},
					{
						name: 'Heading numbering',
						desc: 'Bluebook outline (I. / A. / 1. / a. / (1)) or plain unnumbered headings.',
						control: { type: 'dropdown', key: 'headingStyle', options: { bluebook: 'Bluebook (I. / A. / 1. / a.)', plain: 'Plain (unnumbered)' } },
					},
					{ name: 'Whitepages Small Caps on export', desc: 'Format law review titles, book authors/titles, statutes and constitutions in Large & Small Caps in Whitepages Word export and preview.', control: { type: 'toggle', key: 'whitepagesSmallCaps' } },
					{ name: 'Page numbers in footer', desc: 'Show centred page numbers at the bottom of each page.', control: { type: 'toggle', key: 'includePageNumbers' } },
					{ name: 'Include Table of Authorities on export', desc: 'Append a categorised Bluebook Table of Authorities when exporting to Word or HTML.', control: { type: 'toggle', key: 'includeTableOfAuthorities' } },
					{ name: 'Keep short footnotes together', desc: 'Prevent 1–2 line footnotes from splitting across pages in preview and Word export.', control: { type: 'toggle', key: 'keepFootnotesTogether' } },
				],
			},
		];
	}

	getControlValue(key: string): unknown {
		const val = (this.host.settings as unknown as Record<string, unknown>)[key];
		if (key === 'lineSpacing') return String(val ?? 2);
		return val;
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		const target = this.host.settings as unknown as Record<string, unknown>;
		target[key] = key === 'lineSpacing' ? Number(value) : value;
		await this.host.saveSettings();
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		new Setting(containerEl).setName('Bluebook Citations (21st ed.)').setHeading();
		new Setting(containerEl)
			.setName('Example Bluebook paper')
			.setDesc('Create a sample US legal paper demonstrating Whitepages & Bluepages citations, Table of Authorities, US Letter page preview, and Word export — plus a practice section with intentional mistakes to fix.')
			.addButton((b) => b.setButtonText('Create example paper').onClick(() => { void this.host.createExamplePaper(); }));

		const s = this.host.settings;
		const save = () => { void this.host.saveSettings(); };

		new Setting(containerEl).setName('Rule set')
			.setDesc('Whitepages (Rules 1–21, law review) or Bluepages (Rules B1–B21, briefs & memoranda).')
			.addDropdown((d) => d.addOptions({ whitepages: 'Whitepages (Law Review)', bluepages: 'Bluepages (Practitioner)' }).setValue(s.mode).onChange((v) => { s.mode = v as BluebookMode; save(); }));

		new Setting(containerEl).setName('Bluepages emphasis (Rule B2)')
			.setDesc('Italicise or underline case names and signals in Bluepages mode.')
			.addDropdown((d) => d.addOptions({ italic: 'Italics', underline: 'Underlining' }).setValue(s.bluepagesEmphasis).onChange((v) => { s.bluepagesEmphasis = v as EmphasisStyle; save(); }));

		new Setting(containerEl).setName('Check inline citations (Bluepages)')
			.setDesc('Check citation sentences inside body paragraphs when in Bluepages mode.')
			.addToggle((t) => t.setValue(s.checkInline).onChange((v) => { s.checkInline = v; save(); }));

		new Setting(containerEl).setName('Paper size')
			.setDesc('US Letter (8.5 × 11 in) or A4.')
			.addDropdown((d) => d.addOptions({ letter: 'US Letter (8.5 × 11 in)', a4: 'A4' }).setValue(s.paperSize).onChange((v) => { s.paperSize = v as PaperSize; save(); }));

		new Setting(containerEl).setName('Document font')
			.addDropdown((d) => d.addOptions({ 'Times New Roman': 'Times New Roman', 'Century Schoolbook': 'Century Schoolbook', Garamond: 'Garamond', Georgia: 'Georgia', Calibri: 'Calibri' }).setValue(s.exportFont).onChange((v) => { s.exportFont = v; save(); }));

		new Setting(containerEl).setName('Body line spacing')
			.addDropdown((d) => d.addOptions({ '2': 'Double (2.0)', '1.5': '1.5×', '1.15': '1.15×' }).setValue(String(s.lineSpacing)).onChange((v) => { s.lineSpacing = Number(v); save(); }));

		new Setting(containerEl).setName('Whitepages Small Caps on export')
			.setDesc('Apply Large & Small Caps to journals, books, statutes and constitutions in Whitepages mode.')
			.addToggle((t) => t.setValue(s.whitepagesSmallCaps).onChange((v) => { s.whitepagesSmallCaps = v; save(); }));

		new Setting(containerEl).setName('Include Table of Authorities on export')
			.addToggle((t) => t.setValue(s.includeTableOfAuthorities).onChange((v) => { s.includeTableOfAuthorities = v; save(); }));

		if (s.ignoredRules.length > 0) {
			new Setting(containerEl)
				.setName(`Ignored rules (${s.ignoredRules.length})`)
				.setDesc(s.ignoredRules.join(', '))
				.addButton((b) => b.setButtonText('Reset ignored rules').onClick(() => { s.ignoredRules = []; save(); this.display(); }));
		}
	}
}
