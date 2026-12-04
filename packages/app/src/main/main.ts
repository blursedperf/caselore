/**
 * Obiterism main process: windows, homebase file access (refused outside the homebase), file watching, and the
 * offline guarantees — every network request is cancelled, navigation and new windows are refused, and
 * no permission is ever granted.
 */
import { BrowserWindow, app, dialog, ipcMain, powerMonitor, protocol, session, shell, clipboard, type WebContents } from 'electron';
import { existsSync, watch, type FSWatcher } from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { serveVaultFile, vaultType } from './homebase-files';
import { type Bookmarks, IN_SANDBOX, forgetBookmark, regainAccess, rememberBookmark } from './sandbox';
import { installExample } from './example';
import { cloudHomebases, cloudHomebasesFolder } from './icloud';
import { CONFIG_NAME, LEGACY_APP_NAMES, migrateUserData } from './user-data';
import { checkLaunch, type LaunchCheck } from './upgrade';
import { applyHomebaseLayout } from './homebase-layout';
import { fontsOnce } from './fonts';

const APP_DIR = __dirname; // dist/
const RENDERER_DIR = path.join(APP_DIR, 'renderer');
const BUILTIN_PLUGINS = path.join(APP_DIR, 'plugins');
const SHOTS = process.argv.includes('--shots');
const BENCH = process.argv.includes('--bench');
const SMOKE = process.argv.includes('--smoke') || SHOTS || BENCH;
/**
 * Run from source (npm start, the smoke runs), Obiterism keeps its settings in a folder of its own ("Obiterism Dev"),
 * so trying a change never touches the installed app's: its recent homebases, hotkeys, and the version What's new
 * counts from. Installed copies use the usual folder.
 */
const FROM_SOURCE = !app.isPackaged;
if (FROM_SOURCE) app.setPath('userData', path.join(app.getPath('appData'), `${app.getName()} Dev`));
const ALLOWED_SCHEMES = ['obiterism:', 'devtools:', 'data:', 'blob:', 'chrome-extension:'];

// -------------------------------------------------------------------------------------------------
// Offline: switch off Chromium's background traffic before anything starts.

for (const sw of [
	'disable-background-networking', 'disable-component-update', 'disable-domain-reliability', 'disable-sync',
	'no-pings', 'disable-breakpad', 'disable-client-side-phishing-detection', 'disable-default-apps',
	'metrics-recording-only', 'no-default-browser-check', 'dns-prefetch-disable',
]) app.commandLine.appendSwitch(sw);
app.commandLine.appendSwitch('disable-features', 'AutofillServerCommunication,MediaRouter,OptimizationHints,Translate,InterestFeedContentSuggestions,CertificateTransparencyComponentUpdater,NetworkTimeServiceQuerying');
// Proxy auto-detection would otherwise probe the network.
app.commandLine.appendSwitch('no-proxy-server');
if (SMOKE) app.commandLine.appendSwitch('ozone-platform', 'headless');

protocol.registerSchemesAsPrivileged([
	{ scheme: 'obiterism', privileges: { standard: true, secure: true, supportFetchAPI: false, corsEnabled: false, stream: true, codeCache: true } },
]);

// -------------------------------------------------------------------------------------------------
// App settings (outside any vault): recent vaults.

interface Recent { path: string; name: string; time: number; }
interface MainConfig { recent: Recent[]; last: string | null; bookmarks?: Bookmarks; [key: string]: unknown; }

/** Height of the top bar when the title bar is hidden: room for the window buttons. */
const TITLE_BAR_HEIGHT = 32;

const configFile = () => path.join(app.getPath('userData'), CONFIG_NAME);
let config: MainConfig = { recent: [], last: null };
/** The settings file as it was when a test run started: the run must leave it as it was. */
let configAtStart: string | null = null;
/** What this launch is (a new version, an older one…); null in test runs, which never touch the settings. */
let launch: LaunchCheck | null = null;
/** When each start-up step in this process ended, in ms after the process started (reported by test runs). */
const startupMain: Record<string, number> = {};
const startupStep = (step: string) => { startupMain[step] ??= Math.round(performance.now()); };

async function loadConfig() {
	try { config = { recent: [], last: null, ...JSON.parse(await fsp.readFile(configFile(), 'utf8')) }; } catch { /* first run */ }
}

let configSaveQueue: Promise<void> = Promise.resolve();

async function saveConfig() {
	const data = JSON.stringify(config, null, '\t');
	const next = configSaveQueue.then(() => atomicWrite(configFile(), data).then(() => undefined));
	configSaveQueue = next.catch(() => undefined);
	await next;
}

// -------------------------------------------------------------------------------------------------
// The vault: every path from the renderer is relative to it, and checked.

let vaultRoot: string | null = null;
let vaultReal: string | null = null;
let watcher: FSWatcher | null = null;
let watcherTimer: NodeJS.Timeout | null = null;
let win: BrowserWindow | null = null;

function inside(root: string, p: string): boolean {
	return p === root || p.startsWith(root + path.sep);
}

/** Absolute path of a vault path, refused if it leaves the vault (also through symlinks). */
async function resolvePath(rel: unknown): Promise<string> {
	if (!vaultRoot || !vaultReal) throw new Error('No vault is open');
	if (typeof rel !== 'string' || rel.includes('\0')) throw new Error('Invalid path');
	const abs = path.resolve(vaultRoot, rel.replace(/^[/\\]+/, ''));
	if (!inside(vaultRoot, abs)) throw new Error(`Path outside the homebase: ${rel}`);
	// The nearest existing ancestor must really be inside the vault.
	let probe = abs;
	while (!existsSync(probe) && probe !== vaultRoot) probe = path.dirname(probe);
	const real = await fsp.realpath(probe);
	if (!inside(vaultReal, real)) throw new Error(`Path outside the homebase: ${rel}`);
	return abs;
}

function toRel(abs: string): string {
	return path.relative(vaultRoot!, abs).split(path.sep).join('/');
}

interface Stat { type: 'file' | 'folder'; size: number; mtime: number; ctime: number; }

async function statOf(abs: string): Promise<Stat | null> {
	try {
		const s = await fsp.stat(abs);
		return { type: s.isDirectory() ? 'folder' : 'file', size: s.size, mtime: Math.round(s.mtimeMs), ctime: Math.round(s.birthtimeMs || s.ctimeMs) };
	} catch {
		return null;
	}
}

async function tree(absDir: string, out: (Stat & { path: string })[] = []): Promise<(Stat & { path: string })[]> {
	let entries;
	try { entries = await fsp.readdir(absDir, { withFileTypes: true }); } catch { return out; }
	for (const e of entries) {
		if (e.name.startsWith('.') || e.isSymbolicLink()) continue;
		const abs = path.join(absDir, e.name);
		const st = await statOf(abs);
		if (!st) continue;
		out.push({ path: toRel(abs), ...st });
		if (st.type === 'folder') await tree(abs, out);
	}
	return out;
}

let writeCount = 0;

async function atomicWrite(abs: string, data: string | Buffer, append = false) {
	await fsp.mkdir(path.dirname(abs), { recursive: true });
	if (append) {
		await fsp.appendFile(abs, data);
	} else {
		// A temporary name of its own per write: two saves of the same file at once (two settings changed
		// together) must not share one, or the second rename finds it gone. The last write wins, whole.
		const tmp = path.join(path.dirname(abs), `.${path.basename(abs)}.${process.pid}.${++writeCount}.obiterism-tmp`);
		try {
			await fsp.writeFile(tmp, data);
			await fsp.rename(tmp, abs);
		} catch (e) {
			await fsp.rm(tmp, { force: true }).catch(() => undefined);
			throw e;
		}
	}
	return (await statOf(abs))!;
}

function startWatching() {
	if (watcherTimer) { clearTimeout(watcherTimer); watcherTimer = null; }
	watcher?.close();
	watcher = null;
	if (!vaultRoot) return;
	const root = vaultRoot;
	const pending = new Set<string>();
	const flush = async () => {
		watcherTimer = null;
		if (root !== vaultRoot) return;
		const paths = [...pending];
		pending.clear();
		const events = [];
		for (const rel of paths) events.push({ path: rel, stat: await statOf(path.join(root, rel)) });
		if (root !== vaultRoot) return;
		if (events.length && win && !win.isDestroyed()) win.webContents.send('fs:events', events);
	};
	try {
		watcher = watch(root, { recursive: true }, (_type, filename) => {
			if (!filename) return;
			const rel = filename.toString().split(path.sep).join('/');
			if (rel.split('/').some((s) => s.startsWith('.'))) return;
			pending.add(rel);
			if (!watcherTimer) watcherTimer = setTimeout(() => { void flush(); }, 150);
		});
		watcher.on('error', (e) => console.error('Watcher error', e));
	} catch (e) {
		console.error('Could not watch the homebase', e);
	}
}

async function migrateHomebaseConfig(root: string): Promise<void> {
	const oldDir = path.join(root, '.quire');
	const newDir = path.join(root, '.obiterism');
	if (!existsSync(newDir) && existsSync(oldDir)) {
		await fsp.rename(oldDir, newDir).catch(() => undefined);
	}
	const oldSubjects = path.join(newDir, 'units.json');
	const newSubjects = path.join(newDir, 'subjects.json');
	if (!existsSync(newSubjects) && existsSync(oldSubjects)) {
		await fsp.rename(oldSubjects, newSubjects).catch(() => undefined);
	}
}

async function setVault(p: string | null) {
	// The Mac App Store build reaches a homebase only through its bookmark.
	if (p && !regainAccess(config.bookmarks ??= {}, path.resolve(p))) p = null;
	if (p && !(await statOf(p))?.type) p = null;
	vaultRoot = p ? path.resolve(p) : null;
	vaultReal = vaultRoot ? await fsp.realpath(vaultRoot) : null;
	if (vaultRoot) {
		await migrateHomebaseConfig(vaultRoot);
		config.last = vaultRoot;
		config.recent = [{ path: vaultRoot, name: path.basename(vaultRoot), time: Date.now() }, ...config.recent.filter((r) => r.path !== vaultRoot)].slice(0, 12);
		if (!SMOKE) await saveConfig();
	}
	startWatching();
}

// -------------------------------------------------------------------------------------------------
// IPC

function handle(channel: string, fn: (...args: any[]) => unknown) {
	ipcMain.handle(channel, async (event, ...args) => {
		if (!win || event.sender !== win.webContents) throw new Error('Unknown sender');
		return fn(...args);
	});
}

function registerIpc() {
	ipcMain.on('host:info', (e) => {
		e.returnValue = {
			platform: process.platform,
			appVersion: app.getVersion(),
			vault: vaultRoot ? { path: vaultRoot, name: path.basename(vaultRoot) } : null,
			isSmoke: SMOKE,
			isShots: SHOTS,
			isBench: BENCH,
			frameless: config.windowFrame !== 'native' && !SMOKE,
			launch: launch && (launch.kind === 'upgrade' || launch.kind === 'downgrade') ? { kind: launch.kind, from: launch.from, backup: launch.backup } : null,
		};
	});
	// The colours of the window buttons drawn over the top bar (Windows and Linux), following the theme.
	handle('app:titleBarColors', (c: { color: string; symbol: string }) => {
		if (!win || process.platform === 'darwin' || config.windowFrame === 'native' || SMOKE) return;
		try { win.setTitleBarOverlay({ color: c.color, symbolColor: c.symbol, height: TITLE_BAR_HEIGHT - 1 }); } catch { /* no overlay */ }
	});
	// Restart Obiterism (for settings read when the window is made).
	handle('app:relaunch', () => { if (SMOKE) return; app.relaunch(); app.exit(0); });
	handle('fs:tree', async (rel: string) => tree(await resolvePath(rel)));
	handle('fs:stat', async (rel: string) => statOf(await resolvePath(rel)));
	handle('fs:exists', async (rel: string) => existsSync(await resolvePath(rel)));
	handle('fs:read', async (rel: string) => fsp.readFile(await resolvePath(rel), 'utf8'));
	handle('fs:readBinary', async (rel: string) => new Uint8Array(await fsp.readFile(await resolvePath(rel))));
	handle('fs:write', async (rel: string, data: string) => atomicWrite(await resolvePath(rel), String(data)));
	handle('fs:writeBinary', async (rel: string, data: Uint8Array) => atomicWrite(await resolvePath(rel), Buffer.from(data)));
	handle('fs:append', async (rel: string, data: string) => atomicWrite(await resolvePath(rel), String(data), true));
	handle('fs:mkdir', async (rel: string) => { await fsp.mkdir(await resolvePath(rel), { recursive: true }); });
	handle('fs:list', async (rel: string) => {
		const abs = await resolvePath(rel);
		const files: string[] = [];
		const folders: string[] = [];
		for (const e of await fsp.readdir(abs, { withFileTypes: true })) {
			const r = toRel(path.join(abs, e.name));
			(e.isDirectory() ? folders : files).push(r);
		}
		return { files, folders };
	});
	handle('fs:remove', async (rel: string) => { await fsp.unlink(await resolvePath(rel)); });
	handle('fs:rmdir', async (rel: string, recursive: boolean) => {
		const abs = await resolvePath(rel);
		if (abs === vaultRoot) throw new Error('Cannot remove the homebase');
		await fsp.rm(abs, { recursive: !!recursive });
	});
	handle('fs:rename', async (from: string, to: string) => {
		const a = await resolvePath(from);
		const b = await resolvePath(to);
		await fsp.mkdir(path.dirname(b), { recursive: true });
		await fsp.rename(a, b);
	});
	handle('fs:copy', async (from: string, to: string) => {
		const b = await resolvePath(to);
		await fsp.mkdir(path.dirname(b), { recursive: true });
		await fsp.copyFile(await resolvePath(from), b);
	});
	handle('fs:trash', async (rel: string) => {
		const abs = await resolvePath(rel);
		if (abs === vaultRoot) throw new Error('Cannot remove the homebase');
		try { await shell.trashItem(abs); return true; } catch { return false; }
	});

	handle('plugins:list', async () => {
		const out: unknown[] = [];
		const scan = async (dir: string, source: 'builtin' | 'vault') => {
			let names: string[] = [];
			try { names = await fsp.readdir(dir); } catch { return; }
			for (const name of names) {
				const d = path.join(dir, name);
				try {
					const manifest = JSON.parse(await fsp.readFile(path.join(d, 'manifest.json'), 'utf8'));
					if (!existsSync(path.join(d, 'main.js')) || typeof manifest.id !== 'string') continue;
					if (out.some((p) => (p as { manifest: { id: string } }).manifest.id === manifest.id)) continue;
					out.push({ manifest, source, hasStyles: existsSync(path.join(d, 'styles.css')) });
				} catch { /* not a plugin */ }
			}
		};
		await scan(BUILTIN_PLUGINS, 'builtin');
		if (vaultRoot) {
			await scan(path.join(vaultRoot, '.obiterism', 'plugins'), 'vault');
			await scan(path.join(vaultRoot, '.quire', 'plugins'), 'vault');
		}
		return out;
	});

	handle('app:getConfig', () => config);
	// Test runs (smoke, screenshots, benchmark) change settings in memory only: never the user's own file.
	handle('app:setConfig', async (patch: Record<string, unknown>) => { Object.assign(config, patch); if (!SMOKE) await saveConfig(); });
	// Recent homebases, newest first; a folder that has gone is listed as missing so it can be removed.
	// Recent homebases, then any in the iPhone app's iCloud folder that are not among them yet (made on the iPhone).
	handle('app:recent', () => {
		const recent = config.recent.map((r) => ({ ...r, missing: !existsSync(r.path), current: r.path === vaultRoot }));
		const known = new Set(config.recent.map((r) => path.resolve(r.path)));
		const fromCloud = IN_SANDBOX ? [] : cloudHomebases(cloudHomebasesFolder())
			.filter((h) => !known.has(path.resolve(h.path)))
			.map((h) => ({ path: h.path, name: h.name, time: 0, missing: false, current: h.path === vaultRoot, cloud: true }));
		return [...recent, ...fromCloud];
	});
	handle('app:forgetVault', async (p: string) => {
		config.recent = config.recent.filter((r) => r.path !== p);
		forgetBookmark(config.bookmarks ??= {}, p);
		if (config.last === p) config.last = vaultRoot;
		if (!SMOKE) await saveConfig();
	});
	// The example homebase: copied into Documents the first time, opened as it is after that.
	handle('app:openExample', async () => {
		const dest = await installExample(path.join(APP_DIR, 'example-homebase'), app.getPath('documents'));
		await openVaultAndReload(dest);
		return dest;
	});
	handle('app:chooseVault', async (create: boolean, layout?: unknown) => {
		// A new homebase: in the iPhone app's iCloud folder first, when there is one, so it is on the iPhone and iPad too.
		const cloud = create && !IN_SANDBOX ? cloudHomebasesFolder() : null;
		const r = await dialog.showOpenDialog(win!, { title: create ? 'Create a homebase in a folder' : 'Open a folder as a homebase', properties: ['openDirectory', 'createDirectory'], securityScopedBookmarks: IN_SANDBOX, ...(cloud ? { defaultPath: cloud } : {}) });
		const p = r.filePaths[0];
		if (r.canceled || !p) return false;
		rememberBookmark(config.bookmarks ??= {}, path.resolve(p), r.bookmarks?.[0]);
		// A new homebase starts with the layout chosen (Generic or a template writes its panels; Legal is the panels as they come).
		if (create && (layout === 'generic' || (!!layout && typeof layout === 'object'))) await applyHomebaseLayout(p, layout as Parameters<typeof applyHomebaseLayout>[1]);
		await openVaultAndReload(p);
		return true;
	});
	handle('app:openVault', async (p: string) => {
		if (!regainAccess(config.bookmarks ??= {}, path.resolve(p)) || !(await statOf(p))) return false;
		await openVaultAndReload(p);
		return true;
	});
	handle('app:showItemInFolder', async (rel: string) => { shell.showItemInFolder(await resolvePath(rel)); });
	handle('clipboard:writeText', (text: string) => { clipboard.writeText(String(text)); });
	handle('clipboard:readText', () => clipboard.readText());
	// Fonts and character maps the PDF viewer ships (pdf.js asks for them by name; nothing else is read).
	handle('pdf:asset', async (kind: string, name: string) => {
		if (!['standard_fonts', 'cmaps'].includes(kind) || typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) throw new Error('Not a PDF asset');
		return new Uint8Array(await fsp.readFile(path.join(APP_DIR, 'pdfjs', kind, name)));
	});
	// Spelling dictionaries shipped with the app (read on demand; only these languages).
	handle('spell:dictionary', async (lang: string) => {
		if (!['en-AU', 'en-GB', 'en-US'].includes(lang)) return null;
		const dir = path.join(APP_DIR, 'dictionaries', lang);
		try {
			return { aff: await fsp.readFile(path.join(dir, 'index.aff'), 'utf8'), dic: await fsp.readFile(path.join(dir, 'index.dic'), 'utf8') };
		} catch {
			return null;
		}
	});
	// The fonts installed on this computer (read from the font folders once), for the font settings.
	handle('app:fonts', () => fontsOnce());
	// Export to PDF: the renderer gives a whole HTML page (the note drawn for print); a hidden window that runs no
	// scripts lays it out and prints it. Its pictures and fonts come from obiterism:// like the app's; nothing else loads.
	handle('app:printToPdf', async (html: string, options?: { landscape?: boolean; pageSize?: string }) => {
		if (typeof html !== 'string' || html.length > 50_000_000) throw new Error('Nothing to print');
		const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
		printPages.set(id, html);
		const page = new BrowserWindow({
			show: false, width: 900, height: 1200,
			webPreferences: { sandbox: true, contextIsolation: true, javascript: false, nodeIntegration: false, spellcheck: false },
		});
		try {
			page.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
			page.webContents.on('will-navigate', (e) => e.preventDefault());
			await page.loadURL(`obiterism://app/print/${id}.html`);
			const size = ['A4', 'Letter', 'Legal', 'A3', 'A5'].includes(String(options?.pageSize)) ? String(options!.pageSize) : 'A4';
			const pdf = await page.webContents.printToPDF({
				pageSize: size as 'A4', landscape: !!options?.landscape, printBackground: true, preferCSSPageSize: true,
				margins: { top: 0.75, bottom: 0.75, left: 0.8, right: 0.8 },
				displayHeaderFooter: true, headerTemplate: '<span></span>',
				footerTemplate: '<div style="width:100%;font-size:8px;color:#666;text-align:center;font-family:sans-serif"><span class="pageNumber"></span></div>',
			});
			return new Uint8Array(pdf);
		} finally {
			printPages.delete(id);
			page.destroy();
		}
	});
	handle('app:notices', () => fsp.readFile(path.join(APP_DIR, 'THIRD_PARTY_NOTICES.txt'), 'utf8').catch(() => ''));
	ipcMain.on('smoke:report', (_e, report) => { void finishSmoke(report); });
	// Screenshot mode: the renderer asks for a capture of the window as it is now.
	ipcMain.handle('smoke:capture', async (_e, name: string) => {
		if (!SMOKE || !win || !/^[a-z0-9-]+$/.test(name)) return null;
		const dir = process.env.OBITERISM_SMOKE_OUT ?? process.env.QUIRE_SMOKE_OUT ?? os.tmpdir();
		await fsp.mkdir(dir, { recursive: true });
		const file = path.join(dir, `${name}.png`);
		await fsp.writeFile(file, (await captureFrame()).toPNG());
		return file;
	});
}

async function openVaultAndReload(p: string) {
	if (win) await beforeQuit(win.webContents);
	await setVault(p);
	win?.webContents.reload();
}

// -------------------------------------------------------------------------------------------------
// Serving the app, plugins and homebase files (pictures, PDFs, media: see homebase-files.ts) over obiterism://app/

const MIME: Record<string, string> = {
	'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
	'.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp',
	'.avif': 'image/avif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
};

let csp = '';
/** Pages being printed to PDF, by id (app:printToPdf). */
const printPages = new Map<string, string>();
/** Byte-range answers from the homebase: the smoke test needs at least one (media seeking depends on them). */
let partialResponses = 0;

async function serve(abs: string, extraHeaders: Record<string, string> = {}): Promise<Response> {
	try {
		const data = await fsp.readFile(abs);
		const type = MIME[path.extname(abs).toLowerCase()] ?? 'application/octet-stream';
		return new Response(data, { headers: { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', ...extraHeaders } });
	} catch {
		return new Response('Not found', { status: 404 });
	}
}

function registerProtocol() {
	protocol.handle('obiterism', async (req) => {
		const url = new URL(req.url);
		if (url.host !== 'app') return new Response('Not found', { status: 404 });
		let parts: string[];
		try {
			parts = url.pathname.split('/').filter(Boolean).map((s) => decodeURIComponent(s));
		} catch {
			return new Response('Bad request', { status: 400 });
		}
		if (parts.some((p) => p === '..' || p.includes('\0'))) return new Response('Forbidden', { status: 403 });
		if (parts.length === 0 || parts[0] === 'index.html') {
			return serve(path.join(RENDERER_DIR, 'index.html'), { 'content-security-policy': csp });
		}
		if (parts[0] === 'print' && parts.length === 2) {
			const html = printPages.get(parts[1]!.replace(/\.html$/, ''));
			if (html === undefined) return new Response('Not found', { status: 404 });
			return new Response(html, { headers: {
				'content-type': 'text/html; charset=utf-8',
				'content-security-policy': "default-src 'none'; img-src obiterism: data: blob:; style-src 'unsafe-inline' obiterism:; font-src obiterism: data:; script-src 'none'; form-action 'none'; base-uri 'none'",
			} });
		}
		if (parts[0] === 'plugins' && parts.length === 3) {
			const [, id, file] = parts as [string, string, string];
			if (!['main.js', 'styles.css', 'manifest.json'].includes(file) || !/^[a-z0-9][a-z0-9_.-]*$/i.test(id)) return new Response('Forbidden', { status: 403 });
			const builtin = path.join(BUILTIN_PLUGINS, id, file);
			if (existsSync(builtin)) return serve(builtin);
			if (vaultRoot) {
				const abs = await resolvePath(`.obiterism/plugins/${id}/${file}`).catch(() => null);
				if (abs && existsSync(abs)) return serve(abs);
				const legacy = await resolvePath(`.quire/plugins/${id}/${file}`).catch(() => null);
				if (legacy) return serve(legacy);
			}
			return new Response('Not found', { status: 404 });
		}
		if (parts[0] === 'vault') {
			const rel = parts.slice(1).join('/');
			if (!vaultType(rel)) return new Response('Forbidden', { status: 403 });
			const abs = await resolvePath(rel).catch(() => null);
			if (!abs) return new Response('Not found', { status: 404 });
			const res = await serveVaultFile(abs, req);
			if (SMOKE && res.status === 206) partialResponses++;
			return res;
		}
		const abs = path.join(RENDERER_DIR, ...parts);
		if (!inside(RENDERER_DIR, abs)) return new Response('Forbidden', { status: 403 });
		return serve(abs);
	});
}

// -------------------------------------------------------------------------------------------------
// Lockdown

let blocked: string[] = [];

function lockDown() {
	const ses = session.defaultSession;
	ses.webRequest.onBeforeRequest((details, cb) => {
		const ok = ALLOWED_SCHEMES.some((s) => details.url.startsWith(s));
		if (!ok) {
			blocked.push(details.url);
			console.warn(`Blocked a request (${details.url.split(':')[0]}:)`);
		}
		cb({ cancel: !ok });
	});
	ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
	ses.setPermissionCheckHandler(() => false);
	// Electron downloads spelling dictionaries from the web; turn spellcheck off rather than go online.
	ses.setSpellCheckerEnabled(false);
	ses.setSpellCheckerDictionaryDownloadURL('obiterism://app/no-dictionaries/');
	ses.on('will-download', (e) => e.preventDefault());

	app.on('web-contents-created', (_e, contents) => {
		contents.setWindowOpenHandler(() => ({ action: 'deny' }));
		contents.on('will-navigate', (e, url) => { if (!url.startsWith('obiterism://app/')) e.preventDefault(); });
		contents.on('will-redirect', (e, url) => { if (!url.startsWith('obiterism://app/')) e.preventDefault(); });
		contents.on('will-attach-webview', (e) => e.preventDefault());
	});
}

// -------------------------------------------------------------------------------------------------
// Closing: let the renderer save open notes first.

let quitting = false;

function beforeQuit(contents: WebContents): Promise<void> {
	return new Promise((resolve) => {
		const token = Math.random().toString(36).slice(2);
		const done = (_e: unknown, t: string) => {
			if (t !== token) return;
			ipcMain.removeListener('app:quit-ready', done);
			clearTimeout(timer);
			resolve();
		};
		const timer = setTimeout(() => { ipcMain.removeListener('app:quit-ready', done); resolve(); }, 4000);
		ipcMain.on('app:quit-ready', done);
		contents.send('app:before-quit', token);
	});
}

function createWindow() {
	// The title bar: hidden by default, the window buttons drawn over Obiterism's top bar (the Docket bar), as Obsidian
	// does. "native" keeps the system's. Read when the window is made, so a change applies on restart.
	const frameless = config.windowFrame !== 'native' && !SMOKE;
	win = new BrowserWindow({
		...(frameless ? {
			titleBarStyle: 'hidden' as const,
			...(process.platform === 'darwin'
				? { trafficLightPosition: { x: 12, y: 9 } }
				: { titleBarOverlay: { color: '#121418', symbolColor: '#c9d0d9', height: TITLE_BAR_HEIGHT - 1 } }),
		} : {}),
		width: 1280,
		height: 860,
		minWidth: 640,
		minHeight: 400,
		show: false,
		title: 'Obiterism',
		backgroundColor: '#1e1e1e',
		autoHideMenuBar: true,
		paintWhenInitiallyHidden: true,
		webPreferences: {
			preload: path.join(APP_DIR, 'preload.cjs'),
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false,
			webSecurity: true,
			spellcheck: false,
			devTools: !SMOKE,
			offscreen: SMOKE,
		},
	});
	win.setMenuBarVisibility(false);
	win.once('ready-to-show', () => { startupStep('window shown'); if (!SMOKE) win?.show(); });
	win.webContents.once('did-finish-load', () => startupStep('page loaded'));
	// Sleep and screen lock: the renderer locks the homebase (if that setting is on).
	const systemLock = () => win?.webContents.send('app:system-lock');
	powerMonitor.on('suspend', systemLock);
	powerMonitor.on('lock-screen', systemLock);
	win.on('closed', () => { powerMonitor.off('suspend', systemLock); powerMonitor.off('lock-screen', systemLock); });
	if (SMOKE) ipcMain.on('smoke:system-lock', systemLock);
	win.on('close', (e) => {
		if (quitting || !win) return;
		e.preventDefault();
		void beforeQuit(win.webContents).then(() => { quitting = true; win?.close(); });
	});
	win.on('closed', () => { win = null; });
	win.webContents.on('before-input-event', (e, input) => {
		// F12 / Ctrl+Shift+I open developer tools (useful for plugin authors).
		if (input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'))) {
			win?.webContents.toggleDevTools();
			e.preventDefault();
		}
	});
	if (SMOKE) {
		win.webContents.setFrameRate(30);
		win.webContents.on('paint', (_e, _dirty, image) => {
			if (image.isEmpty()) return;
			lastFrame = image;
			const waiting = frameWaiters;
			frameWaiters = [];
			for (const w of waiting) w(image);
		});
		win.webContents.on('console-message', (event) => {
			const { level, message } = event as unknown as { level: string; message: string };
			smokeConsole.push({ level, message });
		});
	}
	void win.loadURL('obiterism://app/index.html');
}

// -------------------------------------------------------------------------------------------------
// Smoke test: boot offscreen on a copy of a test vault, let the renderer run its checks, then exit.

const smokeConsole: { level: string; message: string }[] = [];
/** Text that must never be logged: in a test note, and typed as a search by the smoke test. */
const PRIVATE_MARKER = 'OBITERISM-PRIVATE-7731';
const PRIVATE_QUERY = 'OBITERISM-QUERY-5521';

async function finishSmoke(report: Record<string, unknown>) {
	let exitCode = report.ok ? 0 : 1;
	try {
		// The main process tries the network itself, through the same session: it must be refused.
		let mainFetchBlocked = false;
		try { await session.defaultSession.fetch('https://example.com/'); } catch { mainFetchBlocked = true; }
		// The screenshot is for review, not a check: a capture that fails (some CI GPUs) is reported only.
		let shot: string | null = path.join(process.env.OBITERISM_SMOKE_OUT ?? process.env.QUIRE_SMOKE_OUT ?? os.tmpdir(), 'obiterism-smoke.png');
		let screenshotError: string | null = null;
		try {
			if (win) await fsp.writeFile(shot, (await captureFrame()).toPNG());
		} catch (e) {
			screenshotError = e instanceof Error ? e.message : String(e);
			shot = null;
		}
		const errors = smokeConsole.filter((m) => m.level === 'error' || m.level === '3');
		// Logs never carry note text, note paths or what was searched for (docs/docket/PLAN.md, security).
		const leaks = smokeConsole.filter((m) => [PRIVATE_MARKER, 'Folder/Inside', PRIVATE_QUERY].some((s) => m.message.includes(s)));
		const logsClean = SHOTS || BENCH ? null : leaks.length === 0;
		if (logsClean === false) exitCode = 1;
		// The smoke test plays a recording from the homebase; Chromium asks for it in byte ranges.
		const mediaRanges = SHOTS || BENCH ? null : partialResponses > 0;
		if (mediaRanges === false) exitCode = 1;
		// A test run must not change the user's own settings (recent homebases, hotkeys).
		const settingsUntouched = (await fsp.readFile(configFile(), 'utf8').catch(() => null)) === configAtStart;
		if (!settingsUntouched) exitCode = 1;
		const out = { ...report, startupMain, mainFetchBlocked, mediaRanges, settingsUntouched, logsClean, logLeaks: leaks.length, blockedRequests: blocked, consoleErrors: errors.map((m) => m.message), screenshot: shot, screenshotError };
		if (!mainFetchBlocked) exitCode = 1;
		console.log(`OBITERISM_SMOKE ${JSON.stringify(out, null, 2)}`);
	} catch (e) {
		console.error(e);
		exitCode = 1;
	}
	quitting = true;
	app.exit(exitCode);
}

/**
 * The window as it is now. Offscreen windows deliver their frames through 'paint'; asking for a fresh
 * one works on CI machines where capturePage() fails (UnknownVizError on GitHub's Ubuntu runners).
 */
let lastFrame: Electron.NativeImage | null = null;
let frameWaiters: ((img: Electron.NativeImage) => void)[] = [];
async function captureFrame(): Promise<Electron.NativeImage> {
	if (!win) throw new Error('No window');
	if (!win.webContents.isOffscreen()) return win.webContents.capturePage();
	// Offscreen windows occasionally paint an empty frame; ask again until one has pixels.
	for (let attempt = 0; attempt < 5; attempt++) {
		const fresh = new Promise<Electron.NativeImage>((resolve) => frameWaiters.push(resolve));
		win.webContents.invalidate();
		const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000));
		const img = await Promise.race([fresh, timeout]);
		if (img && !img.isEmpty()) return img;
	}
	if (lastFrame && !lastFrame.isEmpty()) return lastFrame;
	const page = await win.webContents.capturePage();
	if (page.isEmpty()) throw new Error('No frame painted');
	return page;
}

async function smokeVault(): Promise<string> {
	// A fixed homebase name, so screenshots are the same from run to run.
	const dir = path.join(await fsp.mkdtemp(path.join(os.tmpdir(), 'obiterism-smoke-')), 'Obiterism demo');
	await fsp.mkdir(dir);
	await fsp.writeFile(path.join(dir, 'Welcome.md'), '# Welcome\n\nA note with a [[Second note]] link.[^1]\n\n[^1]: A footnote.\n');
	await fsp.writeFile(path.join(dir, 'Second note.md'), '---\ntags: [test]\n---\n\n# Second\n\nBack to [[Welcome]].\n');
	await fsp.mkdir(path.join(dir, 'Folder'));
	// A private phrase: the smoke test fails if it, or this note's path, ever reaches a log.
	await fsp.writeFile(path.join(dir, 'Folder', 'Inside.md'), `Inside a folder. ${PRIVATE_MARKER}\n`);
	return dir;
}

// -------------------------------------------------------------------------------------------------

app.whenReady().then(async () => {
	startupStep('electron ready');
	lockDown();
	registerProtocol();
	registerIpc();
	csp = await fsp.readFile(path.join(RENDERER_DIR, 'csp.txt'), 'utf8').then((s) => s.trim());
	if (SMOKE) configAtStart = await fsp.readFile(configFile(), 'utf8').catch(() => null);
	// The first launch after a rename (from Caselore, Docketeer or Quire) brings the settings across (never in a
	// test run, nor run from source).
	else if (!FROM_SOURCE) {
		const appData = app.getPath('appData');
		await migrateUserData(LEGACY_APP_NAMES.map((n) => path.join(appData, n)), app.getPath('userData'))
			.catch((e) => console.error('Settings from before the rename were not copied', e));
	}
	const hadSettings = existsSync(configFile());
	await loadConfig();
	// The first launch of a version replaced by hand: back up the settings and record the version (upgrade.ts).
	if (!SMOKE) {
		launch = await checkLaunch(app.getPath('userData'), config, app.getVersion(), hadSettings)
			.catch((e) => { console.error('The version check at launch failed', e); return null; });
		if (launch?.save) await saveConfig().catch((e) => console.error('Settings not saved', e));
	}
	// --homebase=<folder> opens a folder directly (--vault= is accepted too).
	const arg = process.argv.find((a) => /^--(?:homebase|vault)=/.test(a))?.replace(/^--(?:homebase|vault)=/, '');
	if (SMOKE) await setVault(arg ?? (await smokeVault()));
	else await setVault(arg ?? config.last);
	startupStep('homebase opened');
	createWindow();
	startupStep('window made');
	if (SMOKE) setTimeout(() => { console.error('Smoke test timed out'); app.exit(2); }, BENCH ? 180_000 : 120_000);
}).catch((e) => {
	console.error(e);
	app.exit(1);
});

app.on('window-all-closed', () => app.quit());
