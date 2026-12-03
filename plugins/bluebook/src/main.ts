/**
 * Bluebook Citations (21st ed.) built-in plugin for Obiterism.
 * Supports both Whitepages (law review / academic) and Bluepages (practitioner briefs & memos),
 * live citation checking & auto-fixing, next-element suggestions, Table of Authorities,
 * US Letter / A4 paginated preview, Word (.docx) / HTML / PDF export, and Word (.docx) import.
 */
import type { EditorView } from '@codemirror/view';
import {
	type App, type Editor, MarkdownView, Modal, Notice, Plugin, SuggestModal, TFile,
	type WorkspaceLeaf, exportedNotice, normalizePath,
} from '@obiterism/api';
import { withTableOfAuthorities } from './bluebook/authorities';
import { suggestNext } from './bluebook/citation';
import { analyseDocument, fixAll } from './bluebook/document';
import type { Issue } from './bluebook/types';
import { footnoteAt, referenceFor } from './editor/context';
import { bluebookExtension, refreshBluebook } from './editor/extension';
import { insertTemplate, placeholderExtension } from './editor/snippet';
import { MaterialModal, NextElementModal, NextElementSuggest } from './editor/suggest';
import { EXAMPLE_PAPER, EXAMPLE_PAPER_NAME } from './example';
import { exportDocx } from './export/docx';
import { exportHtml } from './export/html';
import { scanFootnotes, tidyFootnotes } from './footnotes';
import { importDocx } from './import/docx';
import { BLUEBOOK_PREVIEW_VIEW, BluebookPreviewView } from './layout/view';
import { exportStyleForNote, noteEnabled, optionsForNote, setFrontmatterProp } from './scope';
import { type BluebookSettings, BluebookSettingTab, DEFAULT_SETTINGS } from './settings';

class IssueModal extends SuggestModal<Issue> {
	constructor(app: App, private issues: Issue[], private onJump: (iss: Issue) => void) {
		super(app);
		this.setPlaceholder(`Bluebook citation issues (${issues.length})…`);
	}

	getSuggestions(query: string): Issue[] {
		const q = query.trim().toLowerCase();
		if (!q) return this.issues;
		return this.issues.filter((i) =>
			i.message.toLowerCase().includes(q)
			|| (i.ref?.toLowerCase().includes(q) ?? false)
			|| i.rule.toLowerCase().includes(q),
		);
	}

	renderSuggestion(item: Issue, el: HTMLElement): void {
		el.createDiv({ cls: 'bb-suggest-label', text: `[${item.severity.toUpperCase()}] ${item.message}` });
		const detail = [item.ref ? `Bluebook ${item.ref}` : item.rule, item.fix ? `Fix: ${item.fix.label ?? item.fix.insert}` : ''].filter(Boolean).join(' · ');
		el.createDiv({ cls: 'bb-suggest-detail', text: detail });
	}

	onChooseSuggestion(item: Issue): void {
		this.onJump(item);
	}
}

class OverwriteModal extends Modal {
	constructor(app: App, private fileName: string, private onChoice: (action: 'replace' | 'new') => void) {
		super(app);
	}

	override onOpen(): void {
		this.setTitle('Word file was edited outside Obiterism');
		this.contentEl.createEl('p', {
			text: `“${this.fileName}” has changed since Obiterism last exported it. Save as a new file to keep those edits, or replace it?`,
		});
		const row = this.contentEl.createDiv({ cls: 'modal-button-container' });
		const saveNew = row.createEl('button', { cls: 'mod-cta', text: 'Save as new file' });
		saveNew.addEventListener('click', () => { this.close(); this.onChoice('new'); });
		const replace = row.createEl('button', { cls: 'mod-warning', text: 'Replace' });
		replace.addEventListener('click', () => { this.close(); this.onChoice('replace'); });
		const cancel = row.createEl('button', { text: 'Cancel' });
		cancel.addEventListener('click', () => this.close());
	}
}

export default class BluebookPlugin extends Plugin {
	settings: BluebookSettings = { ...DEFAULT_SETTINGS };
	private statusEl: HTMLElement | null = null;
	private splitReturnLeaf: WeakMap<WorkspaceLeaf, WorkspaceLeaf> = new WeakMap();

	override async onload(): Promise<void> {
		const saved = (await this.loadData()) as Partial<BluebookSettings> | null;
		this.settings = { ...DEFAULT_SETTINGS, ...(saved ?? {}) };

		this.addSettingTab(new BluebookSettingTab(this.app, this));

		this.registerView(
			BLUEBOOK_PREVIEW_VIEW,
			(leaf) => new BluebookPreviewView(leaf, () => this.settings, (file) => { void this.exportNoteDocx(file); }),
		);

		this.statusEl = this.addStatusBarItem();
		this.statusEl.addClass('bb-status');
		this.statusEl.addEventListener('click', () => { this.openIssuesModal(); });
		this.renderStatus([], null, true, this.settings.mode);

		this.registerEditorExtension([
			placeholderExtension(),
			bluebookExtension({
				getSettings: () => this.settings,
				onIgnoreRule: (rule) => {
					if (!this.settings.ignoredRules.includes(rule)) {
						this.settings.ignoredRules.push(rule);
						void this.saveSettings();
					}
				},
				onAnalysis: (_path, issues, nextHint, enabled, mode) => {
					this.renderStatus(issues, nextHint, enabled, mode);
				},
				onReturnFromFootnote: (view) => this.returnFromFootnote(view),
			}),
		]);

		this.registerEditorSuggest(new NextElementSuggest(this.app, () => this.settings));

		this.addRibbonIcon('book-open', 'Open Bluebook page preview', () => { void this.openPagePreview(); });

		// Commands (clean `bluebook-citations:*` IDs; no conflicting default hotkeys with AGLC4)
		this.addCommand({
			id: 'insert-footnote',
			name: 'Insert Bluebook footnote',
			icon: 'superscript',
			editorCallback: (editor, view) => { void this.insertFootnote(editor, view instanceof MarkdownView ? view : null); },
		});
		this.addCommand({
			id: 'cite-kind-of-source',
			name: 'Insert Bluebook citation template…',
			icon: 'quote',
			editorCallback: (editor) => this.openMaterialModal(editor),
		});
		this.addCommand({
			id: 'suggest-next-element',
			name: 'Suggest next Bluebook citation element',
			icon: 'sparkles',
			editorCallback: (editor) => this.openNextElementModal(editor),
		});
		this.addCommand({
			id: 'toggle-mode',
			name: 'Switch Whitepages / Bluepages mode',
			icon: 'repeat',
			callback: () => { void this.toggleMode(); },
		});
		this.addCommand({
			id: 'show-issues',
			name: 'List Bluebook citation problems',
			icon: 'alert-triangle',
			callback: () => this.openIssuesModal(),
		});
		this.addCommand({
			id: 'fix-all',
			name: 'Fix all fixable Bluebook problems',
			icon: 'wrench',
			editorCallback: (editor) => this.runFixAll(editor),
		});
		this.addCommand({
			id: 'tidy-footnotes',
			name: 'Tidy and renumber footnotes (Bluebook)',
			icon: 'list-ordered',
			editorCallback: (editor) => this.runTidyFootnotes(editor),
		});
		this.addCommand({
			id: 'return-from-footnote',
			name: 'Return from footnote to text',
			icon: 'corner-up-left',
			editorCallback: (editor) => {
				const cm = (editor as unknown as { cm?: EditorView }).cm;
				if (cm) this.returnFromFootnote(cm);
			},
		});
		this.addCommand({
			id: 'jump-footnote',
			name: 'Jump between footnote reference and definition',
			icon: 'arrow-down-up',
			editorCallback: (editor) => this.jumpFootnote(editor),
		});
		this.addCommand({
			id: 'insert-table-of-authorities',
			name: 'Insert or update Table of Authorities',
			icon: 'list',
			editorCallback: (editor) => this.runTableOfAuthorities(editor),
		});
		this.addCommand({
			id: 'page-preview',
			name: 'Open Bluebook page preview',
			icon: 'book-open',
			callback: () => { void this.openPagePreview(); },
		});
		this.addCommand({
			id: 'export-docx',
			name: 'Export to Word (.docx) with Bluebook formatting',
			icon: 'file-down',
			callback: () => {
				const file = this.app.workspace.getActiveFile();
				if (file) void this.exportNoteDocx(file);
				else new Notice('Open a note first to export to Word.');
			},
		});
		this.addCommand({
			id: 'export-html',
			name: 'Export to HTML with Bluebook formatting',
			icon: 'file-code',
			callback: () => {
				const file = this.app.workspace.getActiveFile();
				if (file) void this.exportNoteHtml(file);
				else new Notice('Open a note first to export to HTML.');
			},
		});
		this.addCommand({
			id: 'export-pdf',
			name: 'Export to PDF with Bluebook formatting',
			icon: 'printer',
			callback: () => {
				const file = this.app.workspace.getActiveFile();
				if (file) void this.exportNotePdf(file);
				else new Notice('Open a note first to export to PDF.');
			},
		});
		this.addCommand({
			id: 'import-docx',
			name: 'Import Word (.docx) file as Bluebook note',
			icon: 'file-up',
			callback: () => { void this.promptImportDocx(); },
		});
		this.addCommand({
			id: 'create-example-paper',
			name: 'Create example Bluebook paper',
			icon: 'file-text',
			callback: () => { void this.createExamplePaper(); },
		});
		this.addCommand({
			id: 'turn-on-for-note',
			name: 'Enable Bluebook checking for this note',
			editorCallback: (editor) => {
				editor.setValue(setFrontmatterProp(editor.getValue(), 'bluebook', 'true'));
				this.refreshEditors();
				new Notice('Bluebook checking enabled for this note.');
			},
		});
		this.addCommand({
			id: 'turn-off-for-note',
			name: 'Disable Bluebook checking for this note',
			editorCallback: (editor) => {
				editor.setValue(setFrontmatterProp(editor.getValue(), 'bluebook', 'false'));
				this.refreshEditors();
				new Notice('Bluebook checking disabled for this note.');
			},
		});

		// File context menu actions
		this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
			if (!(file instanceof TFile)) return;
			if (file.extension === 'md') {
				menu.addItem((item) => item.setTitle('Export to Word (.docx) (Bluebook)').setIcon('file-down').onClick(() => { void this.exportNoteDocx(file); }));
				menu.addItem((item) => item.setTitle('Export to HTML (Bluebook)').setIcon('file-code').onClick(() => { void this.exportNoteHtml(file); }));
				menu.addItem((item) => item.setTitle('Export to PDF (Bluebook)').setIcon('printer').onClick(() => { void this.exportNotePdf(file); }));
			} else if (file.extension === 'docx') {
				menu.addItem((item) => item.setTitle('Import as note with Bluebook footnotes').setIcon('file-up').onClick(() => { void this.importDocxFile(file); }));
			}
		}));
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		this.refreshEditors();
		this.refreshPreviews();
	}

	private refreshEditors(): void {
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (view instanceof MarkdownView) {
				const cm = (view.editor as unknown as { cm?: EditorView }).cm;
				cm?.dispatch({ effects: refreshBluebook.of(null) });
			}
		}
	}

	private refreshPreviews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(BLUEBOOK_PREVIEW_VIEW)) {
			const view = leaf.view;
			if (view instanceof BluebookPreviewView) void view.refresh();
		}
	}

	private renderStatus(issues: Issue[], nextHint: string | null, enabled: boolean, mode: 'whitepages' | 'bluepages'): void {
		if (!this.statusEl) return;
		this.statusEl.empty();
		const tag = mode === 'whitepages' ? 'Bluebook · WP' : 'Bluebook · BP';
		if (!enabled) {
			this.statusEl.createSpan({ cls: 'bb-status-off', text: 'Bluebook off' });
			return;
		}
		this.statusEl.createSpan({ text: tag });
		const errors = issues.filter((i) => i.severity === 'error').length;
		const warnings = issues.filter((i) => i.severity === 'warning').length;
		if (errors > 0) this.statusEl.createSpan({ cls: 'bb-status-err', text: `${errors}E` });
		if (warnings > 0) this.statusEl.createSpan({ cls: 'bb-status-warn', text: `${warnings}W` });
		if (errors === 0 && warnings === 0) this.statusEl.createSpan({ cls: 'bb-status-ok', text: '✓' });
		if (nextHint) this.statusEl.createSpan({ cls: 'bb-status-hint', text: `next: ${nextHint}` });
	}

	private async toggleMode(): Promise<void> {
		const md = this.app.workspace.getActiveViewOfType(MarkdownView);
		const next = this.settings.mode === 'whitepages' ? 'bluepages' : 'whitepages';
		if (md) {
			const doc = md.editor.getValue();
			const current = optionsForNote(doc, this.settings).mode;
			const flipped = current === 'whitepages' ? 'bluepages' : 'whitepages';
			// If note has an explicit frontmatter mode, update frontmatter; otherwise flip global setting.
			if (/^bluebook-mode\s*:/im.test(doc)) {
				md.editor.setValue(setFrontmatterProp(doc, 'bluebook-mode', flipped));
				this.refreshEditors();
				this.refreshPreviews();
				new Notice(`Switched this note to Bluebook ${flipped === 'whitepages' ? 'Whitepages (Law Review)' : 'Bluepages (Practitioner)'}.`);
				return;
			}
		}
		this.settings.mode = next;
		await this.saveSettings();
		new Notice(`Switched to Bluebook ${next === 'whitepages' ? 'Whitepages (Law Review)' : 'Bluepages (Practitioner)'}.`);
	}

	private async insertFootnote(editor: Editor, view: MarkdownView | null): Promise<void> {
		const doc = editor.getValue();
		const scan = scanFootnotes(doc);
		const used = new Set<number>();
		for (const r of scan.refs) { if (/^\d+$/.test(r.label)) used.add(Number(r.label)); }
		for (const d of scan.defs) { if (/^\d+$/.test(d.label)) used.add(Number(d.label)); }
		let nextNum = 1;
		while (used.has(nextNum)) nextNum++;
		const label = String(nextNum);

		const cursor = editor.getCursor();
		editor.replaceRange(`[^${label}]`, cursor);
		const updated = editor.getValue();
		const defLine = `[^${label}]: `;
		const backMatter = /\n(?=#{1,2}\s+(?:Table of Authorities|Bibliography)\b)/i.exec(updated);
		let insertOffset: number;
		let nextDoc: string;
		if (backMatter && backMatter.index !== undefined) {
			const before = updated.slice(0, backMatter.index).replace(/\n+$/, '');
			const after = updated.slice(backMatter.index).replace(/^\n+/, '');
			const sep = scan.defs.length > 0 ? '\n' : '\n\n';
			nextDoc = `${before}${sep}${defLine}\n\n${after}`;
			insertOffset = before.length + sep.length + defLine.length;
		} else {
			const trimmed = updated.replace(/\n+$/, '');
			const sep = scan.defs.length > 0 ? '\n' : '\n\n';
			nextDoc = `${trimmed}${sep}${defLine}\n`;
			insertOffset = trimmed.length + sep.length + defLine.length;
		}
		editor.setValue(nextDoc);

		if (this.settings.splitFootnotes && view?.file) {
			const splitLeaf = this.app.workspace.createLeafBySplit(view.leaf, 'horizontal');
			this.splitReturnLeaf.set(splitLeaf, view.leaf);
			await splitLeaf.openFile(view.file);
			const sv = splitLeaf.view;
			if (sv instanceof MarkdownView) {
				const pos = sv.editor.offsetToPos(insertOffset);
				sv.editor.setCursor(pos);
				sv.editor.focus();
				return;
			}
		}

		editor.setCursor(editor.offsetToPos(insertOffset));
		editor.focus();
	}

	private returnFromFootnote(view: EditorView): boolean {
		const doc = view.state.doc.toString();
		const fn = footnoteAt(doc, view.state.selection.main.head);
		if (!fn) return false;
		const activeLeaf = this.app.workspace.getActiveViewOfType(MarkdownView)?.leaf;
		if (activeLeaf && this.splitReturnLeaf.has(activeLeaf)) {
			const mainLeaf = this.splitReturnLeaf.get(activeLeaf)!;
			this.splitReturnLeaf.delete(activeLeaf);
			activeLeaf.detach();
			this.app.workspace.setActiveLeaf(mainLeaf, { focus: true });
			return true;
		}
		const refOffset = referenceFor(doc, fn.def.label);
		if (refOffset === null) return false;
		view.dispatch({ selection: { anchor: refOffset }, scrollIntoView: true });
		return true;
	}

	private jumpFootnote(editor: Editor): void {
		const doc = editor.getValue();
		const offset = editor.posToOffset(editor.getCursor());
		const fn = footnoteAt(doc, offset);
		if (fn) {
			const refOffset = referenceFor(doc, fn.def.label);
			if (refOffset !== null) editor.setCursor(editor.offsetToPos(refOffset));
			return;
		}
		const scan = scanFootnotes(doc);
		const ref = scan.refs.find((r) => !r.inline && offset >= r.from && offset <= r.to);
		if (!ref) return;
		const def = scan.defs.find((d) => d.label === ref.label);
		if (def) editor.setCursor(editor.offsetToPos(def.bodyTo));
	}

	private openMaterialModal(editor: Editor): void {
		const opts = optionsForNote(editor.getValue(), this.settings);
		new MaterialModal(this.app, opts, (tpl) => {
			const cm = (editor as unknown as { cm?: EditorView }).cm;
			if (cm) insertTemplate(cm, tpl);
			else editor.replaceSelection(tpl.replace(/\$\{([^}]+)\}/g, '$1'));
		}).open();
	}

	private openNextElementModal(editor: Editor): void {
		const doc = editor.getValue();
		const offset = editor.posToOffset(editor.getCursor());
		const fn = footnoteAt(doc, offset);
		const opts = optionsForNote(doc, this.settings);
		const items = suggestNext(fn ? fn.before : '', opts);
		new NextElementModal(this.app, items, (s) => {
			const cm = (editor as unknown as { cm?: EditorView }).cm;
			if (cm) insertTemplate(cm, s.insert);
			else editor.replaceSelection(s.insert.replace(/\$\{([^}]+)\}/g, '$1'));
		}).open();
	}

	private openIssuesModal(): void {
		const md = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!md) { new Notice('Open a Markdown note to view Bluebook citation issues.'); return; }
		const doc = md.editor.getValue();
		const path = md.file?.path ?? '';
		if (!noteEnabled(path, doc, this.settings)) {
			new Notice('Bluebook checking is disabled for this note.');
			return;
		}
		const opts = optionsForNote(doc, this.settings);
		const ignored = new Set(this.settings.ignoredRules);
		const issues = analyseDocument(doc, opts).issues.filter((i) => !ignored.has(i.rule));
		if (issues.length === 0) {
			new Notice(`No Bluebook (${opts.mode === 'whitepages' ? 'Whitepages' : 'Bluepages'}) issues found.`);
			return;
		}
		new IssueModal(this.app, issues, (iss) => {
			md.editor.setSelection(md.editor.offsetToPos(iss.from), md.editor.offsetToPos(iss.to));
			md.editor.focus();
		}).open();
	}

	private runFixAll(editor: Editor): void {
		const doc = editor.getValue();
		const opts = optionsForNote(doc, this.settings);
		const { text, total } = fixAll(doc, opts);
		if (total === 0) {
			new Notice('No fixable Bluebook issues found.');
			return;
		}
		editor.setValue(text);
		new Notice(`Applied ${total} Bluebook ${total === 1 ? 'fix' : 'fixes'}.`);
	}

	private runTidyFootnotes(editor: Editor): void {
		const { text, changed } = tidyFootnotes(editor.getValue(), this.settings.renumberOnTidy);
		if (!changed) {
			new Notice('Footnotes are already tidy.');
			return;
		}
		editor.setValue(text);
		new Notice('Tidied footnotes and updated cross-references.');
	}

	private runTableOfAuthorities(editor: Editor): void {
		const doc = editor.getValue();
		const opts = optionsForNote(doc, this.settings);
		const { text, count } = withTableOfAuthorities(doc, opts);
		if (count === 0) {
			new Notice('No full Bluebook authorities found in footnotes.');
			return;
		}
		editor.setValue(text);
		new Notice(`Updated Table of Authorities (${count} ${count === 1 ? 'authority' : 'authorities'}).`);
	}

	async openPagePreview(): Promise<void> {
		const existing = this.app.workspace.getLeavesOfType(BLUEBOOK_PREVIEW_VIEW)[0];
		if (existing) {
			this.app.workspace.revealLeaf(existing);
			const v = existing.view;
			if (v instanceof BluebookPreviewView) await v.refresh();
			return;
		}
		const leaf = this.app.workspace.getRightLeaf(false) ?? this.app.workspace.getLeaf('split');
		await leaf.setViewState({ type: BLUEBOOK_PREVIEW_VIEW, active: true });
		this.app.workspace.revealLeaf(leaf);
	}

	private async readNoteText(file: TFile): Promise<string> {
		const md = this.app.workspace.getLeavesOfType('markdown')
			.map((l) => l.view)
			.find((v): v is MarkdownView => v instanceof MarkdownView && v.file?.path === file.path);
		return md ? md.editor.getValue() : this.app.vault.read(file);
	}

	private async uniqueExportPath(baseDir: string, stem: string, ext: string): Promise<string> {
		const mk = (suffix: string) => normalizePath(baseDir ? `${baseDir}/${stem}${suffix}.${ext}` : `${stem}${suffix}.${ext}`);
		let candidate = mk('');
		let n = 2;
		while (await this.app.vault.adapter.exists(candidate)) {
			candidate = mk(` ${n++}`);
		}
		return candidate;
	}

	async exportNoteDocx(file: TFile): Promise<string | null> {
		const appAny = this.app as unknown as { isEncrypted?: (f: TFile) => boolean };
		if (appAny.isEncrypted?.(file)) {
			new Notice('Note is locked/encrypted: the exported Word file will be written unencrypted.');
		}
		const markdown = await this.readNoteText(file);
		const style = exportStyleForNote(markdown, this.settings);
		const bytes = await exportDocx(markdown, style);
		const dir = file.parent?.path && file.parent.path !== '/' ? file.parent.path : '';
		const defaultPath = normalizePath(dir ? `${dir}/${file.basename}.docx` : `${file.basename}.docx`);

		const writeOut = async (outPath: string) => {
			await this.app.vault.adapter.writeBinary(outPath, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
			const stat = await this.app.vault.adapter.stat(outPath);
			if (stat) {
				this.settings.exportedFiles[outPath] = { mtime: stat.mtime, size: stat.size };
				await this.saveData(this.settings);
			}
			const fns = scanFootnotes(markdown).refs.length;
			exportedNotice(this.app, outPath, `Exported ${outPath} (${style.mode === 'whitepages' ? 'Whitepages' : 'Bluepages'}, ${fns} ${fns === 1 ? 'footnote' : 'footnotes'}).`);
			return outPath;
		};

		const prev = this.settings.exportedFiles[defaultPath];
		if (prev && await this.app.vault.adapter.exists(defaultPath)) {
			const stat = await this.app.vault.adapter.stat(defaultPath);
			if (stat && (stat.mtime !== prev.mtime || stat.size !== prev.size)) {
				return new Promise((resolve) => {
					new OverwriteModal(this.app, `${file.basename}.docx`, (choice) => {
						void (async () => {
							const target = choice === 'new' ? await this.uniqueExportPath(dir, file.basename, 'docx') : defaultPath;
							resolve(await writeOut(target));
						})();
					}).open();
				});
			}
		}

		return writeOut(defaultPath);
	}

	async exportNoteHtml(file: TFile): Promise<string> {
		const markdown = await this.readNoteText(file);
		const style = exportStyleForNote(markdown, this.settings);
		const html = exportHtml(markdown, file.basename, style);
		const dir = file.parent?.path && file.parent.path !== '/' ? file.parent.path : '';
		const outPath = normalizePath(dir ? `${dir}/${file.basename}.html` : `${file.basename}.html`);
		await this.app.vault.adapter.write(outPath, html);
		exportedNotice(this.app, outPath, `Exported ${outPath} (Bluebook ${style.mode}).`);
		return outPath;
	}

	async exportNotePdf(file: TFile): Promise<string | null> {
		const host = (this.app as unknown as { host?: { app?: { printToPdf?: (html: string) => Promise<Uint8Array | ArrayBuffer> } } }).host;
		if (!host?.app?.printToPdf) {
			new Notice('PDF printing is not available on this platform; exported HTML instead.');
			return this.exportNoteHtml(file);
		}
		const markdown = await this.readNoteText(file);
		const style = exportStyleForNote(markdown, this.settings);
		const html = exportHtml(markdown, file.basename, style);
		const pdf = await host.app.printToPdf(html);
		const bytes = pdf instanceof Uint8Array ? pdf : new Uint8Array(pdf);
		const dir = file.parent?.path && file.parent.path !== '/' ? file.parent.path : '';
		const outPath = normalizePath(dir ? `${dir}/${file.basename}.pdf` : `${file.basename}.pdf`);
		await this.app.vault.adapter.writeBinary(outPath, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
		exportedNotice(this.app, outPath, `Exported ${outPath} (Bluebook ${style.mode}).`);
		return outPath;
	}

	private async promptImportDocx(): Promise<void> {
		const docxFiles = this.app.vault.getFiles().filter((f) => f.extension === 'docx');
		if (docxFiles.length === 0) {
			new Notice('No .docx files found in this homebase. Drop a Word file into the homebase first.');
			return;
		}
		class DocxPicker extends SuggestModal<TFile> {
			constructor(app: App, private files: TFile[], private onPick: (f: TFile) => void) {
				super(app);
				this.setPlaceholder('Choose a Word (.docx) file to import…');
			}
			getSuggestions(q: string): TFile[] {
				const l = q.trim().toLowerCase();
				return l ? this.files.filter((f) => f.path.toLowerCase().includes(l)) : this.files;
			}
			renderSuggestion(f: TFile, el: HTMLElement): void { el.setText(f.path); }
			onChooseSuggestion(f: TFile): void { this.onPick(f); }
		}
		new DocxPicker(this.app, docxFiles, (f) => { void this.importDocxFile(f); }).open();
	}

	async importDocxFile(file: TFile): Promise<TFile> {
		const raw = await this.app.vault.adapter.readBinary(file.path);
		const md = importDocx(new Uint8Array(raw));
		const dir = file.parent?.path && file.parent.path !== '/' ? file.parent.path : '';
		const outPath = await this.uniqueExportPath(dir, file.basename, 'md');
		const created = await this.app.vault.create(outPath, `---\nbluebook: true\nbluebook-mode: ${this.settings.mode}\n---\n\n${md}`);
		await this.app.workspace.getLeaf(false).openFile(created);
		new Notice(`Imported ${file.name} as ${created.path}.`);
		return created;
	}

	async createExamplePaper(): Promise<void> {
		const existing = this.app.vault.getAbstractFileByPath(EXAMPLE_PAPER_NAME);
		const file = existing instanceof TFile
			? existing
			: await this.app.vault.create(EXAMPLE_PAPER_NAME, EXAMPLE_PAPER);
		await this.app.workspace.getLeaf(false).openFile(file);
		new Notice(`Opened ${file.name}. Try Bluebook page preview, mode switching, or Word export.`);
	}
}
