#!/usr/bin/env node
/*
 * Performance budgets with 10,000 notes: writes the generated homebase to a temporary folder, runs Obiterism
 * on it offscreen (--bench) and prints the timings. Run after a build: npm run bench
 * (OBITERISM_APP=<packaged app> times a packaged build instead of the source.)
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeFixture } from './fixture.mjs';

const count = Number(process.argv[2]) || 10000;
const root = mkdtempSync(join(tmpdir(), 'obiterism-bench-'));
const dir = join(root, 'Bench');
for (const n of makeFixture(count)) { mkdirSync(dirname(join(dir, n.path)), { recursive: true }); writeFileSync(join(dir, n.path), n.text); }
const appDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'packages', 'app');
// The Electron binary itself (the electron package's export is its path): npx is a .cmd script on Windows, which
// Node runs only through a shell.
// OBITERISM_APP=<path to a packaged Obiterism> times that instead, as installed (its app.asar), not the source.
const packaged = process.env.OBITERISM_APP;
const electron = packaged ?? createRequire(join(appDir, 'package.json'))('electron');
const args = [...(packaged ? [] : ['.']), '--bench', `--homebase=${dir}`];
const xvfb = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
const r = spawnSync(xvfb ? 'xvfb-run' : electron, xvfb ? ['-a', electron, ...args] : args, { cwd: appDir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
rmSync(root, { recursive: true, force: true });
const m = /OBITERISM_SMOKE (\{[\s\S]*\})/.exec(r.stdout ?? '');
if (!m) { console.error(r.error ?? '', r.stdout, r.stderr); process.exit(1); }
const report = JSON.parse(m[1]);
console.log(`Benchmark: ${count} notes`);
for (const c of report.checks ?? []) console.log(`${c.ok ? '✓' : '✗'} ${c.name}`);
// Where start-up went: the main process (ms after it started) and the page (ms after it began to load).
console.log('Start-up, main process:', JSON.stringify(report.startupMain ?? {}));
console.log('Start-up, page:', JSON.stringify(report.startup ?? {}));
process.exit(report.ok ? 0 : 1);
