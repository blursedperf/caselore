/**
 * The iPhone and iPad app's own iCloud folder ("iCloud Drive › Obiterism"), as it syncs to a Mac: homebases made on
 * the iPhone or iPad are found there and listed with the recent ones, and a new homebase is offered there first.
 * macOS keeps the folder in sync; Obiterism only reads and writes files in it. Not on other systems, nor in the Mac
 * App Store build (its sandbox reaches only the folders the user chooses).
 */
import { readdirSync, statSync, existsSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/** The folder the iOS app's container syncs to on a Mac (its Documents), or null when there is none. */
export function cloudHomebasesFolder(platform = process.platform, home = os.homedir()): string | null {
	if (platform !== 'darwin') return null;
	const folder = path.join(home, 'Library', 'Mobile Documents', 'iCloud~io~github~blursedperf~obiterism', 'Documents');
	return existsSync(folder) ? folder : null;
}

/** The homebases in that folder: its folders, not hidden ones, by name. */
export function cloudHomebases(folder: string | null): { path: string; name: string }[] {
	if (!folder) return [];
	try {
		return readdirSync(folder)
			.filter((n) => !n.startsWith('.'))
			.map((n) => ({ path: path.join(folder, n), name: n }))
			.filter((h) => { try { return statSync(h.path).isDirectory(); } catch { return false; } })
			.sort((a, b) => a.name.localeCompare(b.name));
	} catch {
		return [];
	}
}
