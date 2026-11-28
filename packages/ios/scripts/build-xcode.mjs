/**
 * Builds the iOS app for the simulator (macOS with Xcode only): the page first (build.mjs), then the Xcode project.
 * `--test` also runs the XCTests on a simulator (OBITERISM_SIMULATOR names it; default "iPhone 17"). `--shots`
 * runs only the iPhone screenshots, into Obiterism/build/shots/ (compare them: npm run shots:ios).
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'darwin') {
	console.error('build:xcode needs macOS with Xcode. On this computer, `npm run build -w @quire/ios` builds the web part only.');
	process.exit(1);
}
const here = join(dirname(fileURLToPath(import.meta.url)), '..');
const project = join(here, 'Obiterism', 'Obiterism.xcodeproj');
if (!existsSync(project)) {
	console.error(`There is no Xcode project at ${project}.`);
	process.exit(1);
}
const run = (cmd, args, env = process.env) => {
	const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: here, env });
	if (r.status !== 0) process.exit(r.status ?? 1);
};
run(process.execPath, ['build.mjs']);
const shots = process.argv.includes('--shots');
const test = shots || process.argv.includes('--test');
const destination = test ? `platform=iOS Simulator,name=${process.env.OBITERISM_SIMULATOR ?? 'iPhone 17'}` : 'generic/platform=iOS Simulator';
run('xcodebuild', [
	test ? 'test' : 'build', '-project', project, '-scheme', 'Obiterism', '-configuration', 'Debug',
	'-destination', destination, '-derivedDataPath', join(here, 'Obiterism', 'build'), 'CODE_SIGNING_ALLOWED=NO', '-quiet',
	...(shots ? ['-only-testing:ObiterismTests/SmokeTests/testPhoneScreenshots'] : []),
], shots ? { ...process.env, TEST_RUNNER_OBITERISM_SHOTS: join(here, 'Obiterism', 'build', 'shots') } : process.env);
console.log(test ? 'The XCTests passed.' : `Built ${join(here, 'Obiterism', 'build', 'Build', 'Products', 'Debug-iphonesimulator', 'Obiterism.app')}`);
