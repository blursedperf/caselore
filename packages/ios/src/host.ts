/**
 * The iOS host bridge: window.obiterism over the native shell's message handler. Channel names are the desktop's IPC
 * channels (packages/app/src/main/preload.ts is the reference for each call). JavaScript asks native with
 * `webkit.messageHandlers.obiterism.postMessage({ channel, args })`, which answers with a promise; native tells
 * JavaScript of events by calling `window.__obiterismNative.emit(name, payload)`.
 *
 * Bytes cross the bridge as base64. Large media never does: the page loads it from obiterism://app/vault/.
 */
import type { HostBridge, HostConflict, HostFs, HostFsEvent, HostPluginInfo, HostStat } from '@obiterism/api';
import { genericPanels, parsePanelsConfig, safeFolders } from '../../app/src/renderer/docket/panels-model';

/** Ask the native shell: resolves with its answer, rejects with its error. */
export type Native = (channel: string, ...args: unknown[]) => Promise<unknown>;

/** What native answers to host:info, before the renderer loads. */
export interface HostInfo {
	platform: string;
	appVersion: string;
	formFactor: 'phone' | 'tablet';
	vault: { path: string; name: string } | null;
	/** A smoke run (Debug builds, from XCTest): the page runs its checks and reports to native. */
	isSmoke?: boolean;
	isShots?: boolean;
	isStoreShots?: boolean;
}

interface WebkitHandler { postMessage(message: unknown): Promise<unknown> }

/** The native side, through WKScriptMessageHandlerWithReply. */
export function webkitNative(): Native {
	const handlers = (globalThis as { webkit?: { messageHandlers?: { obiterism?: WebkitHandler; quire?: WebkitHandler } } }).webkit?.messageHandlers;
	const handler = handlers?.obiterism ?? handlers?.quire;
	if (!handler) throw new Error('The native bridge is not available');
	return (channel, ...args) => handler.postMessage({ channel, args });
}

/** Events from native. Only handlers that were registered are called; an unknown name is ignored. */
export class NativeEvents {
	private handlers = new Map<string, ((payload: unknown) => void)[]>();

	on(name: string, cb: (payload: unknown) => void): void {
		const list = this.handlers.get(name) ?? [];
		list.push(cb);
		this.handlers.set(name, list);
	}

	emit(name: string, payload?: unknown): void {
		for (const cb of this.handlers.get(name) ?? []) {
			try { cb(payload); } catch (e) { console.error(`Error in a handler for ${name}`, e); }
		}
	}
}

export function toBase64(data: ArrayBuffer | Uint8Array): string {
	const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
	let s = '';
	for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
	return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
	const s = atob(b64);
	const u8 = new Uint8Array(s.length);
	for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
	return u8;
}

const toBuffer = (u8: Uint8Array): ArrayBuffer => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;

/**
 * Native's errors arrive as text. One it codes (`conflict: …`, a file that changed on disk since Obiterism read it)
 * becomes an Error with that `code`, as the renderer expects (isConflict in @quire/api).
 */
export function hostError(e: unknown): unknown {
	const message = e instanceof Error ? e.message : typeof e === 'string' ? e : null;
	const m = message ? /^(conflict): ([\s\S]*)$/.exec(message) : null;
	return m ? Object.assign(new Error(m[2]), { code: m[1] }) : e;
}

/** HostFs answered by native (HomebaseFS), which refuses to overwrite a file changed on disk meanwhile. */
export function nativeFs(native: Native): HostFs {
	const call = async <T>(channel: string, ...args: unknown[]): Promise<T> => {
		try { return await native(channel, ...args) as T; } catch (e) { throw hostError(e); }
	};
	return {
		guardsConflicts: true,
		tree: (p) => call('fs:tree', p),
		stat: (p) => call('fs:stat', p),
		exists: (p) => call('fs:exists', p),
		read: (p) => call('fs:read', p),
		readBinary: async (p) => toBuffer(fromBase64(await call<string>('fs:readBinary', p))),
		write: (p, data) => call('fs:write', p, data),
		writeBinary: (p, data) => call<HostStat>('fs:writeBinary', p, toBase64(data)),
		append: (p, data) => call('fs:append', p, data),
		mkdir: (p) => call('fs:mkdir', p),
		list: (p) => call('fs:list', p),
		remove: (p) => call('fs:remove', p),
		rmdir: (p, recursive) => call('fs:rmdir', p, recursive),
		rename: (a, b) => call('fs:rename', a, b),
		copy: (a, b) => call('fs:copy', a, b),
		trash: (p) => call('fs:trash', p),
		conflicts: () => call<HostConflict[]>('fs:conflicts'),
		readConflict: (id) => call('fs:readConflict', id),
		resolveConflict: (id, keep, copyPath) => call('fs:resolveConflict', id, keep, copyPath ?? null),
	};
}

/**
 * window.quire for iOS. The homebase is a folder native opened (from the folder picker, the recent list or the
 * example), and every fs call goes to native, which checks the path. `vault.path` is where the folder is, in
 * words ("iCloud Drive/Law"): native keeps the folder's bookmark under it.
 */
export function createHost(native: Native, info: HostInfo, events: NativeEvents): HostBridge {
	const call = <T>(channel: string, ...args: unknown[]) => native(channel, ...args) as Promise<T>;

	let quitHandler: (() => Promise<void>) | null = null;
	let backgroundHandler: (() => Promise<void>) | null = null;
	// Native waits (in a background task) until the page says it has saved, with the token it sent.
	const answer = (name: string, handler: () => (() => Promise<void>) | null) => events.on(name, (token) => {
		const done = () => { void native('app:quit-ready', token).catch(() => undefined); };
		const h = handler();
		if (!h) { done(); return; }
		h().then(done, (e: unknown) => { console.error(e); done(); });
	});
	// Leaving the screen (inactive, or the background): save, keep running.
	answer('app:background', () => backgroundHandler);
	// Ending (rarely announced on iOS): save and close.
	answer('app:before-quit', () => quitHandler);

	return {
		platform: info.platform,
		appVersion: info.appVersion,
		formFactor: info.formFactor,
		vault: info.vault,
		fs: nativeFs(native),
		onFsEvents: (cb) => events.on('fs:events', (payload) => cb(payload as HostFsEvent[])),
		plugins: { list: () => call<HostPluginInfo[]>('plugins:list') },
		app: {
			isSmoke: !!info.isSmoke,
			smokeReport: (report) => { void call('smoke:report', report).catch((e: unknown) => console.error(e)); },
			// As if the device locked: native sends app:system-lock back, as it does on entering the background.
			smokeSystemLock: () => { if (info.isSmoke) void call('smoke:system-lock').catch((e: unknown) => console.error(e)); },
			isShots: !!info.isShots,
			isStoreShots: !!info.isStoreShots,
			// Screenshot runs: a picture of the page, written by native (smoke:capture).
			capture: info.isShots ? (name) => call<string>('smoke:capture', name) : undefined,
			isBench: false,
			frameless: false,
			getConfig: () => call('app:getConfig'),
			setConfig: (patch) => call('app:setConfig', patch),
			recentVaults: () => call('app:recent'),
			forgetVault: (path) => call('app:forgetVault', path),
			openExample: () => call('app:openExample'),
			// Native shows the folder picker; a new Generic homebase gets its panels, written by native as on desktop. A
			// template sends its panels (read again, so only what Obiterism understands) and the folders to make.
			chooseVault: (create, layout) => {
				if (create && layout && typeof layout === 'object') {
					return call('app:chooseVault', true, 'template', JSON.stringify(parsePanelsConfig(layout.panels), null, '\t'), safeFolders(layout.folders));
				}
				const l = typeof layout === 'string' ? layout : 'legal';
				return call('app:chooseVault', !!create, l, create && l === 'generic' ? JSON.stringify(genericPanels(), null, '\t') : null);
			},
			openVault: (path) => call('app:openVault', path),
			showItemInFolder: (path) => call('app:showItemInFolder', path),
			shareFile: (path) => call('app:shareFile', path),
			// A page with no scripts, printed by WebKit (Printer.swift); the PDF comes back as base64.
			printToPdf: async (html, options) => toBuffer(fromBase64(await call<string>('app:printToPdf', html, options ?? {}))),
			onBeforeQuit: (cb) => { quitHandler = cb; },
			onBackground: (cb) => { backgroundHandler = cb; },
			dictionary: (lang) => call('spell:dictionary', lang),
			notices: () => call('app:notices'),
			pdfAsset: async (kind, name) => fromBase64(await call<string>('pdf:asset', kind, name)),
			// Only the fonts the app ships (listed by the renderer on its own); iOS has no installed fonts to offer.
			fonts: async () => [],
			onSystemLock: (cb) => events.on('app:system-lock', () => cb()),
			setCoverInBackground: (on) => { void call('app:coverInBackground', !!on).catch((e: unknown) => console.error(e)); },
		},
		clipboard: {
			writeText: (text) => { void call('clipboard:writeText', text).catch((e: unknown) => console.error(e)); },
			readText: () => call('clipboard:readText'),
		},
	};
}
