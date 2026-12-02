/**
 * Installing the example homebase (built into dist/example-homebase) where the user can find it: a folder
 * "Obiterism example" in their Documents. A copy made earlier is opened again as it is, with the user's changes;
 * a folder of that name that is not the example is left alone and the next free name used. A "Caselore example",
 * "Docketeer example" or "Quire example" made before the app was renamed is opened again too.
 *
 * Kept free of Electron so it can be tested with plain Node.
 */
import { existsSync } from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';

export const EXAMPLE_NAME = 'Obiterism example';
/** The example's folder under the app's earlier names, newest first. */
export const LEGACY_EXAMPLE_NAMES = ['Caselore example', 'Docketeer example', 'Quire example'];
/** The file that marks a folder as Obiterism's example homebase. */
export const EXAMPLE_MARKER = path.join('.obiterism', 'example.json');
/** Earlier marker path, kept so existing example copies are recognised. */
export const LEGACY_EXAMPLE_MARKER = path.join('.quire', 'example.json');

const hasMarker = (dir: string) => existsSync(path.join(dir, EXAMPLE_MARKER)) || existsSync(path.join(dir, LEGACY_EXAMPLE_MARKER));

/** Copy the example from `source` into `parent` (unless a copy is there already); returns its folder. */
export async function installExample(source: string, parent: string): Promise<string> {
	if (!hasMarker(source)) throw new Error('The example homebase is missing from this installation');
	if (!hasMarker(path.join(parent, EXAMPLE_NAME))) {
		const legacy = LEGACY_EXAMPLE_NAMES.map((n) => path.join(parent, n)).find((d) => hasMarker(d));
		if (legacy) return legacy;
	}
	for (let n = 1; n <= 99; n++) {
		const dest = path.join(parent, n === 1 ? EXAMPLE_NAME : `${EXAMPLE_NAME} ${n}`);
		if (existsSync(dest)) {
			if (hasMarker(dest)) return dest;
			continue;
		}
		await fsp.mkdir(parent, { recursive: true });
		await fsp.cp(source, dest, { recursive: true, errorOnExist: true, force: false });
		return dest;
	}
	throw new Error(`Too many folders called "${EXAMPLE_NAME}"`);
}
