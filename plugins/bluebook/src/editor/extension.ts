/**
 * CodeMirror 6 editor extensions for Bluebook Citations:
 * - Issue underlines (`bb-error`, `bb-warning`, `bb-info`)
 * - Inline next-element ghost hints (`‹Pinpoint›`)
 * - Faint Bluebook outline heading numbers (`I.`, `A.`, `1.`, `a.`)
 * - Hover tooltip with Bluebook rule reference, one-click Fix (stale-safe), and Ignore rule
 * - Enter / Escape shortcut to return from a finished footnote to its reference in the text.
 */
import { type Extension, StateEffect } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType, closeHoverTooltips, hoverTooltip, keymap } from '@codemirror/view';
import { editorInfoField } from '@obiterism/api';
import { nextRequired } from '../bluebook/citation';
import { analyseDocument } from '../bluebook/document';
import type { Issue } from '../bluebook/types';
import { numberHeadings } from '../layout/headings';
import { noteEnabled, optionsForNote } from '../scope';
import type { BluebookSettings } from '../settings';
import { fixChange, footnoteAt, referenceFor } from './context';

export const refreshBluebook = StateEffect.define<null>();

class GhostHintWidget extends WidgetType {
	constructor(readonly label: string) { super(); }
	override eq(other: WidgetType): boolean { return other instanceof GhostHintWidget && other.label === this.label; }
	toDOM(): HTMLElement {
		const span = document.createElement('span');
		span.className = 'bb-ghost-hint';
		span.textContent = ` ‹${this.label}›`;
		return span;
	}
}

class HeadingNumWidget extends WidgetType {
	constructor(readonly num: string) { super(); }
	override eq(other: WidgetType): boolean { return other instanceof HeadingNumWidget && other.num === this.num; }
	toDOM(): HTMLElement {
		const span = document.createElement('span');
		span.className = 'bb-heading-num';
		span.textContent = `${this.num} `;
		return span;
	}
}

export interface BluebookEditorCallbacks {
	getSettings: () => BluebookSettings;
	onIgnoreRule: (rule: string) => void;
	onAnalysis: (filePath: string, issues: Issue[], nextHint: string | null, enabled: boolean, mode: 'whitepages' | 'bluepages') => void;
	onReturnFromFootnote: (view: EditorView) => boolean;
}

const errorMark = Decoration.mark({ class: 'bb-issue bb-error' });
const warningMark = Decoration.mark({ class: 'bb-issue bb-warning' });
const infoMark = Decoration.mark({ class: 'bb-issue bb-info' });

export function bluebookExtension(cb: BluebookEditorCallbacks): Extension {
	/** Cache last analysis per EditorView so hoverTooltip reads it in O(1). */
	const cache = new WeakMap<EditorView, { doc: string; issues: Issue[] }>();

	const plugin = ViewPlugin.fromClass(class {
		decorations: DecorationSet = Decoration.none;

		constructor(view: EditorView) {
			this.rebuild(view);
		}

		update(update: ViewUpdate): void {
			const forced = update.transactions.some((tr) => tr.effects.some((e) => e.is(refreshBluebook)));
			if (update.docChanged || update.selectionSet || forced) this.rebuild(update.view);
		}

		rebuild(view: EditorView): void {
			const settings = cb.getSettings();
			const info = view.state.field(editorInfoField, false);
			const path = info?.file?.path ?? '';
			const doc = view.state.doc.toString();
			const enabled = noteEnabled(path, doc, settings);
			const opts = optionsForNote(doc, settings);

			if (!enabled) {
				cache.set(view, { doc, issues: [] });
				this.decorations = Decoration.none;
				cb.onAnalysis(path, [], null, false, opts.mode);
				return;
			}

			const cursor = view.state.selection.main.head;
			const analysis = analyseDocument(doc, opts, cursor);
			const ignored = new Set(settings.ignoredRules);
			const issues = analysis.issues.filter((i) => !ignored.has(i.rule));
			cache.set(view, { doc, issues });

			const ranges: { from: number; to: number; deco: Decoration }[] = [];

			if (settings.showUnderlines) {
				for (const iss of issues) {
					if (iss.from < 0 || iss.to > doc.length || iss.to <= iss.from) continue;
					const mark = iss.severity === 'error' ? errorMark : iss.severity === 'warning' ? warningMark : infoMark;
					ranges.push({ from: iss.from, to: iss.to, deco: mark });
				}
			}

			const fn = footnoteAt(doc, cursor);
			const hint = fn ? nextRequired(fn.before, opts) : null;
			if (settings.showHints && fn && hint) {
				ranges.push({ from: cursor, to: cursor, deco: Decoration.widget({ widget: new GhostHintWidget(hint), side: 1 }) });
			}

			if (settings.showHeadingNumbers && settings.headingStyle === 'bluebook') {
				const rawHeadings: { level: number; text: string; pos: number }[] = [];
				let inFence = false;
				let inFrontmatter = false;
				for (let ln = 1; ln <= view.state.doc.lines; ln++) {
					const line = view.state.doc.line(ln);
					if (ln === 1 && line.text.trim() === '---') { inFrontmatter = true; continue; }
					if (inFrontmatter) { if (/^(?:---|\.\.\.)\s*$/.test(line.text)) inFrontmatter = false; continue; }
					if (/^\s*(?:```|~~~)/.test(line.text)) { inFence = !inFence; continue; }
					if (inFence) continue;
					const hm = /^(#{1,6})\s+(.+)$/.exec(line.text);
					if (hm) rawHeadings.push({ level: hm[1]!.length, text: hm[2]!, pos: line.from + hm[1]!.length + 1 });
				}
				const numbered = numberHeadings(rawHeadings);
				for (let i = 0; i < numbered.length; i++) {
					const num = numbered[i]!.number;
					if (!num) continue;
					const pos = rawHeadings[i]!.pos;
					ranges.push({ from: pos, to: pos, deco: Decoration.widget({ widget: new HeadingNumWidget(num), side: -1 }) });
				}
			}

			ranges.sort((a, b) => a.from - b.from || a.to - b.to);
			this.decorations = Decoration.set(ranges.map((r) => r.deco.range(r.from, r.to)), true);
			cb.onAnalysis(path, issues, hint, true, opts.mode);
		}
	}, { decorations: (v) => v.decorations });

	const tooltip = hoverTooltip((view, pos) => {
		const entry = cache.get(view);
		if (!entry) return null;
		const matching = entry.issues.filter((i) => pos >= i.from && pos <= i.to);
		if (matching.length === 0) return null;
		const first = matching[0]!;
		const shownDoc = entry.doc;

		return {
			pos: first.from,
			end: first.to,
			above: true,
			create() {
				const dom = document.createElement('div');
				dom.className = 'bb-tooltip';
				for (const iss of matching) {
					const item = dom.createDiv({ cls: `bb-tooltip-item bb-sev-${iss.severity}` });
					const head = item.createDiv({ cls: 'bb-tooltip-head' });
					head.createSpan({ cls: 'bb-tooltip-badge', text: iss.severity.toUpperCase() });
					if (iss.ref) head.createSpan({ cls: 'bb-tooltip-ref', text: `Bluebook ${iss.ref}` });
					item.createDiv({ cls: 'bb-tooltip-msg', text: iss.message });
					const actions = item.createDiv({ cls: 'bb-tooltip-actions' });
					if (iss.fix) {
						const fix = iss.fix;
						const btn = actions.createEl('button', { cls: 'bb-tooltip-btn mod-cta', text: fix.label ?? 'Fix' });
						btn.type = 'button';
						btn.addEventListener('mousedown', (e) => {
							e.preventDefault();
							const change = fixChange(view.state.doc, shownDoc, fix);
							if (change) view.dispatch({ changes: change, effects: closeHoverTooltips });
						});
					}
					const ignoreBtn = actions.createEl('button', { cls: 'bb-tooltip-btn', text: 'Ignore rule' });
					ignoreBtn.type = 'button';
					ignoreBtn.addEventListener('mousedown', (e) => {
						e.preventDefault();
						cb.onIgnoreRule(iss.rule);
						view.dispatch({ effects: [closeHoverTooltips, refreshBluebook.of(null)] });
					});
				}
				return { dom };
			},
		};
	});

	const finishKeys = keymap.of([
		{
			key: 'Escape',
			run: (view) => {
				const fn = footnoteAt(view.state.doc.toString(), view.state.selection.main.head);
				if (!fn) return false;
				return cb.onReturnFromFootnote(view);
			},
		},
		{
			key: 'Enter',
			run: (view) => {
				const doc = view.state.doc.toString();
				const head = view.state.selection.main.head;
				const fn = footnoteAt(doc, head);
				if (!fn || head !== fn.def.bodyTo) return false;
				if (!fn.def.body.trimEnd().endsWith('.')) return false;
				if (referenceFor(doc, fn.def.label) === null) return false;
				return cb.onReturnFromFootnote(view);
			},
		},
	]);

	return [plugin, tooltip, finishKeys];
}
