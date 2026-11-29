import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cloudHomebases, cloudHomebasesFolder } from '../src/main/icloud';

describe('the iPhone app\'s iCloud folder on a Mac', () => {
	const homes: string[] = [];
	afterEach(() => { for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true }); });
	const home = () => { const h = mkdtempSync(path.join(os.tmpdir(), 'home-')); homes.push(h); return h; };
	const folderIn = (h: string) => path.join(h, 'Library', 'Mobile Documents', 'iCloud~io~github~blursedperf~obiterism', 'Documents');

	it('is found on macOS only, and only when iCloud has made it', () => {
		const h = home();
		expect(cloudHomebasesFolder('darwin', h)).toBeNull();
		mkdirSync(folderIn(h), { recursive: true });
		expect(cloudHomebasesFolder('darwin', h)).toBe(folderIn(h));
		expect(cloudHomebasesFolder('linux', h)).toBeNull();
	});

	it('lists its folders as homebases, not files or hidden folders', () => {
		const f = folderIn(home());
		mkdirSync(path.join(f, 'Torts'), { recursive: true });
		mkdirSync(path.join(f, 'Contracts'));
		mkdirSync(path.join(f, '.Trash'));
		writeFileSync(path.join(f, 'loose.md'), '');
		expect(cloudHomebases(f).map((h) => h.name)).toEqual(['Contracts', 'Torts']);
		expect(cloudHomebases(null)).toEqual([]);
	});
});
