/**
 * The Docket: a tray that drops from the top of the window with search, commands and panels, all from
 * the keyboard. Peek overlays the editor and keeps focus until dismissed; pinned docks above the editor.
 * It replaced the sidebars in Phase 6 (docs/docket/PLAN.md).
 */
import type { EditorSelection } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import {
	type App, type DocketPanel, type DocketPanelUI, type OpenWhere, type SearchResult,
	MarkdownView, Menu, Notice, Platform, TFile, canonicalPanelId, clampHeight, contextPanel, formatHotkey, groupResults, isPluginPrefix, mergeResults, parsePrefix, pointerMoved, setIcon, topModal,
} from '@obiterism/api';

import { noteActions } from './actions';
import { empty, row, section } from './panels/common';

type Zone = 'input' | 'results' | 'panel' | 'tabs';
type Where = OpenWhere | 'insert';

/** What to say when a prefix has nothing yet. */
const EMPTY: Record<string, string> = {
	'': 'No matches.',
	'>': 'No commands match.',
	'@': 'No authorities in this note match.',
	'#': 'No folders or tags match.',
	'/': 'No headings in this note match.',
	'?': 'No shortcuts match.',
	'+': 'Type the new note\'s name, then Enter (→ to choose where it goes).',
};

const PREFIX_LABEL: Record<string, string> = { '': 'All', '>': 'Commands', '@': 'Authorities', '#': 'Folders & tags', '/': 'Headings', '?': 'Shortcuts', '+': 'New note' };

export interface ActionItem { title: string; icon?: string; run: () => unknown }

export class Docket {
	readonly el: HTMLElement;
	private handleEl: HTMLElement;
	private inputEl: HTMLInputElement;
	private prefixEl: HTMLElement;
	private modeBtn: HTMLElement;
	private tabsEl: HTMLElement;
	private resultsEl: HTMLElement;
	private panelEl: HTMLElement;
	private liveEl: HTMLElement;
	private resizeEl: HTMLElement;

	private opened = false;
	/** Results in display order, or the actions of one result. */
	private items: SearchResult[] = [];
	private actions: ActionItem[] | null = null;
	private allActions: ActionItem[] | null = null;
	private savedQuery: string | null = null;
	private actionsOf: SearchResult | null = null;
	private selected = 0;
	private panelId: string;
	/** The panel on screen (not hidden behind search results), if any. */
	get shownPanelId(): string | null { return this.panelEl.hasAttribute('hidden') ? null : this.shownPanel?.id ?? null; }
	private panelFocus: string | undefined;
	private shownPanel: DocketPanel | null = null;
	private saved: { cm: EditorView | null; selection: EditorSelection | null; el: Element | null; quiet?: boolean } | null = null;
	private seq = 0;
	/** "Show all" of one group. */
	private only: string | null = null;
	/** The index of the panel row that last had the keyboard (to return to it after a dialog). */
	private lastPanelRow = -1;
	/** A list a panel or action asked to show ("Notes citing Mabo"); Esc returns. */
	private custom: { title: string; items: SearchResult[]; onBack?: () => void } | null = null;
	private detach: (() => void)[] = [];

	constructor(readonly app: App) {
		const container = document.querySelector<HTMLElement>('.app-container')!;
		this.handleEl = createDiv({ cls: 'docket-handle' });
		const handleBtn = this.handleEl.createEl('button', { cls: 'docket-handle-button', attr: { type: 'button' } });
		setIcon(handleBtn.createSpan({ cls: 'docket-handle-icon' }), 'chevron-down');
		handleBtn.createSpan({ text: 'Docket' });
		handleBtn.createEl('kbd', { cls: 'docket-handle-key', text: this.shortcutText(), attr: { 'data-docket-key': 'handle' } });
		handleBtn.addEventListener('click', () => { if (this.opened) this.close(true); else this.open(); });

		this.el = createDiv({ cls: 'docket', attr: { role: 'dialog', 'aria-label': 'Docket', hidden: '' } });
		const head = this.el.createDiv({ cls: 'docket-head' });
		this.prefixEl = head.createEl('button', { cls: 'docket-prefix', attr: { type: 'button', 'aria-label': 'Choose search mode', 'aria-haspopup': 'menu' } });
		this.prefixEl.addEventListener('click', () => this.showPrefixMenu());
		this.inputEl = head.createEl('input', {
			cls: 'docket-input',
			attr: {
				type: 'text', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'docket-results', 'aria-autocomplete': 'list',
				spellcheck: 'false', autocomplete: 'off',
			},
		});
		this.modeBtn = head.createEl('button', { cls: 'clickable-icon docket-mode', attr: { type: 'button' } });
		this.modeBtn.addEventListener('click', () => this.toggleMode());
		const closeBtn = head.createEl('button', { cls: 'clickable-icon docket-close', attr: { type: 'button', 'aria-label': 'Close the Docket (Esc)' } });
		setIcon(closeBtn, 'x');
		closeBtn.addEventListener('click', () => this.close(true));

		this.tabsEl = this.el.createDiv({ cls: 'docket-tabs', attr: { role: 'tablist', 'aria-label': 'Panels' } });
		const body = this.el.createDiv({ cls: 'docket-body' });
		this.resultsEl = body.createDiv({ cls: 'docket-results', attr: { id: 'docket-results', role: 'listbox', 'aria-label': 'Results', tabindex: '-1', hidden: '' } });
		this.panelEl = body.createDiv({ cls: 'docket-panel', attr: { role: 'tabpanel', tabindex: '-1' } });
		this.resultsEl.addEventListener('scroll', () => this.updateScrollFade(this.resultsEl), { passive: true });
		this.panelEl.addEventListener('scroll', () => this.updateScrollFade(this.panelEl), { passive: true });
		const foot = this.el.createDiv({ cls: 'docket-foot', attr: { 'aria-hidden': 'true' } });
		const mod = Platform.isMacOS ? '⌘' : 'Ctrl+';
		for (const [k, t] of [['↑↓', 'move'], ['↵', 'open'], [`${mod}↵`, 'right'], [Platform.isMacOS ? '⌥↵' : 'Alt+↵', 'below'], [Platform.isMacOS ? '⇧↵' : 'Shift+↵', 'insert'], ['→', 'actions'], ['← →', 'panels (empty search)'], ['Esc', 'back']] as const) {
			const s = foot.createSpan({ cls: 'docket-foot-item' });
			s.createEl('kbd', { text: k });
			s.appendText(` ${t}`);
		}
		this.resizeEl = this.el.createDiv({ cls: 'docket-resize', attr: { role: 'separator', 'aria-orientation': 'horizontal', 'aria-label': 'Docket height', 'aria-valuemin': '20', 'aria-valuemax': '60' } });
		this.liveEl = this.el.createDiv({ cls: 'sr-only', attr: { 'aria-live': 'polite', role: 'status' } });

		container.prepend(this.handleEl, this.el);
		if (!app.config.docketHintSeen) this.showHint();
		container.addClass('has-docket');
		this.panelId = canonicalPanelId(String(app.config.docketPanel || 'core:outline'));
		this.applyMode();
		this.applyHeight();

		this.inputEl.addEventListener('input', () => {
			if (this.allActions) {
				const q = this.inputEl.value.trim().toLowerCase();
				this.actions = q ? this.allActions.filter((a) => a.title.toLowerCase().includes(q)) : this.allActions;
				this.renderActions();
				return;
			}
			this.actions = null;
			this.actionsOf = null;
			if (!this.inputEl.value) this.only = null;
			void this.update();
		});
		this.el.addEventListener('keydown', (e) => this.onKey(e));
		this.el.addEventListener('focusin', (e) => {
			app.docketOpen = true;
			const rows = Array.from(this.panelEl.querySelectorAll('[data-docket-item]'));
			const i = rows.indexOf(e.target as Element);
			if (i >= 0) this.lastPanelRow = i;
		});
		this.el.addEventListener('focusout', () => window.setTimeout(() => this.onFocusOut(), 0));
		this.resizeEl.addEventListener('pointerdown', (e) => this.startResize(e));
		document.addEventListener('mousedown', this.onOutsideMouseDown, true);
		this.detach.push(() => document.removeEventListener('mousedown', this.onOutsideMouseDown, true));
		this.describePrefixes();
		const ref = app.docket.on('changed', () => { this.describePrefixes(); if (this.opened) this.renderTabs(); });
		this.detach.push(() => app.docket.offref(ref));
		// The Docket key can be changed (Settings → Hotkeys): the handle and hint say the new one.
		const keys = app.on('hotkeys-changed', (id: string) => {
			if (id !== 'app:docket') return;
			for (const kbd of Array.from(this.handleEl.querySelectorAll<HTMLElement>('[data-docket-key]'))) kbd.setText(this.shortcutText() || (kbd.dataset.docketKey === 'hint' ? 'the Docket key' : ''));
		});
		this.detach.push(() => app.offref(keys));
	}

	get isOpen(): boolean { return this.opened; }

	private hintEl: HTMLElement | null = null;

	/** Once, on first run: where everything is now. Gone for good when dismissed or the Docket is opened. */
	private showHint(): void {
		const hint = this.handleEl.createDiv({ cls: 'docket-hint', attr: { role: 'status' } });
		hint.createSpan({ text: 'Press ' });
		hint.createEl('kbd', { cls: 'docket-handle-key', text: this.shortcutText() || 'the Docket key', attr: { 'data-docket-key': 'hint' } });
		hint.createSpan({ text: ' for everything: notes, search, commands and panels. ' });
		hint.createEl('kbd', { cls: 'docket-handle-key', text: '?' });
		hint.createSpan({ text: ' in it lists every shortcut.' });
		const close = hint.createEl('button', { cls: 'clickable-icon docket-hint-close', attr: { type: 'button', 'aria-label': 'Dismiss' } });
		setIcon(close, 'x');
		close.addEventListener('click', (e) => { e.stopPropagation(); this.dismissHint(); });
		this.hintEl = hint;
	}

	dismissHint(): void {
		this.hintEl?.remove();
		this.hintEl = null;
		if (!this.app.config.docketHintSeen) void this.app.setConfig('docketHintSeen', true);
	}
	get mode(): 'peek' | 'pinned' { return this.app.config.docketMode === 'pinned' ? 'pinned' : 'peek'; }

	destroy(): void {
		if (this.opened) this.close(true);
		this.saved = null;
		for (const d of this.detach) d();
		this.el.remove();
		this.handleEl.remove();
		document.querySelector('.app-container')?.removeClass('has-docket');
		this.app.docketOpen = false;
	}

	private shortcutText(): string {
		const cmd = this.app.commands.findCommand('app:docket');
		const key = cmd ? this.app.commands.hotkeysFor(cmd)[0] : undefined;
		return key ? formatHotkey(key) : '';
	}

	// -----------------------------------------------------------------------------------------------
	// Opening and closing

	/** The Docket key (Super+D unless changed): open (on the panel the cursor suggests), focus it when pinned elsewhere, or close. */
	toggle(): void {
		if (!this.opened) this.open();
		else if (this.mode === 'pinned' && !this.el.contains(document.activeElement)) this.focusZone('input');
		else this.close(true);
	}

	/**
	 * Open, with the cursor in the input (unless `focus` is false: a phone's Docket button, so no keyboard rises
	 * and the panels can be scrolled; tapping the search field brings it). Returns how long it took (ms).
	 */
	open(opts: { panel?: string; query?: string; focus?: boolean } = {}): number {
		const t0 = performance.now();
		if (this.hintEl) this.dismissHint();
		if (!this.opened) this.saveFocus();
		let panel = opts.panel;
		this.panelFocus = undefined;
		if (!panel && this.saved?.cm) {
			const cm = this.saved.cm;
			const head = cm.state.selection.main.head;
			const line = cm.state.doc.lineAt(head);
			const ctx = contextPanel(line.text, head - line.from);
			if (ctx?.panel === 'cite') panel = 'core:cite';
			else if (ctx?.panel === 'authorities') { panel = 'core:authorities'; this.panelFocus = ctx.focus; }
		}
		if (panel) panel = canonicalPanelId(panel);
		if (panel && this.app.docket.panels.has(panel)) this.panelId = panel;
		if (!this.app.docket.panels.has(this.panelId)) this.panelId = this.app.docket.orderedPanels()[0]?.id ?? '';
		this.opened = true;
		window.clearTimeout(this.hiding);
		this.el.removeClass('is-closing');
		this.el.inert = false;
		this.el.removeAttribute('hidden');
		this.el.addClass('is-open');
		this.handleEl.addClass('is-open');
		this.inputEl.value = opts.query ?? '';
		this.only = null;
		this.custom = null;
		this.actions = null;
		this.allActions = null;
		this.savedQuery = null;
		this.actionsOf = null;
		this.renderTabs();
		void this.update();
		if (opts.focus !== false) this.inputEl.focus();
		else if (this.saved) {
			// The keyboard goes; the note gets it back on closing only if it was being written in.
			if (!this.saved.cm?.hasFocus) this.saved.quiet = true;
			(document.activeElement as HTMLElement | null)?.blur();
		}
		this.app.docketOpen = true;
		this.app.trigger('docket-open');
		return performance.now() - t0;
	}

	/** Close (peek, or `hide`), or in pinned mode give the keyboard back to the editor. */
	close(hide = this.mode === 'peek'): void {
		if (!this.opened) return;
		if (hide) {
			this.opened = false;
			this.shownPanel?.hide?.();
			this.shownPanel = null;
			this.hideEl();
		}
		this.restoreFocus();
		if (hide) this.saved = null;
		this.app.docketOpen = false;
	}

	private saveFocus(): void {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const cm = view && view.getMode() === 'source' ? view.editor.cm : null;
		this.saved = { cm, selection: cm?.state.selection ?? null, el: document.activeElement };
	}

	/** Back to exactly where the user was: the editor with the same cursor and selection, or the element. */
	private restoreFocus(): void {
		const s = this.saved;
		if (!s) return;
		// Opened without the cursor (a phone's Docket button) while the note was only being read: focusing it would
		// bring up the keyboard.
		if (s.quiet) return;
		if (s.cm?.dom.isConnected) {
			const len = s.cm.state.doc.length;
			if (s.selection && s.selection.ranges.every((r) => r.to <= len)) s.cm.dispatch({ selection: s.selection });
			s.cm.focus();
		} else if (s.el instanceof HTMLElement && s.el.isConnected && !this.el.contains(s.el)) {
			s.el.focus();
		}
	}

	private onFocusOut(): void {
		const active = document.activeElement;
		const inside = this.el.contains(active);
		// Focus can drop to the page when the Docket redraws the row that had it (clicking a panel tab or a
		// panel row redraws them). That is not leaving: keep the keyboard in the Docket.
		if (!inside && this.opened && (!active || active === document.body) && !topModal() && !document.querySelector('.menu')) {
			this.focusZone('input');
			return;
		}
		this.app.docketOpen = inside;
		if (inside || !this.opened || this.mode !== 'peek') return;
		// Peek keeps the keyboard until dismissed: moving focus elsewhere (into the note, say) dismisses it.
		// A dialog or menu opened from it (a confirmation) is not leaving.
		if (topModal() || document.querySelector('.menu')) return;
		this.dismissPeek();
	}

	private dismissPeek(): void {
		this.opened = false;
		this.shownPanel?.hide?.();
		this.shownPanel = null;
		this.saved = null;
		this.hideEl();
		this.app.docketOpen = false;
	}

	/** The timer that hides the Docket once it has lifted away (see hideEl). */
	private hiding = 0;

	/**
	 * Take the Docket off screen. Floating over the notes (peek), it lifts away first, out of reach of the pointer
	 * and keys meanwhile; nothing moves under it, so nothing waits on it. Elsewhere it goes at once.
	 */
	private hideEl(): void {
		this.el.removeClass('is-open');
		this.handleEl.removeClass('is-open');
		window.clearTimeout(this.hiding);
		const body = document.body.classList;
		const lift = this.el.hasClass('is-peek') && !body.contains('is-shots') && !body.contains('is-compact') && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		if (!lift) { this.el.setAttribute('hidden', ''); return; }
		this.el.addClass('is-closing');
		this.el.inert = true;
		this.hiding = window.setTimeout(() => {
			this.el.removeClass('is-closing');
			this.el.inert = false;
			if (!this.opened) this.el.setAttribute('hidden', '');
		}, 110);
	}

	/** A click outside the Docket dismisses it in peek mode, even on something that cannot take focus. */
	private onOutsideMouseDown = (e: MouseEvent): void => {
		if (!this.opened || this.mode !== 'peek') return;
		const t = e.target as Node | null;
		if (!t || this.el.contains(t) || this.handleEl.contains(t)) return;
		// Other ways in (the Docket button at the bottom of a narrow window) open and close it themselves.
		if (topModal() || (t instanceof Element && t.closest('.menu, .modal-container, .notice-container, .compact-docket-button'))) return;
		this.dismissPeek();
	};

	// -----------------------------------------------------------------------------------------------
	// Mode and height

	toggleMode(): void {
		// setConfig changes the value at once (and saves in the background).
		void this.app.setConfig('docketMode', this.mode === 'peek' ? 'pinned' : 'peek');
		this.applyMode();
		new Notice(this.mode === 'pinned' ? 'Docket pinned above the editor.' : 'Docket in peek mode: it closes when you are done.');
	}

	/** Show the mode the settings now say (after a layout preset changed it). */
	applyModeFromConfig(): void { this.applyMode(); }

	private applyMode(mode = this.mode): void {
		this.el.toggleClass('is-pinned', mode === 'pinned');
		this.el.toggleClass('is-peek', mode === 'peek');
		this.el.setAttribute('aria-modal', String(mode === 'peek'));
		this.modeBtn.empty();
		setIcon(this.modeBtn, mode === 'peek' ? 'pin' : 'pin-off');
		this.modeBtn.setAttribute('aria-label', mode === 'peek' ? 'Pin the Docket above the editor' : 'Unpin (peek mode)');
	}

	/** Change the height by `delta` (a fraction of the window), within 20–60 %. */
	resize(delta: number): void {
		const h = clampHeight(Number(this.app.config.docketHeight || 0.35) + delta);
		void this.app.setConfig('docketHeight', h);
		this.applyHeight(h);
	}

	private applyHeight(h = clampHeight(Number(this.app.config.docketHeight || 0.35))): void {
		this.el.style.setProperty('--docket-height', `${Math.round(h * 100)}vh`);
		this.resizeEl.setAttribute('aria-valuenow', String(Math.round(h * 100)));
		this.syncScrollFades();
	}

	private updateScrollFade(el: HTMLElement): void {
		const more = !el.hasAttribute('hidden') && el.scrollHeight - el.scrollTop - el.clientHeight > 4;
		el.toggleClass('has-more-below', more);
	}

	private syncScrollFades(): void {
		requestAnimationFrame(() => {
			this.updateScrollFade(this.resultsEl);
			this.updateScrollFade(this.panelEl);
		});
	}

	/** Open a menu of search prefixes at the prefix pill, for mouse discoverability. */
	private showPrefixMenu(): void {
		const menu = new Menu();
		const pick = (prefix: string) => () => {
			this.only = null;
			this.custom = null;
			this.actions = null;
			this.allActions = null;
			this.savedQuery = null;
			this.actionsOf = null;
			this.inputEl.value = prefix;
			void this.update();
			this.inputEl.focus();
		};
		const entries: [string, string][] = [
			['', 'All'],
			['>', '>  Commands'],
			['#', '#  Folders & tags'],
			['/', '/  Headings'],
			['@', '@  Authorities'],
			['+', '+  New note'],
		];
		for (const pre of [...new Set(this.pluginPrefixes())]) {
			const title = this.providerFor(pre)?.title ?? 'Plugin';
			entries.push([pre, `${pre}  ${title}`]);
		}
		entries.push(['?', '?  Shortcuts']);
		for (const [pre, label] of entries) {
			menu.addItem((i) => i.setTitle(label).onClick(pick(pre)));
		}
		const r = this.prefixEl.getBoundingClientRect();
		menu.onHide(() => { if (this.opened && !this.el.contains(document.activeElement)) this.focusZone('input'); });
		menu.showAtPosition({ x: r.left, y: r.bottom + 2 });
	}

	private startResize(e: PointerEvent): void {
		if (e.pointerType === 'mouse' && e.button !== 0) return;
		e.preventDefault();
		try { this.resizeEl.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
		const top = this.el.getBoundingClientRect().top;
		let h = Number(this.app.config.docketHeight || 0.35);
		const move = (ev: PointerEvent) => { h = clampHeight((ev.clientY - top) / window.innerHeight); this.applyHeight(h); };
		const up = () => {
			window.removeEventListener('pointermove', move);
			window.removeEventListener('pointerup', up);
			window.removeEventListener('pointercancel', up);
			document.body.removeClass('is-resizing-docket');
			void this.app.setConfig('docketHeight', h);
		};
		document.body.addClass('is-resizing-docket');
		window.addEventListener('pointermove', move);
		window.addEventListener('pointerup', up);
		window.addEventListener('pointercancel', up);
	}

	// -----------------------------------------------------------------------------------------------
	// Panels

	/** Show panel number `n` (1-based, in Mod+number order). */
	showPanelNumber(n: number): boolean {
		const p = this.app.docket.orderedPanels()[n - 1];
		if (!p) return false;
		this.showPanel(p.id);
		return true;
	}

	showPanel(id: string, focus?: string): void {
		id = canonicalPanelId(id);
		if (!this.opened) { this.open({ panel: id }); return; }
		this.panelId = id;
		this.panelFocus = focus;
		void this.app.setConfig('docketPanel', id);
		this.inputEl.value = '';
		this.actions = null;
		this.allActions = null;
		this.savedQuery = null;
		this.actionsOf = null;
		this.custom = null;
		this.renderTabs();
		void this.update();
	}

	/** The editor the Docket was opened from (for panels that insert or jump), if it is still open. */
	get targetEditor(): EditorView | null {
		const cm = this.saved?.cm;
		return cm?.dom.isConnected ? cm : null;
	}

	/** Insert `text` into the target editor (Shift+Enter / Shift+Click) and close the Docket. */
	insertText(text: string): boolean {
		const cm = this.targetEditor;
		if (!cm) { new Notice('Open a note in editing view to insert a link.'); return false; }
		this.close();
		cm.dispatch(cm.state.replaceSelection(text));
		cm.focus();
		return true;
	}

	/** Show a list of results under a title (typing filters it); Esc returns to where it was. */
	showList(title: string, items: SearchResult[], opts: { preserve?: boolean; onBack?: () => void } = {}): void {
		const keep = !!(opts.preserve && this.opened && this.custom?.title === title);
		const prevQuery = keep ? this.inputEl.value : '';
		const prevSelected = keep ? this.selected : 0;
		const prevScroll = keep ? this.resultsEl.scrollTop : 0;
		if (!this.opened) this.open();
		this.custom = { title, items, onBack: opts.onBack };
		this.actions = null;
		this.allActions = null;
		this.savedQuery = null;
		this.actionsOf = null;
		this.inputEl.value = prevQuery;
		void this.update().then(() => {
			if (!keep) return;
			this.resultsEl.scrollTop = prevScroll;
			this.select(Math.min(prevSelected, Math.max(0, this.items.length - 1)), false);
		});
		this.focusZone('input');
	}

	/** Show a list of actions (for a panel item); Esc or ← returns to the panel. */
	showActionList(title: string, actions: ActionItem[]): void {
		if (!actions.length) return;
		this.savedQuery = this.inputEl.value;
		this.inputEl.value = '';
		this.allActions = actions;
		this.actions = actions;
		this.actionsOf = { id: 'docket:panel', type: '', title };
		this.renderActions();
		this.focusZone('input');
	}

	/** The row being dragged to reorder a list, while it is. */
	private dragged: SearchResult | null = null;

	/** Let `el` (result `r`) be dragged onto rows of the same group to put the list in another order. */
	private reorderable(el: HTMLElement, r: SearchResult): void {
		const ro = r.reorder!;
		el.draggable = true;
		el.addClass('is-reorderable');
		el.addEventListener('dragstart', (e) => {
			this.dragged = r;
			e.dataTransfer?.setData('text/x-obiterism-reorder', `${ro.group}:${ro.index}`);
			if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
			el.addClass('is-dragging');
		});
		el.addEventListener('dragend', () => { this.dragged = null; el.removeClass('is-dragging'); });
		el.addEventListener('dragover', (e) => {
			if (!this.dragged?.reorder || this.dragged.reorder.group !== ro.group || this.dragged === r) return;
			e.preventDefault();
			if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
			el.addClass('is-drop-target');
		});
		el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget as Node | null)) el.removeClass('is-drop-target'); });
		el.addEventListener('drop', (e) => {
			el.removeClass('is-drop-target');
			const from = this.dragged;
			this.dragged = null;
			if (!from?.reorder || from.reorder.group !== ro.group || from === r) return;
			e.preventDefault();
			void Promise.resolve(from.reorder.move(ro.index)).catch((err: unknown) => new Notice(err instanceof Error ? err.message : String(err)));
		});
	}

	private renderTabs(): void {
		this.tabsEl.empty();
		this.app.docket.orderedPanels().forEach((p, i) => {
			const active = p.id === this.panelId;
			const tab = this.tabsEl.createEl('button', {
				cls: 'docket-tab',
				attr: { type: 'button', role: 'tab', id: `docket-tab-${i}`, 'aria-selected': String(active), tabindex: active ? '0' : '-1', 'data-panel': p.id },
			});
			if (i < 9) tab.createEl('kbd', { cls: 'docket-tab-key', text: String(i + 1) });
			if (p.icon) setIcon(tab.createSpan({ cls: 'docket-tab-icon' }), p.icon);
			tab.createSpan({ text: p.title });
			tab.toggleClass('is-active', active);
			tab.addEventListener('click', () => { this.showPanel(p.id); this.focusZone('tabs'); });
			// Drag a tab onto another to put it there (saved with the panels' arrangement).
			tab.draggable = true;
			tab.addEventListener('dragstart', (e) => { e.dataTransfer?.setData('text/x-obiterism-panel', p.id); tab.addClass('is-dragging'); });
			tab.addEventListener('dragend', () => tab.removeClass('is-dragging'));
			tab.addEventListener('dragover', (e) => {
				if (!e.dataTransfer?.types.includes('text/x-obiterism-panel')) return;
				e.preventDefault();
				tab.addClass('is-drop-target');
			});
			tab.addEventListener('dragleave', (e) => { if (!tab.contains(e.relatedTarget as Node | null)) tab.removeClass('is-drop-target'); });
			tab.addEventListener('drop', (e) => {
				tab.removeClass('is-drop-target');
				const id = e.dataTransfer?.getData('text/x-obiterism-panel');
				if (!id || id === p.id) return;
				e.preventDefault();
				this.app.workspace.trigger('docket-move-panel', id, p.id);
			});
			if (active) this.panelEl.setAttribute('aria-labelledby', tab.id);
		});
	}

	private renderPanel(): Promise<void> {
		const panel = this.app.docket.panels.get(this.panelId) ?? null;
		if (this.shownPanel && this.shownPanel !== panel) this.shownPanel.hide?.();
		this.shownPanel = panel;
		this.panelEl.empty();
		if (!panel) { this.panelEl.createDiv({ cls: 'docket-empty', text: 'No panels.' }); return Promise.resolve(); }
		try {
			const ui: DocketPanelUI = {
				row: (parent, title, run, o) => row(parent, this, title, run, o),
				section, empty,
				refresh: () => this.refreshPanel(),
				showActions: (title, actions) => this.showActionList(title, actions),
				close: () => this.close(),
			};
			return Promise.resolve(panel.render(this.panelEl, { focus: this.panelFocus, ui }))
				.catch(() => console.error(`Docket panel ${panel.id} failed`))
				.finally(() => this.syncScrollFades());
		} catch {
			console.error(`Docket panel ${panel.id} failed`);
			this.syncScrollFades();
			return Promise.resolve();
		}
	}

	/** Draw again what is showing (results or the panel), keeping the keyboard where it was. */
	async refresh(): Promise<void> {
		if (!this.opened || this.actions) return;
		if (!this.panelEl.hasAttribute('hidden')) await this.refreshPanel();
		else { const sel = this.selected; await this.update(); this.select(sel, false); }
	}

	/** Draw the panel again (after a change it made), keeping the keyboard on the same row. */
	async refreshPanel(focusIndex?: number): Promise<void> {
		const rows = () => Array.from(this.panelEl.querySelectorAll<HTMLElement>('[data-docket-item]'));
		const now = rows().indexOf(document.activeElement as HTMLElement);
		// Focus may have dropped to the page (a confirmation closed, its row deleted): use the last row it was on.
		const dropped = !this.el.contains(document.activeElement) && (document.activeElement === document.body || !document.activeElement) && this.lastPanelRow >= 0;
		const at = focusIndex ?? (now >= 0 ? now : dropped ? this.lastPanelRow : -1);
		const wasPanel = this.panelEl.contains(document.activeElement) || dropped;
		// Drawn again in place: the list keeps its scroll, and the row its focus without the browser scrolling to it.
		const scroll = this.panelEl.scrollTop;
		await this.renderPanel();
		this.panelEl.scrollTop = scroll;
		const list = rows();
		if ((wasPanel || focusIndex !== undefined) && list.length) {
			const row = list[Math.max(0, Math.min(list.length - 1, at))]!;
			row.focus({ preventScroll: true });
			revealInList(this.panelEl, row);
		}
	}

	// -----------------------------------------------------------------------------------------------
	// Search and results

	/** Show the panel (empty input) or search the providers for the prefix. */
	async update(): Promise<void> {
		const q = parsePrefix(this.inputEl.value, this.pluginPrefixes());
		this.prefixEl.setText(this.only ?? PREFIX_LABEL[q.prefix] ?? this.providerFor(q.prefix)?.title ?? '');
		this.prefixEl.toggleClass('is-filtered', q.prefix !== '' || !!this.only);
		// The list shows results, not the panel: its tab then marks only where clearing the search goes back to.
		this.tabsEl.toggleClass('is-searching', !!(this.actions || this.custom || q.prefix || q.text));
		if (this.actions) { this.renderActions(); return; }
		if (this.custom) {
			const words = this.inputEl.value.toLowerCase().split(/\s+/).filter(Boolean);
			this.items = this.custom.items.filter((r) => words.every((w) => `${r.title} ${r.detail ?? ''}`.toLowerCase().includes(w)));
			this.prefixEl.setText(this.custom.title);
			this.prefixEl.addClass('is-filtered');
			this.selected = 0;
			this.renderResults([{ type: this.custom.title, items: this.items, total: this.items.length }], '');
			return;
		}
		if (!q.prefix && !q.text) {
			this.resultsEl.setAttribute('hidden', '');
			this.panelEl.removeAttribute('hidden');
			this.inputEl.setAttribute('aria-expanded', 'false');
			this.inputEl.removeAttribute('aria-activedescendant');
			this.items = [];
			// Entering a panel (opening the Docket, choosing a panel, clearing the search) starts at its top, not where
			// this or another panel was left.
			this.panelEl.scrollTop = 0;
			await this.renderPanel();
			return;
		}
		const seq = ++this.seq;
		const providers = [...this.app.docket.providers.values()].filter((p) => p.prefixes.includes(q.prefix));
		const only = this.only ?? undefined;
		const lists = await Promise.all(providers.map(async (p) => {
			try { return await p.search({ ...q, only }); } catch { console.error(`Docket search provider ${p.id} failed`); return []; }
		}));
		if (seq !== this.seq || !this.opened) return;
		const merged = mergeResults(lists);
		// Locked notes never reach the results, whichever provider found them.
		let all = merged.results.filter((r) => !(r.file && this.app.isLocked(r.file)));
		if (only) all = all.filter((r) => r.type === only);
		const groups = groupResults(all, only || q.prefix ? 200 : 5, merged.totals);
		// A "show all" row closes each group that has more.
		this.items = [];
		for (const g of groups) {
			this.items.push(...g.items);
			if (!only && g.total > g.items.length) {
				const more: SearchResult = { id: `docket:more:${g.type}`, type: g.type, title: `Show all ${g.total}`, icon: 'chevrons-down', open: () => this.showAll(g.type) };
				g.items = [...g.items, more];
				this.items.push(more);
			}
		}
		this.selected = 0;
		this.renderResults(groups, q.prefix);
	}

	/** The search's placeholder and label: the Docket's prefixes, then those plugins add ("~"). */
	private describePrefixes(): void {
		const extra = [...new Set(this.pluginPrefixes())];
		this.inputEl.placeholder = `Search, or type ${['>', '#', '/', '@', '+', ...extra, '?'].join(' ')}`;
		const theirs = extra.map((p) => `, ${p} for ${(this.providerFor(p)?.title ?? 'a plugin').toLowerCase()}`).join('');
		this.inputEl.setAttribute('aria-label', `Search notes, commands and more. Type > for commands, # for folders and tags, / for headings${theirs}, ? for shortcuts.`);
	}

	/** Prefixes plugins' search providers answer ("~"), besides the Docket's own. */
	private pluginPrefixes(): string[] {
		return [...this.app.docket.providers.values()].flatMap((p) => p.prefixes.filter(isPluginPrefix));
	}

	/** The plugin provider answering a prefix of its own, for its label and what to say with nothing found. */
	private providerFor(prefix: string) {
		return isPluginPrefix(prefix) ? [...this.app.docket.providers.values()].find((p) => p.prefixes.includes(prefix)) : undefined;
	}

	private emptyText(prefix: string): string {
		return EMPTY[prefix] ?? this.providerFor(prefix)?.empty ?? 'No matches.';
	}

	private renderResults(groups: ReturnType<typeof groupResults>, prefix: string): void {
		this.panelEl.setAttribute('hidden', '');
		this.resultsEl.removeAttribute('hidden');
		this.resultsEl.empty();
		this.resultsEl.setAttribute('aria-label', 'Results');
		this.inputEl.setAttribute('aria-expanded', 'true');
		let i = 0;
		for (const g of groups) {
			// Full-text matches keep the matching line under the note's name: two lines for every row of that group.
			const group = this.resultsEl.createDiv({ cls: `docket-group${g.type === 'In notes' ? ' mod-two-line' : ''}`, attr: { role: 'group', 'aria-label': g.type } });
			const head = group.createDiv({ cls: 'docket-group-title', attr: { 'aria-hidden': 'true' } });
			head.createSpan({ text: g.type });
			const shown = g.items.filter((r) => !r.id.startsWith('docket:more:')).length;
			if (g.total > shown) head.createSpan({ cls: 'docket-group-more', text: `${shown} of ${g.total}` });
			for (const r of g.items) {
				const el = this.renderOption(group, i++, r.title, r.tree ? undefined : r.detail, r.icon, r.hint, r.detailRanges);
				if (r.tree) this.renderTree(el, r.tree);
				if (r.id.startsWith('docket:more:')) el.addClass('is-more');
				if (r.reorder) this.reorderable(el, r);
			}
		}
		if (!this.items.length) this.resultsEl.createDiv({ cls: 'docket-empty', text: this.emptyText(prefix) });
		this.resultsEl.scrollTop = 0;
		this.select(0, false); // the first row is in view: no need to make the browser lay out to scroll
		this.syncScrollFades();
		const n = this.items.length;
		this.liveEl.setText(n ? `${n} result${n === 1 ? '' : 's'}` : this.emptyText(prefix));
	}

	/** A result's outline lines under its title, each indented by its depth, the matching line marked. */
	private renderTree(opt: HTMLElement, lines: NonNullable<SearchResult['tree']>): void {
		opt.addClass('mod-tree');
		const box = opt.querySelector('.docket-option-text')!.createDiv({ cls: 'docket-option-tree' });
		for (const l of lines.slice(0, 40)) {
			const el = box.createDiv({ cls: `docket-tree-line${l.match ? ' is-match' : ''}` });
			el.style.setProperty('--depth', String(Math.max(0, Math.min(l.depth, 12))));
			let at = 0;
			for (const [a, b] of [...(l.ranges ?? [])].sort((x, y) => x[0] - y[0])) {
				if (a < at || b > l.text.length) continue;
				el.appendText(l.text.slice(at, a));
				el.createEl('mark', { text: l.text.slice(a, b) });
				at = b;
			}
			el.appendText(l.text.slice(at));
		}
		if (lines.length > 40) box.createDiv({ cls: 'docket-tree-line is-more', text: `${lines.length - 40} more lines` });
	}

	private renderOption(parent: HTMLElement, i: number, title: string, detail?: string, icon?: string, hint?: string, ranges?: [number, number][]): HTMLElement {
		const opt = parent.createDiv({ cls: 'docket-option', attr: { role: 'option', id: `docket-opt-${i}`, 'aria-selected': 'false' } });
		if (icon) setIcon(opt.createSpan({ cls: 'docket-option-icon' }), icon);
		const text = opt.createDiv({ cls: 'docket-option-text' });
		text.createDiv({ cls: 'docket-option-title', text: title });
		if (detail) {
			const d = text.createDiv({ cls: 'docket-option-detail' });
			let at = 0;
			for (const [a, b] of ranges ?? []) {
				if (a < at) continue;
				d.appendText(detail.slice(at, a));
				d.createEl('mark', { text: detail.slice(a, b) });
				at = b;
			}
			d.appendText(detail.slice(at));
		}
		if (hint) opt.createEl('kbd', { cls: 'docket-option-hint', text: hint });
		opt.addEventListener('mousemove', (e) => { if (pointerMoved(e) && this.selected !== i) this.select(i, false); });
		opt.addEventListener('click', (e) => { this.select(i); this.choose(this.whereFor(e)); });
		// Right-click: a result's actions as a menu (not in a list of actions, which is already one).
		opt.addEventListener('contextmenu', (e) => {
			const r = this.actions ? null : this.items[i];
			if (!r || r.id.startsWith('docket:more:')) { e.preventDefault(); return; }
			this.select(i, false);
			this.showMenu(e, this.resultActions(r));
		});
		return opt;
	}

	private select(i: number, scroll = true): void {
		const count = this.actions ? this.actions.length : this.items.length;
		if (!count) { this.inputEl.removeAttribute('aria-activedescendant'); return; }
		const prev = this.resultsEl.querySelector<HTMLElement>('.docket-option.is-selected');
		this.selected = Math.max(0, Math.min(count - 1, i));
		const next = document.getElementById(`docket-opt-${this.selected}`);
		if (prev && prev !== next) {
			prev.removeClass('is-selected');
			prev.setAttribute('aria-selected', 'false');
		}
		if (next && this.resultsEl.contains(next)) {
			next.addClass('is-selected');
			next.setAttribute('aria-selected', 'true');
			if (scroll) revealInList(this.resultsEl, next);
		}
		this.inputEl.setAttribute('aria-activedescendant', `docket-opt-${this.selected}`);
		this.resultsEl.setAttribute('aria-activedescendant', `docket-opt-${this.selected}`);
	}

	private whereFor(e: KeyboardEvent | MouseEvent): Where {
		if (e.shiftKey) return 'insert';
		if (Platform.isMacOS ? e.metaKey : e.ctrlKey) return 'right';
		if (e.altKey) return 'below';
		return 'current';
	}

	/** Enter (and variants) on the selected result or action. */
	private choose(where: Where): void {
		if (this.actions) {
			const a = this.actions[this.selected];
			if (!a) return;
			this.close();
			void Promise.resolve(a.run()).catch((e: unknown) => new Notice(e instanceof Error ? e.message : String(e)));
			return;
		}
		const r = this.items[this.selected];
		if (!r) return;
		if (r.id.startsWith('docket:more:')) { this.showAll(r.type); return; }
		if (where === 'insert') {
			const text = r.insert?.() ?? null;
			if (!text) { new Notice(`"${r.title}" cannot be inserted as a link.`); return; }
			this.insertText(text);
			return;
		}
		if (!r.open) return;
		this.close();
		void Promise.resolve(r.open(where)).catch((e: unknown) => new Notice(e instanceof Error ? e.message : String(e)));
	}

	/** Every result of one group. Esc returns to all groups. */
	showAll(type: string): void {
		this.only = type;
		void this.update();
		this.liveEl.setText(`All ${type}`);
	}

	/** → or Mod+.: the actions for the selected result. */
	private showActions(): boolean {
		const r = this.items[this.selected];
		if (!r || this.actions || r.id.startsWith('docket:more:')) return false;
		const list = this.resultActions(r);
		if (!list.length) return false;
		this.savedQuery = this.inputEl.value;
		this.inputEl.value = '';
		this.allActions = list;
		this.actions = list;
		this.actionsOf = r;
		this.renderActions();
		this.focusZone('input');
		return true;
	}

	/**
	 * A right-click menu of `items` at the mouse: the same actions → offers. The keyboard comes back to the Docket
	 * when it closes.
	 */
	showMenu(e: MouseEvent, items: ActionItem[]): void {
		e.preventDefault();
		e.stopPropagation();
		if (!items.length) return;
		const menu = new Menu();
		for (const a of items) menu.addItem((i) => i.setTitle(a.title).setIcon(a.icon ?? null).onClick(() => { void a.run(); }));
		menu.onHide(() => { if (this.opened && !this.el.contains(document.activeElement)) this.focusZone(this.panelEl.hasAttribute('hidden') ? 'input' : 'panel'); });
		menu.showAtMouseEvent(e);
	}

	/** What can be done with a result: open it here, to the right or below; a note's actions; plugins' actions. */
	private resultActions(r: SearchResult): ActionItem[] {
		const list: ActionItem[] = [];
		if (r.open) {
			list.push({ title: 'Open', icon: 'arrow-right', run: () => r.open!('current') });
			list.push({ title: 'Open to the right', icon: 'separator-vertical', run: () => r.open!('right') });
			list.push({ title: 'Open below', icon: 'separator-horizontal', run: () => r.open!('below') });
		}
		// A note: everything that can be done to it (file commands, links, plugins' file actions).
		if (r.file instanceof TFile) list.push(...noteActions(this.app, this, r.file).filter((a) => !/^Open( to the right| below)?$/.test(a.title)));
		const targetCm = this.targetEditor;
		if (r.insert?.()) list.push({ title: 'Insert as a link', icon: 'link', run: () => { const cm = targetCm?.dom.isConnected ? targetCm : this.targetEditor; const t = r.insert!(); if (cm && t) { cm.dispatch(cm.state.replaceSelection(t)); cm.focus(); } } });
		for (const a of this.app.docket.actionsFor(r)) list.push({ title: a.title, icon: a.icon, run: () => a.run(r) });
		return list;
	}

	private renderActions(): void {
		const list = this.actions ?? [];
		this.panelEl.setAttribute('hidden', '');
		this.resultsEl.removeAttribute('hidden');
		this.resultsEl.empty();
		const title = `Actions for ${this.actionsOf?.title ?? ''}`;
		this.resultsEl.setAttribute('aria-label', title);
		const group = this.resultsEl.createDiv({ cls: 'docket-group', attr: { role: 'group', 'aria-label': title } });
		const head = group.createDiv({ cls: 'docket-group-title', attr: { 'aria-hidden': 'true' } });
		head.createSpan({ text: title });
		head.createSpan({ cls: 'docket-group-more', text: '← back' });
		list.forEach((a, i) => this.renderOption(group, i, a.title, undefined, a.icon));
		this.select(0);
		this.syncScrollFades();
		this.liveEl.setText(`${title}: ${list.length} actions`);
	}

	private leaveActions(): void {
		const of = this.actionsOf;
		const prevQuery = this.savedQuery;
		this.actions = null;
		this.allActions = null;
		this.savedQuery = null;
		this.actionsOf = null;
		if (prevQuery !== null) this.inputEl.value = prevQuery;
		if (of?.id === 'docket:panel') {
			void this.update().then(() => this.focusZone('panel'));
			return;
		}
		void this.update().then(() => this.select(Math.max(0, this.items.findIndex((r) => r.id === of?.id && r.type === of?.type))));
	}

	// -----------------------------------------------------------------------------------------------
	// Keyboard

	private zone(): Zone {
		const a = document.activeElement;
		if (a === this.inputEl) return 'input';
		if (a && this.tabsEl.contains(a)) return 'tabs';
		if (a && this.resultsEl.contains(a)) return 'results';
		return 'panel';
	}

	private zones(): Zone[] {
		const showingResults = !this.resultsEl.hasAttribute('hidden');
		return showingResults ? ['input', 'results', 'tabs'] : ['input', 'panel', 'tabs'];
	}

	private focusZone(z: Zone): void {
		if (z === 'input') this.inputEl.focus();
		else if (z === 'results') this.resultsEl.focus();
		else if (z === 'tabs') this.tabsEl.querySelector<HTMLElement>('.docket-tab.is-active')?.focus();
		else (this.panelEl.querySelector<HTMLElement>('[data-docket-item]') ?? this.panelEl).focus();
	}

	private onKey(e: KeyboardEvent): void {
		if (e.isComposing) return;
		const mod = Platform.isMacOS ? e.metaKey : e.ctrlKey;
		const zone = this.zone();
		const listy = zone === 'input' || zone === 'results';
		const handled = () => { e.preventDefault(); e.stopPropagation(); };
		switch (e.key) {
			case 'Escape':
				handled();
				if (this.actions) this.leaveActions();
				else if (zone !== 'input') this.focusZone('input');
				else if (this.only) { this.only = null; void this.update(); }
				else if (this.custom && this.inputEl.value) { this.inputEl.value = ''; void this.update(); }
				else if (this.custom?.onBack) { const back = this.custom.onBack; this.custom = null; this.inputEl.value = ''; back(); }
				else if (this.custom) { this.custom = null; this.inputEl.value = ''; void this.update(); }
				else if (this.inputEl.value) { this.inputEl.value = ''; void this.update(); }
				else this.close();
				return;
			case 'Tab': {
				// In a panel form, Tab moves between its fields; only past the first or last does it leave.
				if (zone === 'panel') {
					const fields = Array.from(this.panelEl.querySelectorAll<HTMLElement>('input, select, textarea, button, [tabindex="0"]')).filter((x) => x.offsetParent !== null);
					const at = fields.indexOf(document.activeElement as HTMLElement);
					if (at >= 0 && fields.length > 1 && (e.shiftKey ? at > 0 : at < fields.length - 1) && document.activeElement?.closest('[data-docket-form]')) return;
				}
				handled();
				const zs = this.zones();
				const i = zs.indexOf(zone === 'results' || zone === 'panel' ? zs[1]! : zone);
				this.focusZone(zs[(i + (e.shiftKey ? -1 : 1) + zs.length) % zs.length]!);
				return;
			}
			case 'ArrowDown':
			case 'ArrowUp': {
				const step = e.key === 'ArrowDown' ? 1 : -1;
				if (zone === 'panel' && /^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement as HTMLElement | null)?.tagName ?? '')) return;
				if (zone === 'panel' && e.altKey) return; // panels use Alt+arrows (moving sections)
				if (e.altKey && mod) return; // resize: a command
				if (zone === 'tabs') {
					handled();
					if (step === -1) {
						this.focusZone('input');
					} else if (!this.resultsEl.hasAttribute('hidden')) {
						this.focusZone('results');
						this.select(Math.max(0, this.selected));
					} else if (!this.panelEl.hasAttribute('hidden')) {
						const first = this.panelEl.querySelector<HTMLElement>('[data-docket-item], [data-docket-form] input, [data-docket-form] select, [data-docket-form] textarea, [data-docket-form] button');
						if (first) {
							first.focus({ preventScroll: true });
							if (first.dataset.docketItem !== undefined) revealInList(this.panelEl, first);
						} else {
							this.panelEl.focus();
						}
					}
					return;
				}
				if (listy && !this.resultsEl.hasAttribute('hidden')) {
					handled();
					// Up from the first result goes back to the search input (no wrapping round to the bottom).
					if (step === -1 && this.selected === 0) { if (zone === 'results') this.focusZone('input'); return; }
					this.select(Math.min(this.selected + step, (this.actions ? this.actions.length : this.items.length) - 1));
					return;
				}
				if (zone === 'panel' || (zone === 'input' && step === 1 && !this.panelEl.hasAttribute('hidden'))) {
					const items = Array.from(this.panelEl.querySelectorAll<HTMLElement>('[data-docket-item]'));
					if (!items.length) return;
					handled();
					const at = items.indexOf(document.activeElement as HTMLElement);
					// Up from the first row goes back to the search input.
					if (step === -1 && at <= 0) { this.focusZone('input'); return; }
					const next = items[at === -1 ? 0 : Math.min(items.length - 1, at + step)]!;
					next.focus({ preventScroll: true });
					revealInList(this.panelEl, next);
				}
				return;
			}
			case 'ArrowRight':
			case 'ArrowLeft':
				if (zone === 'panel') {
					const el = document.activeElement as HTMLElement | null;
					if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
					if (e.key === 'ArrowRight' && !e.altKey && el?.dataset.docketActions !== undefined) { handled(); el.dispatchEvent(new CustomEvent('docket-actions')); return; }
					if (e.key === 'ArrowLeft' && !e.altKey && el) {
						if (el.getAttribute('aria-expanded') === 'true') { handled(); el.click(); return; }
						const path = el.dataset.path;
						const slash = path ? path.lastIndexOf('/') : -1;
						if (slash > 0) {
							const parentPath = path!.slice(0, slash);
							const parentRow = Array.from(this.panelEl.querySelectorAll<HTMLElement>('[data-docket-item][data-path]')).find((row) => row.dataset.path === parentPath);
							if (parentRow) { handled(); parentRow.focus({ preventScroll: true }); revealInList(this.panelEl, parentRow); }
						}
					}
					return;
				}
				if (zone === 'tabs') {
					handled();
					const tabs = Array.from(this.tabsEl.querySelectorAll<HTMLElement>('.docket-tab'));
					const at = tabs.indexOf(document.activeElement as HTMLElement);
					const next = tabs[(at + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
					if (next) { this.showPanel(next.dataset.panel!); this.focusZone('tabs'); }
					return;
				}
				if (e.key === 'ArrowLeft' && this.actions && (zone !== 'input' || this.inputEl.selectionStart === 0)) { handled(); this.leaveActions(); return; }
				// With nothing typed, ← and → move to the previous or next panel.
				if (zone === 'input' && !this.inputEl.value && !this.actions && !this.custom && !this.panelEl.hasAttribute('hidden') && !e.shiftKey && !mod && !e.altKey) {
					handled();
					const panels = this.app.docket.orderedPanels();
					const at = panels.findIndex((p) => p.id === this.panelId);
					const next = panels[(at + (e.key === 'ArrowRight' ? 1 : -1) + panels.length) % panels.length];
					if (next) this.showPanel(next.id);
					return;
				}
				if (e.key === 'ArrowRight' && listy && !this.actions && !this.resultsEl.hasAttribute('hidden')) {
					const atEnd = zone === 'results' || (this.inputEl.selectionStart === this.inputEl.value.length && this.inputEl.selectionEnd === this.inputEl.value.length);
					if (atEnd && this.showActions()) handled();
				}
				return;
			case '.':
				if (mod && listy) { handled(); this.showActions(); }
				else if (mod && zone === 'panel' && (document.activeElement as HTMLElement | null)?.dataset.docketActions !== undefined) { handled(); document.activeElement!.dispatchEvent(new CustomEvent('docket-actions')); }
				return;
			case 'Enter':
				if (listy && !this.resultsEl.hasAttribute('hidden')) { handled(); this.choose(this.whereFor(e)); return; }
				if (zone === 'panel' && document.activeElement instanceof HTMLElement && document.activeElement.dataset.docketItem !== undefined) {
					handled();
					document.activeElement.dispatchEvent(new CustomEvent('docket-choose', { detail: this.whereFor(e) }));
				}
				return;
		}
	}
}

/**
 * Keep the selected row in view by scrolling its list only (never the window or the panes), with a fixed margin of
 * one row above and below it. A fixed margin, not "the next row", keeps the selection at the same place on screen
 * step after step while the list moves under it by whatever lies between two rows (a group's title and gap
 * included), so nothing lurches, also through short groups. A row is shown below its group's title, which stays at the
 * top while its rows scroll; a group's first row shows the title in its place above it.
 */
export function revealInList(list: HTMLElement, el: HTMLElement): void {
	const r = el.getBoundingClientRect();
	// A row's height of room either side; a tall row (an outline from ~) keeps an ordinary row's worth, not its own.
	const margin = Math.min(r.height, 48);
	const group = el.closest<HTMLElement>('.docket-group, .docket-section-wrap');
	const first = group?.querySelector('.docket-option, [data-docket-item]') === el;
	const head = group?.querySelector<HTMLElement>(':scope > .docket-group-title, :scope > .docket-section-title');
	const top = (group && first ? group.getBoundingClientRect().top : r.top - (head?.offsetHeight ?? 0)) - margin;
	const bottom = r.bottom + margin;
	const box = list.getBoundingClientRect();
	let delta = 0;
	if (bottom > box.bottom) delta = bottom - box.bottom;
	if (top - delta < box.top) delta = top - box.top;
	// Going up with less than a row left above: go right to the top rather than stop just short of it.
	if (delta < 0 && list.scrollTop + delta < margin) delta = -list.scrollTop;
	if (delta) list.scrollTop += delta;
}
