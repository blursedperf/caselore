#!/usr/bin/env node
/*
 * Set Obiterism's version everywhere it is written, for a release or a beta:
 *
 *   node scripts/set-version.mjs 0.27.0          a release
 *   node scripts/set-version.mjs 0.27.0-beta.1   a beta (its tag, v0.27.0-beta.1, makes a GitHub pre-release)
 *
 * The package.json files (root, api, app, ios) and package-lock.json, apiVersion in packages/api/src/index.ts, and
 * the iOS project's MARKETING_VERSION, which Apple allows only digits and dots in: a beta's is its release number,
 * and its build number (CURRENT_PROJECT_VERSION, the app's CFBundleVersion), new and higher for every version:
 * 0.26.10 → 261099, 0.27.0-beta.2 → 270002 (a beta's is below its release's). iCloud reads the app's iCloud Drive
 * folder (its NSUbiquitousContainers settings: public, named Obiterism, with the app's icon) only when the build
 * number changes, and TestFlight takes each upload only with a higher one.
 * It changes nothing else (the changelog and CLAUDE.md are edited by hand) and prints what it changed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const next = process.argv[2];
if (!next || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/.test(next)) {
	console.error('Usage: node scripts/set-version.mjs <version>, eg 0.27.0 or 0.27.0-beta.1');
	process.exit(1);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const current = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const appleVersion = next.split('-')[0];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Replace `from` with `to` in a file, `count` times exactly (or any number when count is undefined). */
function edit(rel, from, to, count) {
	const file = join(root, rel);
	const text = readFileSync(file, 'utf8');
	const re = new RegExp(from, 'g');
	const found = text.match(re)?.length ?? 0;
	if (found === 0 || (count !== undefined && found !== count)) {
		console.error(`${rel}: expected ${count ?? 'some'} of ${from}, found ${found}`);
		process.exit(1);
	}
	writeFileSync(file, text.replace(re, to));
	console.log(`${rel}: ${found} changed`);
}

const pkg = `"version": "${esc(current)}"`;
for (const rel of ['package.json', 'packages/api/package.json', 'packages/app/package.json', 'packages/ios/package.json']) {
	edit(rel, pkg, `"version": "${next}"`, 1);
}
// The root and the three workspaces' entries in the lock file.
edit('package-lock.json', pkg, `"version": "${next}"`);
edit('packages/api/src/index.ts', `apiVersion = '${esc(current)}'`, `apiVersion = '${next}'`, 1);
edit('packages/ios/Obiterism/Obiterism.xcodeproj/project.pbxproj', `MARKETING_VERSION = ${esc(current.split('-')[0])};`, `MARKETING_VERSION = ${appleVersion};`, 2);
const [major, minor, patch] = appleVersion.split('.').map(Number);
const betaNumber = next.includes('-') ? Math.min(98, Number(/(\d+)$/.exec(next)?.[1] ?? 0)) : 99;
const build = major * 1_000_000 + minor * 10_000 + patch * 100 + betaNumber;
edit('packages/ios/Obiterism/Obiterism.xcodeproj/project.pbxproj', 'CURRENT_PROJECT_VERSION = \\d+;', `CURRENT_PROJECT_VERSION = ${build};`, 2);
console.log(`iOS build number: ${build}`);
console.log(`${current} → ${next}${appleVersion !== next ? ` (iOS ${appleVersion})` : ''}`);
