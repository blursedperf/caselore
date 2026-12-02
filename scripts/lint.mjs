#!/usr/bin/env node
/*
 * Static code-hygiene lint for Obiterism sources and scripts (zero external dependencies):
 *   - Node built-in imports must use the explicit `node:` prefix
 *   - No `debugger;` statements in committed code
 *   - No unsafe DOM HTML writes (`innerHTML =`, `outerHTML =`, `insertAdjacentHTML`, `document.write`)
 *   - No `eval()` or `new Function()`
 *   - No stray `console.log()` in runtime source files (use `console.warn`/`console.error` or remove)
 *
 *   node scripts/lint.mjs
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIRS = new Set(['node_modules', 'dist', 'release', 'Resources', '.vitepress']);
const NODE_BUILTINS = new Set([
	'assert', 'buffer', 'child_process', 'crypto', 'events', 'fs', 'fs/promises',
	'http', 'https', 'module', 'net', 'os', 'path', 'process', 'readline',
	'stream', 'tls', 'url', 'util', 'worker_threads', 'zlib',
]);

function walk(dir) {
	const out = [];
	for (const entry of readdirSync(dir)) {
		if (SKIP_DIRS.has(entry)) continue;
		const full = join(dir, entry);
		const st = statSync(full);
		if (st.isDirectory()) out.push(...walk(full));
		else if (/\.(?:ts|mjs)$/.test(entry)) out.push(full);
	}
	return out;
}

/** Strip block/line comments while keeping line numbers intact. */
function stripComments(src) {
	return src.replace(/\/\*[\s\S]*?\*\/|(?<![:\\])\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, ' '));
}

const files = [
	...walk(join(ROOT, 'packages')),
	...walk(join(ROOT, 'plugins')),
	...walk(join(ROOT, 'scripts')),
];

const problems = [];
for (const file of files) {
	const rel = relative(ROOT, file).replaceAll('\\', '/');
	const isTestOrTool =
		rel.includes('/test/') ||
		rel.endsWith('.test.ts') ||
		rel.endsWith('/smoke.ts') ||
		rel.startsWith('scripts/') ||
		rel.includes('/scripts/') ||
		rel.endsWith('build.mjs') ||
		rel.endsWith('build-xcode.mjs') ||
		rel.endsWith('esbuild.config.mjs');
	const isAuditScript = rel.endsWith('offline-audit.mjs') || rel === 'scripts/lint.mjs';

	const lines = stripComments(readFileSync(file, 'utf8')).split('\n');
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const at = `${rel}:${i + 1}`;

		// Explicit `node:` prefix for Node built-in imports.
		const imp = /\bfrom\s+['"]([^'"]+)['"]/.exec(line);
		if (imp && NODE_BUILTINS.has(imp[1])) {
			problems.push(`${at} use 'node:${imp[1]}' instead of '${imp[1]}'`);
		}

		if (isAuditScript) continue;

		if (/\bdebugger\b/.test(line)) {
			problems.push(`${at} unexpected debugger statement`);
		}
		if (!isTestOrTool && /\.(?:innerHTML|outerHTML)\s*[+]?=|\binsertAdjacentHTML\s*\(|\bdocument\.write\s*\(/.test(line)) {
			problems.push(`${at} unsafe DOM HTML write (build DOM nodes instead)`);
		}
		if (!isTestOrTool && /\b(?:eval\s*\(|new\s+Function\s*\()/.test(line)) {
			problems.push(`${at} dynamic code evaluation is disallowed`);
		}
		// Allow only the structured smoke-harness output line in Electron main.ts.
		if (!isTestOrTool && /\bconsole\.log\s*\(/.test(line) && !line.includes('OBITERISM_SMOKE')) {
			problems.push(`${at} stray console.log() in runtime source`);
		}
	}
}

if (problems.length) {
	console.error(`Code lint: ${problems.length} issue(s) found:`);
	for (const p of problems) console.error(`  ${p}`);
	process.exit(1);
}
console.log(`Code lint passed (${files.length} files checked).`);
