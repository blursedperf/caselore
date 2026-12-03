/** Next-element EditorSuggest popup and source-template / suggestion modals for Bluebook citations. */
import { type App, type Editor, type EditorPosition, EditorSuggest, type EditorSuggestContext, type EditorSuggestTriggerInfo, SuggestModal, type TFile } from '@obiterism/api';
import type { EditorView } from '@codemirror/view';
import { type Suggestion, suggestNext } from '../bluebook/citation';
import { MATERIALS, type Material } from '../bluebook/materials';
import type { BluebookOptions } from '../bluebook/types';
import { noteEnabled, optionsForNote } from '../scope';
import type { BluebookSettings } from '../settings';
import { footnoteAt } from './context';
import { insertTemplate } from './snippet';

export class NextElementSuggest extends EditorSuggest<Suggestion> {
	constructor(app: App, private getSettings: () => BluebookSettings) {
		super(app);
	}

	onTrigger(cursor: EditorPosition, editor: Editor, file: TFile | null): EditorSuggestTriggerInfo | null {
		const settings = this.getSettings();
		if (!settings.autoSuggest) return null;
		const doc = editor.getValue();
		if (file && !noteEnabled(file.path, doc, settings)) return null;
		const offset = editor.posToOffset(cursor);
		const ctx = footnoteAt(doc, offset);
		if (!ctx) return null;
		// Trigger on empty footnote or after a separator (comma, space, semicolon).
		if (ctx.before.length > 0 && !/[,;\s]$/.test(ctx.before)) return null;
		return { start: cursor, end: cursor, query: '' };
	}

	getSuggestions(context: EditorSuggestContext): Suggestion[] {
		const doc = context.editor.getValue();
		const offset = context.editor.posToOffset(context.end);
		const ctx = footnoteAt(doc, offset);
		if (!ctx) return [];
		const opts = optionsForNote(doc, this.getSettings());
		return suggestNext(ctx.before, opts);
	}

	renderSuggestion(item: Suggestion, el: HTMLElement): void {
		el.addClass('bb-suggest-item');
		el.createDiv({ cls: 'bb-suggest-label', text: item.label });
		const meta = item.ref ? `${item.detail} · ${item.ref}` : item.detail;
		el.createDiv({ cls: 'bb-suggest-detail', text: meta });
	}

	selectSuggestion(item: Suggestion): void {
		const ctx = this.context;
		if (!ctx) return;
		const cm = (ctx.editor as unknown as { cm?: EditorView }).cm;
		const from = ctx.editor.posToOffset(ctx.start);
		const to = ctx.editor.posToOffset(ctx.end);
		if (cm) insertTemplate(cm, item.insert, from, to);
		else ctx.editor.replaceRange(item.insert.replace(/\$\{([^}]+)\}/g, '$1'), ctx.start, ctx.end);
	}
}

export class MaterialModal extends SuggestModal<Material> {
	constructor(app: App, private opts: BluebookOptions, private onPick: (template: string) => void) {
		super(app);
		this.setPlaceholder(`Insert Bluebook (${opts.mode === 'whitepages' ? 'Whitepages' : 'Bluepages'}) citation template…`);
	}

	getSuggestions(query: string): Material[] {
		const q = query.trim().toLowerCase();
		if (!q) return MATERIALS;
		return MATERIALS.filter((m) =>
			m.label.toLowerCase().includes(q)
			|| m.group.toLowerCase().includes(q)
			|| m.detail.toLowerCase().includes(q),
		);
	}

	renderSuggestion(item: Material, el: HTMLElement): void {
		el.createDiv({ cls: 'bb-suggest-label', text: `${item.group} · ${item.label}` });
		el.createDiv({ cls: 'bb-suggest-detail', text: `${item.detail} (${item.ref})` });
	}

	onChooseSuggestion(item: Material): void {
		this.onPick(item.template(this.opts.mode));
	}
}

export class NextElementModal extends SuggestModal<Suggestion> {
	constructor(app: App, private items: Suggestion[], private onPick: (s: Suggestion) => void) {
		super(app);
		this.setPlaceholder('Insert next Bluebook citation element…');
	}

	getSuggestions(query: string): Suggestion[] {
		const q = query.trim().toLowerCase();
		if (!q) return this.items;
		return this.items.filter((s) => s.label.toLowerCase().includes(q) || s.detail.toLowerCase().includes(q));
	}

	renderSuggestion(item: Suggestion, el: HTMLElement): void {
		el.createDiv({ cls: 'bb-suggest-label', text: item.label });
		el.createDiv({ cls: 'bb-suggest-detail', text: item.ref ? `${item.detail} · ${item.ref}` : item.detail });
	}

	onChooseSuggestion(item: Suggestion): void {
		this.onPick(item);
	}
}
