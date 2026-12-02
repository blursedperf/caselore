import type { App } from './app';
import { Modal, type SettingTab } from './ui';

/** The settings dialog: core pages, then a page per plugin that has one. */
export class SettingsModal extends Modal {
	coreTabs: SettingTab[] = [];
	pluginTabs: SettingTab[] = [];
	private navEl: HTMLElement;
	private pageEl: HTMLElement;
	private current: SettingTab | null = null;
	private isOpen = false;
	private currentEl: HTMLElement;
	private searchEl: HTMLInputElement;
	private searching = false;

	constructor(app: App) {
		super(app);
		this.modalEl.addClass('mod-settings');
		this.modalEl.removeAttribute('aria-labelledby');
		this.modalEl.setAttr('aria-label', 'Settings');
		this.titleEl.detach();
		const bar = this.contentEl.createDiv({ cls: 'settings-titlebar' });
		bar.createSpan({ text: 'Settings ›' });
		this.currentEl = bar.createSpan({ cls: 'settings-titlebar-current' });
		const wrap = this.contentEl.createDiv({ cls: 'vertical-tabs-container' });
		const side = wrap.createDiv({ cls: 'vertical-tab-sidebar' });
		this.searchEl = side.createEl('input', { cls: 'settings-search', attr: { type: 'search', placeholder: 'Search settings…', spellcheck: 'false', 'aria-label': 'Search settings' } });
		this.searchEl.addEventListener('input', () => this.search(this.searchEl.value));
		this.searchEl.addEventListener('keydown', (e) => {
			if (e.key === 'Escape' && this.searchEl.value) { e.preventDefault(); e.stopPropagation(); this.searchEl.value = ''; this.search(''); }
		});
		this.navEl = side.createDiv({ cls: 'vertical-tab-header', attr: { role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': 'Settings sections' } });
		this.pageEl = wrap.createDiv({ cls: 'vertical-tab-content-container' });
	}

	addCoreTab(tab: SettingTab): void { this.coreTabs.push(tab); if (this.isOpen) this.renderNav(); }

	addSettingTab(tab: SettingTab): void {
		this.pluginTabs.push(tab);
		if (this.isOpen) this.renderNav();
	}

	removeSettingTab(tab: SettingTab): void {
		this.pluginTabs = this.pluginTabs.filter((t) => t !== tab);
		if (this.current === tab) { tab.hide(); this.current = null; if (this.isOpen) this.openTab(this.coreTabs[0]!); }
		if (this.isOpen) this.renderNav();
	}

	private renderNav() {
		this.navEl.empty();
		const group = (title: string, tabs: SettingTab[]) => {
			tabs = tabs.filter((t) => t.shown());
			if (!tabs.length) return;
			this.navEl.createDiv({ cls: 'vertical-tab-header-group-title', text: title });
			for (const t of tabs) {
				const active = t === this.current && !this.searching;
				const item = this.navEl.createDiv({ cls: 'vertical-tab-nav-item', text: t.name, attr: { role: 'tab', tabindex: '0', 'aria-selected': String(active) } });
				if (active) item.addClass('is-active');
				item.addEventListener('click', () => this.openTab(t));
				item.addEventListener('keydown', (e) => {
					if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.openTab(t); return; }
					if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
						e.preventDefault();
						const items = Array.from(this.navEl.querySelectorAll<HTMLElement>('.vertical-tab-nav-item'));
						const at = items.indexOf(item);
						if (at >= 0) items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
					}
				});
			}
		};
		group('Options', this.coreTabs);
		group('Plugin options', [...this.pluginTabs].sort((a, b) => a.name.localeCompare(b.name)));
	}

	/**
	 * Show the settings of every page whose name or description has all the words of `query`, grouped
	 * by page. The rows are the pages' own, so their controls work as usual.
	 */
	/**
	 * Every setting by page: its name and description, read by drawing each page off screen (as the
	 * settings search does). For the Docket's search. Empty while the dialog is open.
	 */
	listSettings(): { tabId: string; tabName: string; name: string; desc: string }[] {
		if (this.isOpen) return [];
		const out: { tabId: string; tabName: string; name: string; desc: string }[] = [];
		for (const tab of [...this.coreTabs, ...this.pluginTabs].filter((t) => t.shown())) {
			tab.containerEl.empty();
			try { tab.display(); } catch { console.error(`Settings page ${tab.name} failed`); continue; }
			for (const row of tab.containerEl.querySelectorAll<HTMLElement>('.setting-item:not(.setting-item-heading):not(.mod-buttons)')) {
				const name = row.querySelector('.setting-item-name')?.textContent?.trim() ?? '';
				if (name) out.push({ tabId: tab.id, tabName: tab.name, name, desc: row.querySelector('.setting-item-description')?.textContent?.trim() ?? '' });
			}
			try { tab.hide(); } catch { /* nothing to undo */ }
			tab.containerEl.empty();
		}
		return out;
	}

	search(query: string): void {
		const words = query.toLowerCase().split(/\s+/).filter(Boolean);
		if (words.length === 0) {
			if (this.searching) { this.searching = false; this.openTab(this.current ?? this.coreTabs[0]!); }
			return;
		}
		this.searching = true;
		if (this.searchEl.value !== query) this.searchEl.value = query;
		this.current?.hide();
		this.pageEl.empty();
		this.pageEl.scrollTop = 0;
		this.renderNav();
		this.currentEl.setText(`Search: ${query.trim()}`);
		const results = this.pageEl.createDiv({ cls: 'vertical-tab-content settings-search-results' });
		let found = 0;
		for (const tab of [...this.coreTabs, ...[...this.pluginTabs].sort((a, b) => a.name.localeCompare(b.name))].filter((t) => t.shown())) {
			tab.containerEl.empty();
			try { tab.display(); } catch (e) { console.error(`Settings page ${tab.name} failed`, e); continue; }
			const rows = [...tab.containerEl.querySelectorAll<HTMLElement>('.setting-item:not(.setting-item-heading):not(.mod-buttons)')].filter((row) => {
				const text = `${row.querySelector('.setting-item-name')?.textContent ?? ''} ${row.querySelector('.setting-item-description')?.textContent ?? ''}`.toLowerCase();
				return words.every((w) => text.includes(w));
			});
			if (rows.length === 0) continue;
			found += rows.length;
			const head = results.createDiv({ cls: 'setting-item setting-item-heading settings-search-group' });
			const name = head.createDiv({ cls: 'setting-item-info' }).createDiv({ cls: 'setting-item-name', text: tab.name, attr: { role: 'button', tabindex: '0' } });
			const openGroup = () => { this.searchEl.value = ''; this.searching = false; this.openTab(tab); };
			name.addEventListener('click', openGroup);
			name.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openGroup(); } });
			for (const row of rows) results.appendChild(row);
		}
		if (found === 0) results.createDiv({ cls: 'settings-search-empty', text: `No settings match "${query.trim()}".` });
	}

	openTab(tab: SettingTab): void {
		if (this.searching) { this.searching = false; this.searchEl.value = ''; }
		this.current?.hide();
		this.current = tab;
		this.pageEl.empty();
		this.pageEl.scrollTop = 0;
		this.pageEl.appendChild(tab.containerEl);
		tab.containerEl.empty();
		tab.display();
		this.currentEl.setText(tab.name);
		this.renderNav();
	}

	openTabById(id: string): void {
		const tab = [...this.coreTabs, ...this.pluginTabs].find((t) => t.id === id && t.shown());
		if (!this.isOpen) this.open();
		if (tab) this.openTab(tab);
	}

	override onOpen(): void {
		this.isOpen = true;
		this.searchEl.value = '';
		this.searching = false;
		this.renderNav();
		this.openTab(this.current?.shown() ? this.current : this.coreTabs[0]!);
	}

	override onClose(): void {
		this.isOpen = false;
		this.current?.hide();
	}
}
