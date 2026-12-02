/**
 * The homebase's subject/topic tags (see subjects-model.ts), loaded once from `.obiterism/subjects.json`
 * (migrating legacy `units.json` if present), saved on every change, and kept right when folders are renamed,
 * moved or deleted. Changes fire `subjects-changed` (and legacy `units-changed`) on the workspace.
 */
import { type App, TFolder } from '@obiterism/api';
import { type UnitKind, type UnitTagMap, deleteUnitTags, parseUnitTags, renameUnitTags } from './subjects-model';

export class SubjectsStore {
	tags: UnitTagMap = {};
	loaded = false;

	constructor(private app: App) {
		app.vault.on('rename', (file, oldPath: string) => {
			if (!(file instanceof TFolder) || !Object.keys(this.tags).some((p) => p === oldPath || p.startsWith(`${oldPath}/`))) return;
			void this.replace(renameUnitTags(this.tags, oldPath, file.path));
		});
		app.vault.on('delete', (file) => {
			if (!(file instanceof TFolder) || !Object.keys(this.tags).some((p) => p === file.path || p.startsWith(`${file.path}/`))) return;
			void this.replace(deleteUnitTags(this.tags, file.path));
		});
	}

	private get path(): string { return `${this.app.vault.configDir}/subjects.json`; }
	private get legacyPath(): string { return `${this.app.vault.configDir}/units.json`; }

	async load(): Promise<void> {
		try {
			const adapter = this.app.vault.adapter;
			if (await adapter.exists(this.path)) {
				this.tags = parseUnitTags(await adapter.read(this.path));
			} else if (await adapter.exists(this.legacyPath)) {
				this.tags = parseUnitTags(await adapter.read(this.legacyPath));
				await adapter.write(this.path, JSON.stringify(this.tags, null, '\t')).catch(() => undefined);
			} else {
				this.tags = {};
			}
		} catch {
			this.tags = {};
		}
		this.loaded = true;
		this.app.workspace.trigger('subjects-changed');
		this.app.workspace.trigger('units-changed');
	}

	kind(path: string): UnitKind | null { return this.tags[path] ?? null; }
	get isEmpty(): boolean { return Object.keys(this.tags).length === 0; }

	/** Tag a folder as a subject or topic, or (null) take it out of Subjects. */
	async set(path: string, kind: UnitKind | null): Promise<void> {
		const next = { ...this.tags };
		if (kind) next[path] = kind;
		else delete next[path];
		await this.replace(next);
	}

	async replace(tags: UnitTagMap): Promise<void> {
		this.tags = Object.fromEntries(Object.entries(tags).sort(([a], [b]) => a.localeCompare(b)));
		await this.app.vault.adapter.write(this.path, JSON.stringify(this.tags, null, '\t'));
		this.app.workspace.trigger('subjects-changed');
		this.app.workspace.trigger('units-changed');
	}
}

const stores = new WeakMap<App, SubjectsStore>();

/** The homebase's subject/topic tags (made, and loading, on first use). */
export function subjectsStore(app: App): SubjectsStore {
	let s = stores.get(app);
	if (!s) {
		s = new SubjectsStore(app);
		stores.set(app, s);
		void s.load();
	}
	return s;
}
