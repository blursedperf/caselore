/**
 * The app was called Quire, then Docketeer, then Caselore, before it was renamed Obiterism. Electron names its
 * user-data folder after the app, so the app-wide settings (recent homebases, the last one open, app-wide hotkeys) are copied
 * across from the newest old folder that has them, on the first launch after the rename. Old folders are left
 * as they were.
 *
 * Kept free of Electron so it can be tested with plain Node.
 */
import { existsSync } from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';

/** The user-data folder's earlier names, newest first. */
export const LEGACY_APP_NAMES = ['Caselore', 'Docketeer', 'Quire'];
/** The app-wide settings file in the user-data folder. */
export const CONFIG_NAME = 'obiterism.json';
/** Earlier name of the settings file (migrated on first launch). */
export const LEGACY_CONFIG_NAME = 'quire.json';

/**
 * Copy the settings into `newDir/obiterism.json` from `newDir/quire.json` or the first of `oldDirs` that has
 * settings, when `newDir/obiterism.json` is absent; returns whether it copied.
 */
export async function migrateUserData(oldDirs: string[], newDir: string): Promise<boolean> {
	const to = path.join(newDir, CONFIG_NAME);
	if (existsSync(to)) return false;
	const sameDirLegacy = path.join(newDir, LEGACY_CONFIG_NAME);
	if (existsSync(sameDirLegacy)) {
		await fsp.copyFile(sameDirLegacy, to, fsp.constants.COPYFILE_EXCL);
		return true;
	}
	for (const d of oldDirs) {
		if (path.resolve(d) === path.resolve(newDir)) continue;
		const src = [CONFIG_NAME, LEGACY_CONFIG_NAME].map((n) => path.join(d, n)).find((p) => existsSync(p));
		if (!src) continue;
		await fsp.mkdir(newDir, { recursive: true });
		await fsp.copyFile(src, to, fsp.constants.COPYFILE_EXCL);
		return true;
	}
	return false;
}
