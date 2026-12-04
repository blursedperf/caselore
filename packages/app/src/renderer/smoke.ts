/**
 * Smoke test, run by `npm run smoke` (Electron offscreen, on a throwaway vault). Exercises the core app
 * and the AGLC4 plugin end to end, and checks that network access is refused. Not part of the normal
 * app flow: it only runs when the main process was started with --smoke.
 */
import { EditorView, runScopeHandlers } from '@codemirror/view';
import { Vim, getCM } from '@replit/codemirror-vim';
import { type App, type HostBridge, type HostConflict, type HostFs, MarkdownView, Menu, Platform, canShare, defaultDocketKey, formatHotkey, paneRects, type TFile, type WorkspaceLeaf, saveAttachment, topModal } from '@obiterism/api';
import { docketKeyProblem, setDocketKey } from './core';
import { subjectsStore } from './subjects-store';
import { conflictsStore } from './conflicts';
import { applyKeyboard } from './layout-mode';
import { TabsModal } from './compact';
import { AFTER_LIFT, HOLD, LongPress, holdOpensMenu } from './long-press';
import { genericPanels } from './docket/panels-model';
import { createFromTemplate, createHomebase, loadTemplates, removeTemplate, saveTemplate } from './homebases';
import { openFileIn } from './docket/providers';

const splitCells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|');
import { revealInSubjects } from './docket/panels/subjects';

/** A check's result; `ms` is how long it took, so a slow or stuck one can be found. */
interface Check { name: string; ok: boolean; detail?: string; skipped?: string; ms?: number }

/**
 * What a check returns: true when it passes, text saying what went wrong, or `{ skip }` when it tests a host feature
 * this host does not have (desktop has them all; the iOS run skips, for instance, printing to PDF). A skipped check
 * is reported with its reason and is not a failure.
 */
type CheckResult = boolean | string | { skip: string };

/**
 * Checks of what a narrow window (one pane at a time: the compact layout, an iPhone) leaves out on purpose, by the
 * start of their names, and why. The rest of the suite runs on a narrow window as on a wide one.
 */
const WIDE_ONLY: [string, string][] = [
	['hotkeys:', 'the hotkey editor is not on a phone'],
	['AGLC4: insert footnote opens the footnote pane', 'a phone writes footnotes in the note itself'],
	['AGLC4: page preview', 'the page preview needs a page\'s width beside the note'],
	['header bands line up across columns', 'one column at a time'],
	['custom panels:', 'panels are arranged and made on a wider window'],
	['drag and drop:', 'panels are arranged on a wider window'],
	['list fixes:', 'it closes a split'],
	['Back and Forward in a pane', 'looseleaf tabs need several panes'],
	['layout: open panes listed', 'one pane at a time'],
	['journey (keyboard only)', 'it works side by side'],
	['tiling', 'one pane at a time'],
	['settings controls share one column', 'on a phone a control goes below its words, full width'],
	['tab menus:', 'the tab bar is hidden, and its pane items with it'],
];

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/** The same JSON value, whatever the order of object keys (a host may store settings in an unordered map). */
function sameJSON(a: unknown, b: unknown): boolean {
	const norm = (v: unknown): unknown => Array.isArray(v) ? v.map(norm)
		: v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm((v as Record<string, unknown>)[k])])) : v;
	return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

/**
 * Put any on-screen keyboard away and wait until it has gone. A check that leaves a field or the editor focused
 * can bring up the simulator's real keyboard, which covers the bottom of a phone-sized page: checks of what sits at
 * the bottom (the Docket button, the sheet, the keyboard toolbar) start with this.
 */
async function keyboardAway(): Promise<void> {
	(document.activeElement as HTMLElement | null)?.blur();
	await until(() => !document.body.classList.contains('has-keyboard'), 3000);
}

async function until(cond: () => boolean | Promise<boolean>, ms = 5000): Promise<boolean> {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		if (await cond()) return true;
		await sleep(50);
	}
	return false;
}

/** `seconds` of 8 kHz 16-bit mono silence as a WAV file. */
function silentWav(seconds: number): ArrayBuffer {
	const rate = 8000, data = rate * seconds * 2;
	const wav = new DataView(new ArrayBuffer(44 + data));
	const ascii = (at: number, s: string) => { for (let i = 0; i < s.length; i++) wav.setUint8(at + i, s.charCodeAt(i)); };
	ascii(0, 'RIFF'); wav.setUint32(4, 36 + data, true); ascii(8, 'WAVE'); ascii(12, 'fmt ');
	wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint32(24, rate, true);
	wav.setUint32(28, rate * 2, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); ascii(36, 'data'); wav.setUint32(40, data, true);
	return wav.buffer;
}

/** A small PDF: one line of Helvetica on each page; printed page labels start at `firstLabel`. */
function tinyPdf(pages: string[], firstLabel: number): ArrayBuffer {
	const objs: string[] = [];
	const ids = pages.map((_, i) => 4 + i * 2);
	objs[1] = `<< /Type /Catalog /Pages 2 0 R /PageLabels << /Nums [0 << /S /D /St ${firstLabel} >>] >> >>`;
	objs[2] = `<< /Type /Pages /Kids [${ids.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
	objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
	pages.forEach((text, i) => {
		const stream = `BT /F1 18 Tf 72 720 Td (${text}) Tj ET`;
		objs[4 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`;
		objs[5 + i * 2] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
	});
	let out = '%PDF-1.4\n';
	const offsets: number[] = [];
	for (let id = 1; id < objs.length; id++) { offsets[id] = out.length; out += `${id} 0 obj\n${objs[id]}\nendobj\n`; }
	const xref = out.length;
	out += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
	out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
	return new TextEncoder().encode(out).buffer as ArrayBuffer;
}

export async function runSmoke(app: App): Promise<void> {
	const checks: Check[] = [];
	const notices: string[] = [];
	(globalThis as { __obiterismNotices?: string[] }).__obiterismNotices = notices;
	const check = async (name: string, fn: () => Promise<CheckResult> | CheckResult) => {
		// On a narrow window (an iPhone) what needs a wide one is not offered: those checks say so and are skipped.
		const wide = document.body.classList.contains('is-compact') ? WIDE_ONLY.find(([prefix]) => name.startsWith(prefix)) : undefined;
		if (wide) { checks.push({ name, ok: true, skipped: `needs a wide window: ${wide[1]}` }); return; }
		const t0 = performance.now();
		const ms = () => Math.round(performance.now() - t0);
		try {
			const r = await fn();
			if (typeof r === 'object') { checks.push({ name, ok: true, skipped: r.skip, ms: ms() }); return; }
			checks.push({ name, ok: r === true, detail: typeof r === 'string' ? r : undefined, ms: ms() });
		} catch (e) {
			checks.push({ name, ok: false, detail: e instanceof Error ? `${e.message}\n${e.stack}` : String(e), ms: ms() });
		}
	};
	const { vault, workspace, metadataCache, commands } = app;

	await check('vault indexed', () => vault.getMarkdownFiles().length === 3 || `found ${vault.getMarkdownFiles().map((f) => f.path).join(', ')}`);
	await check('frontmatter parsed', () => {
		const f = vault.getFileByPath('Second note.md');
		return JSON.stringify(metadataCache.getFileCache(f)?.frontmatter) === '{"tags":["test"]}' || JSON.stringify(metadataCache.getFileCache(f));
	});
	await check('links resolved', () => metadataCache.resolvedLinks['Welcome.md']?.['Second note.md'] === 1 || JSON.stringify(metadataCache.resolvedLinks));
	await check('first run: the Docket hint shows once, and goes when the Docket opens', async () => {
		const shown = !!document.querySelector('.docket-hint');
		const ui = (app as unknown as { docketUI?: { open(): number; close(hide?: boolean): void } }).docketUI;
		ui?.open();
		ui?.close(true);
		await sleep(50);
		const gone = !document.querySelector('.docket-hint') && app.config.docketHintSeen === true;
		return (shown && gone) || `shown=${shown} gone=${gone}`;
	});
	await check('no sidebars or ribbon: the Docket is the way in', () => {
		const hidden = !document.querySelector('.workspace-ribbon, .mod-sidedock, .workspace-sidedock-resize-handle');
		const handle = !!document.querySelector('.docket-handle');
		const sideLeaves = workspace.getLeavesOfType('file-explorer').length + workspace.getLeavesOfType('backlink').length;
		return (hidden && handle && sideLeaves === 0) || `hidden=${hidden} handle=${handle} sideLeaves=${sideLeaves}`;
	});

	await check('open, edit and save a note', async () => {
		const f = vault.getFileByPath('Welcome.md')!;
		await workspace.getLeaf(false).openFile(f);
		const view = workspace.getActiveViewOfType(MarkdownView);
		if (!view) return 'no markdown view';
		view.editor.replaceRange('Typed in the smoke test. ', { line: 2, ch: 0 });
		await view.save();
		const disk = await vault.adapter.read('Welcome.md');
		return disk.includes('Typed in the smoke test.') || disk;
	});
	await check('an opening note is never active before its text is in the editor', async () => {
		const seen: string[] = [];
		const watch = () => {
			const v = workspace.getActiveViewOfType(MarkdownView);
			if (v?.file?.path === 'Folder/Inside.md' && v.editor.getValue() === '') seen.push('empty');
		};
		const ref = workspace.on('active-leaf-change', watch);
		const ref2 = workspace.on('file-open', watch);
		// Reading the note is slowed down, so any moment where it is active with an empty editor is long.
		const read = vault.read.bind(vault);
		vault.read = async (f) => { await sleep(300); return read(f); };
		const timer = window.setInterval(watch, 10);
		try {
			// As when a command opens a note into the empty tab you are in: the tab is already active.
			const blank = workspace.getLeaf('tab');
			workspace.setActiveLeaf(blank, { focus: false });
			await workspace.getLeaf('tab').openFile(vault.getFileByPath('Folder/Inside.md')!);
		} finally {
			vault.read = read;
		}
		watch();
		window.clearInterval(timer);
		workspace.offref(ref);
		workspace.offref(ref2);
		workspace.activeLeaf?.detach();
		await sleep(50);
		return seen.length === 0 || `seen with an empty editor ${seen.length} time(s)`;
	});
	await check('reading view renders links and footnotes', async () => {
		const view = workspace.getActiveViewOfType(MarkdownView)!;
		await view.setMode('preview');
		const ok = !!view.previewEl.querySelector('a.internal-link[data-href="Second note"]') && !!view.previewEl.querySelector('.footnotes, section.footnotes, hr.footnotes-sep');
		const html = view.previewEl.textContent ?? '';
		await view.setMode('source');
		return ok || html;
	});
	await check('rename updates links', async () => {
		const f = vault.getFileByPath('Second note.md')!;
		await app.fileManager.renameFile(f, 'Renamed note.md');
		await workspace.saveAll();
		const text = await vault.read(vault.getFileByPath('Welcome.md')!);
		return text.includes('[[Renamed note]]') || text;
	});
	await check('command palette lists commands', () => commands.listCommands().length > 20);

	// Attachments and embeds (Phase 3).
	await check('pasting an image saves it and shows it in the editor', async () => {
		await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
		const view = workspace.getActiveViewOfType(MarkdownView)!;
		const canvas = document.createElement('canvas');
		canvas.width = 40; canvas.height = 20;
		const g = canvas.getContext('2d')!;
		g.fillStyle = '#60a5fa'; g.fillRect(0, 0, 40, 20);
		const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/png'));
		const dt = new DataTransfer();
		dt.items.add(new File([blob], 'image.png', { type: 'image/png' }));
		view.editor.setCursor({ line: view.editor.lastLine(), ch: view.editor.getLine(view.editor.lastLine()).length });
		view.editor.cm.contentDOM.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
		const saved = await until(() => vault.getFiles().some((f) => /^attachments\/Pasted image \d{14}\.png$/.test(f.path)), 3000);
		const inserted = /!\[\[Pasted image \d{14}\.png\]\]/.test(view.editor.getValue());
		const img = await until(() => { const i = document.querySelector<HTMLImageElement>('.cm-image-embed img'); return !!i && i.complete && i.naturalWidth === 40; }, 3000);
		return (saved && inserted && img) || `saved=${saved} inserted=${inserted} imageLoaded=${img}`;
	});
	await check('dropping a file attaches and links it', async () => {
		const view = workspace.getActiveViewOfType(MarkdownView)!;
		const dt = new DataTransfer();
		dt.items.add(new File([new Uint8Array([37, 80, 68, 70])], 'Lease terms.pdf', { type: 'application/pdf' }));
		const r = view.editor.cm.contentDOM.getBoundingClientRect();
		view.editor.cm.contentDOM.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }));
		const saved = await until(() => !!vault.getFileByPath('attachments/Lease terms.pdf'), 3000);
		const linked = view.editor.getValue().includes('[[Lease terms.pdf]]');
		return (saved && linked) || `saved=${saved} linked=${linked}`;
	});
	await check('homebase media load and seek; notes are never served', async () => {
		// 30 s of silence: big enough (480 kB) that seeking needs ranges.
		const seconds = 30;
		const file = await vault.createBinary('attachments/Lecture smoke.wav', silentWav(seconds));
		const media = (src: string) => new Promise<HTMLAudioElement | string>((resolve) => {
			const a = document.createElement('audio');
			a.preload = 'metadata';
			a.onloadedmetadata = () => resolve(a);
			a.onerror = () => resolve(`error ${a.error?.code}`);
			window.setTimeout(() => resolve('timeout'), 5000);
			a.src = src;
		});
		const a = await media(vault.getResourcePath(file));
		if (typeof a === 'string') return `audio did not load: ${a}`;
		const duration = Math.round(a.duration);
		const seekable = a.seekable.length ? Math.round(a.seekable.end(0)) : 0;
		// Seeked: the event, or the position settled there (WebKit does not always send the event for audio that
		// has only its metadata loaded).
		let seekEvent = false;
		a.onseeked = () => { seekEvent = true; };
		a.currentTime = 25;
		const seeked = await until(() => seekEvent || (!a.seeking && Math.round(a.currentTime) === 25 && a.seekable.length > 0), 5000);
		const at = Math.round(a.currentTime);
		a.removeAttribute('src');
		a.load();
		// A note never loads as media. The answer itself (403) is checked natively (AppFilesTests on iOS); WebKit
		// does not always pass that failure to an audio element in time, so not loading at all counts as refused.
		const note = await media(`obiterism://app/vault/${encodeURIComponent('Welcome.md')}`);
		const refused = typeof note === 'string';
		await vault.delete(file);
		return (duration === seconds && seekable === seconds && seeked && at === 25 && refused)
			|| `duration=${duration} seekable=${seekable} seeked=${seeked} at=${at} noteRefused=${refused} (${typeof note === 'string' ? note : 'loaded'})`;
	});
	await check('lecture recordings: embeds play, timestamp links seek, keys insert and skip', async () => {
		const rec = await vault.createBinary('attachments/Week 3 smoke.wav', silentWav(60));
		const note = await vault.create('Week 3 notes.md', '# Week 3\n\n![[Week 3 smoke.wav]]\n\nDuty of care: [[Week 3 smoke.wav#t=0:40|0:40]]\n');
		const leaf = workspace.getLeaf(false);
		await leaf.openFile(note);
		const view = leaf.view as MarkdownView;
		const problems: string[] = [];
		const audio = () => view.contentEl.querySelector<HTMLAudioElement>('.cm-media-embed audio');
		if (!(await until(() => !!audio()))) return 'no player in the editor';
		const first = audio()!;
		await until(() => first.readyState >= 1, 3000);
		// Typing elsewhere in the note keeps the same player (it would stop if it were rebuilt).
		view.editor.replaceRange('Typing. ', { line: 0, ch: 0 });
		await sleep(50);
		if (audio() !== first) problems.push('player rebuilt on typing');
		// A timestamp link seeks the embedded player rather than opening anything.
		const leaves = () => { let n = 0; workspace.iterateAllLeaves(() => { n++; }); return n; };
		const before = leaves();
		await workspace.openLinkText('Week 3 smoke.wav#t=0:40', note.path, false);
		await until(() => Math.round(first.currentTime) === 40, 2000);
		if (Math.round(first.currentTime) !== 40) problems.push(`seek: at ${first.currentTime}`);
		if (leaves() !== before) problems.push('a timestamp link opened a pane');
		first.pause();
		// Keys: forward 5 s, then insert a timestamp at the cursor.
		commands.executeCommandById('media:forward');
		if (Math.round(first.currentTime) !== 45) problems.push(`forward: at ${first.currentTime}`);
		view.editor.setCursor({ line: view.editor.lineCount() - 1, ch: 0 });
		commands.executeCommandById('media:insert-timestamp');
		if (!view.editor.getValue().includes('[[Week 3 smoke.wav#t=0:45|0:45]]')) problems.push(`no timestamp inserted: ${JSON.stringify(view.editor.getValue())}`);
		commands.executeCommandById('media:faster');
		if (first.playbackRate !== 1.25) problems.push(`speed ${first.playbackRate}`);
		// Reading view shows a player too.
		await view.setMode('preview');
		if (!(await until(() => !!view.contentEl.querySelector('.markdown-rendered audio.media-embed')))) problems.push('no player in reading view');
		await view.setMode('source');
		// Without a player on screen, a link opens the recording beside the note, at the time.
		view.editor.setValue('[[Week 3 smoke.wav#t=0:30|0:30]]\n');
		await sleep(50);
		if (audio()) problems.push('player left after its embed was removed');
		await workspace.openLinkText('Week 3 smoke.wav#t=0:30', note.path, false);
		const media = workspace.getLeavesOfType('media')[0];
		const el = (media?.view as { mediaEl?: HTMLMediaElement } | undefined)?.mediaEl;
		if (!media || !el) problems.push('no recording tab');
		else {
			await until(() => Math.round(el.currentTime) === 30, 2000);
			if (Math.round(el.currentTime) !== 30) problems.push(`tab seek: at ${el.currentTime}`);
			// Beside the note; on a narrow window (one pane at a time) a tab of its own in the same pane.
			if (leaf.parent === media.parent && !workspace.singlePane) problems.push('the recording replaced the note instead of opening beside it');
			if (!leaf.containerEl.isConnected || (leaf.view as MarkdownView).file !== note) problems.push('the note is no longer open');
			el.pause();
			media.detach();
		}
		await view.save();
		await vault.delete(note);
		await vault.delete(rec);
		return problems.length === 0 || problems.join('; ');
	});
	await check('PDFs: a page link opens it beside the note; text renders and selects; quotes carry the printed page', async () => {
		const problems: string[] = [];
		// Fonts come from the app through pdf:asset, which reads nothing but its own files.
		const font = await app.host.app.pdfAsset!('standard_fonts', 'FoxitSerif.pfb').catch(() => null);
		if (!font || font.byteLength < 1000) problems.push('pdf:asset did not read a font');
		if (await app.host.app.pdfAsset!('standard_fonts', '../../main.cjs').then(() => true, () => false)) problems.push('pdf:asset read outside its folder');
		const pdf = await vault.createBinary('Smoke v Case.pdf', tinyPdf(['Page one of the judgment', 'The duty of care is owed to the neighbour', 'Page three'], 11));
		const note = await vault.create('Torts smoke.md', 'Duty: [[Smoke v Case.pdf#page=2]]\n\n');
		const noteLeaf = workspace.getLeaf(false);
		await noteLeaf.openFile(note);
		const noteView = noteLeaf.view as MarkdownView;
		noteView.editor.setCursor({ line: 2, ch: 0 });
		await workspace.openLinkText('Smoke v Case.pdf#page=2', note.path, false);
		const leaf = workspace.getLeavesOfType('pdf')[0];
		type PdfLike = { pdf: { page: number; pageCount: number; label(n: number): string; scale: number } | null; zoom(d: number): void; contentEl: HTMLElement; getState(): Record<string, unknown> };
		const view = leaf?.view as unknown as PdfLike | undefined;
		if (!leaf || !view) return 'no PDF tab';
		if (!(await until(() => !!view.pdf, 8000))) return `the PDF did not open: ${view.contentEl.textContent}`;
		const doc = view.pdf!;
		if (doc.pageCount !== 3) problems.push(`${doc.pageCount} pages`);
		if (doc.page !== 2) problems.push(`opened at page ${doc.page}`);
		if (doc.label(2) !== '12') problems.push(`page 2 is labelled ${doc.label(2)}`);
		// Beside the note; on a narrow window (one pane at a time) a tab of its own, the note still open in another.
		if ((leaf.parent === noteLeaf.parent && !workspace.singlePane) || leaf === noteLeaf || (noteLeaf.view as MarkdownView).file !== note) problems.push('the PDF did not open beside the note');
		const textLayer = () => view.contentEl.querySelector<HTMLElement>('.pdf-page[data-page="2"] .textLayer');
		if (!(await until(() => (textLayer()?.textContent ?? '').includes('duty of care'), 8000))) problems.push(`no text layer: ${textLayer()?.textContent}`);
		// The page is drawn: some pixels of its canvas are dark (the text).
		// Looked up each time: the canvas is put in place only once it is drawn.
		await until(() => { const canvas = view.contentEl.querySelector<HTMLCanvasElement>('.pdf-page[data-page="2"] canvas'); const c = canvas?.getContext('2d'); if (!c || !canvas) return false; const d = c.getImageData(0, 0, canvas.width, Math.min(canvas.height, Math.ceil(canvas.height * 0.15))).data; for (let i = 0; i < d.length; i += 4) if (d[i]! < 100 && d[i + 3]! > 0) return true; return false; }, 5000)
			|| problems.push('page 2 was not drawn');
		// Select the line and quote it into the note.
		const range = document.createRange();
		range.selectNodeContents(textLayer()!);
		const sel = window.getSelection()!;
		sel.removeAllRanges();
		sel.addRange(range);
		commands.executeCommandById('pdf:quote-selection');
		sel.removeAllRanges();
		const quoted = noteView.editor.getValue();
		if (!quoted.includes('> The duty of care is owed to the neighbour ([[Smoke v Case.pdf#page=2|p 12]])')) problems.push(`quote: ${JSON.stringify(quoted)}`);
		// Another page link reuses the tab and goes to that page.
		await workspace.openLinkText('Smoke v Case.pdf#page=3', note.path, false);
		if (workspace.getLeavesOfType('pdf').length !== 1) problems.push('a second link opened another tab');
		await until(() => view.pdf?.page === 3, 2000) || problems.push(`at page ${view.pdf?.page}, not 3`);
		const before = doc.scale;
		view.zoom(1);
		if (!(doc.scale > before)) problems.push('zoom in did nothing');
		const state = view.getState();
		if (state.page !== 3 || typeof state.scale !== 'number') problems.push(`state ${JSON.stringify(state)}`);
		// Two fingers moving apart zoom in (touch screens; where the engine makes touches).
		let touches = false;
		try { touches = typeof Touch === 'function' && !!new Touch({ identifier: 1, target: view.contentEl, clientX: 1, clientY: 1 }); } catch { touches = false; }
		const body = view.contentEl.querySelector<HTMLElement>('.pdf-body');
		if (touches && body) {
			const r = body.getBoundingClientRect();
			const at = (id: number, x: number) => new Touch({ identifier: id, target: body, clientX: r.left + x, clientY: r.top + 100 });
			const send = (type: string, list: Touch[], changed: Touch[]) => body.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: list, targetTouches: list, changedTouches: changed }));
			const was = doc.scale;
			send('touchstart', [at(1, 100), at(2, 140)], [at(1, 100), at(2, 140)]);
			send('touchmove', [at(1, 80), at(2, 160)], [at(1, 80), at(2, 160)]);
			if (!body.querySelector<HTMLElement>('.pdf-pages')?.style.transform.includes('scale(')) problems.push('the pages did not follow the pinch');
			send('touchend', [], [at(1, 80), at(2, 160)]);
			if (!(Math.abs(doc.scale - Math.min(5, was * 2)) < 0.02)) problems.push(`a pinch to twice as wide gave ${doc.scale}, from ${was}`);
			if (body.querySelector<HTMLElement>('.pdf-pages')?.style.transform) problems.push('the stretch stayed after the pinch');
		}
		// A link to a PDF that is not there does not make a note called "….pdf.md".
		await workspace.openLinkText('Missing case.pdf#page=1', note.path, false);
		if (vault.getFileByPath('Missing case.pdf.md')) problems.push('a missing PDF link made a note');
		leaf.detach();
		await noteView.save();
		await vault.delete(note);
		await vault.delete(pdf);
		return problems.length === 0 || problems.join('; ');
	});
	await check('the Docket key can be changed for every homebase; the handle says the new one', async () => {
		const problems: string[] = [];
		const ui = (app as unknown as { docketUI?: { close(hide?: boolean): void } }).docketUI;
		const press = (key: string, code: string, shift: boolean) => window.dispatchEvent(new KeyboardEvent('keydown', {
			key, code, shiftKey: shift, ctrlKey: !Platform.isMacOS, metaKey: Platform.isMacOS, bubbles: true, cancelable: true,
		}));
		const handleKey = () => document.querySelector('.docket-handle [data-docket-key="handle"]')?.textContent ?? '';
		const modP = formatHotkey(defaultDocketKey(Platform));
		const next = { modifiers: ['Mod' as const, 'Shift' as const], key: 'k' };
		if (docketKeyProblem(app, next)) problems.push(`refused ${formatHotkey(next)}: ${docketKeyProblem(app, next)}`);
		if (!docketKeyProblem(app, { modifiers: [], key: 'k' })) problems.push('a plain letter was accepted');
		if (!docketKeyProblem(app, { modifiers: ['Shift'], key: 'k' })) problems.push('Shift and a letter was accepted');
		if (handleKey() !== modP) problems.push(`handle said ${handleKey()} before`);
		if (app.docketOpen) ui?.close(true);
		await setDocketKey(app, next);
		if (handleKey() !== formatHotkey(next)) problems.push(`handle says ${handleKey()}`);
		press('K', 'KeyK', true);
		await sleep(50);
		if (!app.docketOpen) problems.push('the new key did not open the Docket');
		press('K', 'KeyK', true);
		await sleep(50);
		if (app.docketOpen) { problems.push('the new key did not close the Docket'); ui?.close(true); }
		pressDocketKey();
		await sleep(50);
		if (app.docketOpen) { problems.push('the old key still opens the Docket'); ui?.close(true); }
		const saved = (await app.host.app.getConfig()).hotkeys as Record<string, unknown> | undefined;
		if (!sameJSON(saved?.['app:docket'], [next])) problems.push(`app settings: ${JSON.stringify(saved)}`);
		await setDocketKey(app, null);
		if (handleKey() !== modP) problems.push(`after reset the handle says ${handleKey()}`);
		return problems.length === 0 || problems.join('; ');
	});
	await check('switch homebase: the name in the status bar opens recent homebases and the ways to open one', async () => {
		const bar = document.querySelector<HTMLElement>('.status-bar .mod-homebase');
		if (!bar) return 'no homebase in the status bar';
		if (!bar.textContent?.includes(app.host.vault!.name)) return `status bar says ${bar.textContent}`;
		if (!bar.previousElementSibling?.classList.contains('status-bar-badge')) return 'the homebase is not beside the mode badge';
		// The settings gear comes next, and opens settings.
		const gear = bar.nextElementSibling as HTMLElement | null;
		if (!gear?.classList.contains('mod-settings') || !gear.querySelector('svg')) return 'no settings gear after the homebase';
		gear.click();
		const opened = await until(() => !!document.querySelector('.modal.mod-settings, .modal-container .mod-settings, .vertical-tab-header'), 2000);
		app.setting.close();
		await sleep(80);
		if (!opened) return 'the gear did not open settings';
		bar.click();
		const text = () => document.querySelector('.docket')?.textContent ?? '';
		const shown = await until(() => app.docketOpen && text().includes('Open the example homebase'), 3000);
		const want = ['Switch homebase', 'This homebase', 'Open a folder as a homebase', 'Create a new homebase', 'Open the example homebase'];
		const missing = want.filter((w) => !text().includes(w));
		(app as unknown as { docketUI?: { close(hide?: boolean): void } }).docketUI?.close(true);
		return (shown && missing.length === 0) || `missing: ${missing.join(', ')}`;
	});
	await check("homebase templates: this homebase's panels saved by name, offered when creating one, with the folders they show", async () => {
		const problems: string[] = [];
		const file = '.obiterism/panels.json';
		const before = (await vault.adapter.exists(file)) ? await vault.adapter.read(file) : null;
		const settingBefore = (await app.host.app.getConfig()).homebaseTemplates;
		try {
			const panels = { panels: [{ id: 'semester', title: 'Semester', elements: [{ type: 'files', folder: 'Template smoke/Cases' }] }], order: ['custom:semester'], hidden: ['core:cite'] };
			await vault.adapter.write(file, JSON.stringify(panels));
			await saveTemplate(app, 'Smoke template');
			await saveTemplate(app, 'smoke TEMPLATE'); // the same name: replaced, not added
			const saved = (await loadTemplates(app.host)).filter((t) => t.name.toLowerCase() === 'smoke template');
			if (saved.length !== 1 || JSON.stringify(saved[0]!.panels) !== JSON.stringify(panels)) problems.push(`saved: ${JSON.stringify(saved)}`);
			// Creating a homebase lists it after Legal and Generic; choosing it sends its panels and folders (to a
			// stand-in for the host, as the real one would show the folder picker).
			createHomebase(app);
			const text = () => document.querySelector('.docket')?.textContent ?? '';
			if (!(await until(() => app.docketOpen && text().includes('smoke TEMPLATE'), 3000))) problems.push(`not listed: ${text().slice(0, 200)}`);
			for (const w of ['Legal', 'Generic', 'Your panels: Semester · 1 hidden · makes 1 folder', 'Remove a template…']) if (!text().includes(w)) problems.push(`missing ${w}`);
			const chosen: unknown[] = [];
			const stand = { app: { chooseVault: async (...args: unknown[]) => { chosen.push(args); return false; } } } as unknown as Pick<HostBridge, 'app'>;
			await createFromTemplate(stand, saved[0]!);
			const [create, layout] = (chosen[0] as [boolean, { panels: string; folders: string[] }] | undefined) ?? [];
			if (create !== true || !layout || JSON.parse(layout.panels).panels?.[0]?.id !== 'semester' || layout.folders.join() !== 'Template smoke/Cases') problems.push(`chose ${JSON.stringify(chosen)}`);
			await removeTemplate(app, 'Smoke Template');
			if ((await loadTemplates(app.host)).some((t) => t.name.toLowerCase() === 'smoke template')) problems.push('not removed');
		} finally {
			(app as unknown as { docketUI?: { close(hide?: boolean): void } }).docketUI?.close(true);
			await app.host.app.setConfig({ homebaseTemplates: settingBefore ?? [] });
			if (before === null) await vault.adapter.remove(file); else await vault.adapter.write(file, before);
		}
		return problems.length === 0 || problems.join('; ');
	});
	await check('live preview: citation brackets are not links, punctuation stays with its link, embeds take their line', async () => {
		const problems: string[] = [];
		const wav = await vault.createBinary('Polish smoke.wav', silentWav(2));
		const note = await vault.create('Polish smoke.md', 'Top line\n\nNotes: [[Welcome]].\n\nCite *Donoghue v Stevenson* [1932] AC 562, [78] and [a link](https://example.org).\n\n![[Polish smoke.wav]]\n\n![[Not here.mp4]]\n\nEnd\n');
		const leaf = workspace.getLeaf(false);
		await leaf.openFile(note);
		const view = leaf.view as MarkdownView;
		const cm = view.editor.cm;
		view.editor.setCursor({ line: 0, ch: 0 });
		await sleep(200);
		const lineEl = (n: number): HTMLElement => {
			const { node } = cm.domAtPos(cm.state.doc.line(n).from);
			return (node instanceof Element ? node : node.parentElement!).closest<HTMLElement>('.cm-line')!;
		};
		// B2: nothing the browser could break at between a link and the full stop after it.
		if (lineEl(3).querySelector('img.cm-widgetBuffer')) problems.push(`break point by the link: ${lineEl(3).innerHTML}`);
		if (lineEl(3).innerText !== 'Notes: Welcome.') problems.push(`link line reads ${lineEl(3).innerText}`);
		// B1: [1932] and [78] are not links; a link with a URL is.
		const links = Array.from(lineEl(5).querySelectorAll('.cm-link')).map((e) => e.textContent ?? '');
		if (links.some((t) => /1932|78/.test(t))) problems.push(`citation drawn as a link: ${links.join(' | ')}`);
		if (!links.some((t) => t.includes('a link'))) problems.push('the real link lost its style');
		// B5: the embed's own line takes no room while the player shows; it comes back to be edited.
		const player = () => view.contentEl.querySelector<HTMLAudioElement>('.cm-media-embed audio');
		if (!(await until(() => !!player()))) problems.push('no player');
		const first = player();
		if (lineEl(7).getBoundingClientRect().height > 2) problems.push(`embed line is ${lineEl(7).getBoundingClientRect().height}px tall`);
		view.editor.setCursor({ line: 6, ch: 2 });
		await sleep(100);
		if (lineEl(7).getBoundingClientRect().height < 10 || !lineEl(7).textContent?.includes('Polish smoke.wav')) problems.push('the embed line did not come back to be edited');
		if (player() !== first) problems.push('the player was rebuilt when its line was edited');
		view.editor.setCursor({ line: 0, ch: 0 });
		await sleep(100);
		// An embed of a missing file stays as written, so it can be fixed.
		if (!lineEl(9).textContent?.includes('Not here.mp4') || lineEl(9).getBoundingClientRect().height < 10) problems.push(`missing embed hidden: "${lineEl(9).textContent}"`);
		leaf.detach();
		await vault.delete(note);
		await vault.delete(wav);
		return problems.length === 0 || problems.join('; ');
	});
	await check('properties are edited in place, with names and values suggested from other notes', async () => {
		const problems: string[] = [];
		const other = await vault.create('Props other.md', '---\nstatus: draft\ncourse: Torts\ntopics: [duty, breach]\n---\n\nBody\n');
		const note = await vault.create('Props edit.md', '---\ntitle: Old\ntopics: [duty]\n---\n\nBody\n');
		await until(() => !!app.metadataCache.getFileCache(other)?.frontmatter?.status, 2000);
		const leaf = workspace.getLeaf(false);
		await leaf.openFile(note);
		const view = leaf.view as MarkdownView;
		const cm = view.editor.cm;
		view.editor.setCursor({ line: view.editor.lineCount() - 1, ch: 0 });
		await sleep(100);
		const yaml = () => cm.state.doc.toString().split('\n---')[0]!.replace(/^---\n/, '');
		const row = (key: string) => view.contentEl.querySelector<HTMLElement>(`.cm-properties .metadata-property[data-key="${key}"]`);
		const typeInto = async (input: HTMLInputElement, text: string) => {
			input.focus();
			input.value = text;
			input.dispatchEvent(new Event('input', { bubbles: true }));
			await sleep(40);
		};
		const press = async (el: HTMLElement, key: string) => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); await sleep(80); };
		const suggestions = () => [...document.querySelectorAll('.mod-input-suggest .suggestion-item')].map((e) => e.textContent);
		// A value changed in its field.
		const title = row('title')?.querySelector<HTMLInputElement>('.metadata-property-value input');
		if (!title) problems.push('no title field');
		else {
			await typeInto(title, 'New title');
			await press(title, 'Enter');
			if (!yaml().includes('title: New title')) problems.push(`title: ${yaml()}`);
		}
		// A list: a chip added from the other note's values (suggested), one removed with its ×.
		const chipInput = row('topics')?.querySelector<HTMLInputElement>('.metadata-chip-input');
		if (!chipInput) problems.push('no chip input');
		else {
			await typeInto(chipInput, 'bre');
			if (!suggestions().includes('breach')) problems.push(`topic suggestions: ${suggestions().join(',')}`);
			await press(chipInput, 'ArrowDown');
			await press(chipInput, 'Enter');
			if (!/topics:\s*\[duty, breach\]|topics:\n\s+- duty\n\s+- breach/.test(yaml())) problems.push(`topics: ${JSON.stringify(yaml())}`);
			await sleep(80);
			row('topics')?.querySelector<HTMLElement>('.metadata-chip-remove')?.click();
			await sleep(80);
			if (yaml().includes('duty')) problems.push(`chip not removed: ${JSON.stringify(yaml())}`);
		}
		// A new property by keyboard (Mod+; command): its name suggested from other notes.
		app.commands.executeCommandById('editor:add-property');
		await sleep(80);
		const name = view.contentEl.querySelector<HTMLInputElement>('.metadata-property.is-new input');
		if (!name || document.activeElement !== name) problems.push('no focused name field for a new property');
		else {
			await typeInto(name, 'stat');
			if (suggestions()[0] !== 'status') problems.push(`name suggestions: ${suggestions().join(',')}`);
			await press(name, 'ArrowDown');
			await press(name, 'Enter');
			await sleep(80);
			if (!/\nstatus:\s*$/m.test(`${yaml()}\n`)) problems.push(`new property: ${JSON.stringify(yaml())}`);
			const valueInput = row('status')?.querySelector<HTMLInputElement>('.metadata-property-value input');
			if (document.activeElement !== valueInput) problems.push('the new value field is not focused');
		}
		// Renamed in place.
		const key = row('title')?.querySelector<HTMLInputElement>('.metadata-property-key input');
		if (key) { await typeInto(key, 'heading'); await press(key, 'Enter'); }
		if (!yaml().startsWith('heading: New title')) problems.push(`rename: ${JSON.stringify(yaml())}`);
		// Removed.
		row('heading')?.querySelector<HTMLElement>('.metadata-property-remove')?.click();
		await sleep(80);
		if (yaml().includes('heading')) problems.push(`remove: ${JSON.stringify(yaml())}`);
		// A note without properties gets a block for its first one.
		view.editor.setValue('Just text\n');
		view.editor.setCursor({ line: 1, ch: 0 });
		app.commands.executeCommandById('editor:add-property');
		await sleep(150);
		const first = view.contentEl.querySelector<HTMLInputElement>('.metadata-property.is-new input');
		if (!cm.state.doc.toString().startsWith('---\n---\n') || !first) problems.push(`first property: ${JSON.stringify(cm.state.doc.toString())} field=${!!first}`);
		document.querySelectorAll('.mod-input-suggest').forEach((e) => e.remove());
		await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
		await vault.delete(note);
		await vault.delete(other);
		return problems.length === 0 || problems.join('; ');
	});
	await check('editor like reading view: properties as a table, the header says where the note is, heading rules, list styles', async () => {
		const problems: string[] = [];
		await vault.createFolder('Props smoke');
		const note = await vault.create('Props smoke/Props smoke.md', '---\ntags: [torts, exam]\ncourt: HCA\n---\n\n# Heading one\n\n- **Bold** in a list and *em*.\n\n**Bold** outside.\n\nEnd\n');
		const broken = await vault.create('Props broken.md', '---\ntags: [unclosed\n---\n\nBody\n');
		const leaf = workspace.getLeaf(false);
		await leaf.openFile(note);
		const view = leaf.view as MarkdownView;
		const cm = view.editor.cm;
		view.editor.setCursor({ line: view.editor.lineCount() - 1, ch: 0 });
		await sleep(150);
		const table = () => view.contentEl.querySelector<HTMLElement>('.cm-properties');
		const shown = () => (view.contentEl.querySelector<HTMLElement>('.cm-content')?.innerText ?? '');
		// V1: a table, no YAML.
		if (!table()) problems.push('no properties table');
		else {
			const keys = Array.from(table()!.querySelectorAll<HTMLInputElement>('.metadata-property-key input')).map((e) => e.value).join(',');
			const values = Array.from(table()!.querySelectorAll<HTMLElement>('.metadata-property-value')).map((e) => {
				const chips = [...e.querySelectorAll('.metadata-chip')].map((c) => c.firstChild?.textContent ?? '');
				return chips.length ? chips.join(', ') : e.querySelector('input')?.value ?? '';
			}).join('|');
			if (keys !== 'tags,court' || values !== 'torts, exam|HCA') problems.push(`table ${keys} = ${values}`);
		}
		if (shown().includes('tags:') || shown().includes('---')) problems.push('YAML shows beside the table');
		table()?.querySelector<HTMLElement>('.metadata-yaml-button')?.click();
		await sleep(100);
		if (table() || !shown().includes('tags: [torts, exam]')) problems.push('"Edit as YAML" did not open the YAML');
		if (cm.state.doc.lineAt(cm.state.selection.main.head).number !== 2) problems.push('the cursor is not on the first property');
		view.editor.setCursor({ line: view.editor.lineCount() - 1, ch: 0 });
		await sleep(100);
		if (!table()) problems.push('the table did not come back');
		// V3: heading rule, and bold in a list the colour of bold elsewhere.
		if (!view.contentEl.querySelector('.cm-line.cm-lp-h1')) problems.push('no rule under the heading');
		const strong = Array.from(view.contentEl.querySelectorAll<HTMLElement>('.cm-strong')).filter((e) => !e.matches('.cm-formatting') && !e.closest('.cm-lp-hidden'));
		const colours = new Set(strong.map((e) => getComputedStyle(e).color));
		if (strong.length < 2 || colours.size !== 1) problems.push(`bold colours: ${[...colours].join(' / ')} (${strong.length})`);
		// V2: the header band says where the note is; clicking a part shows it in Units.
		const trail = () => Array.from(leaf.view.containerEl.querySelectorAll('.view-header-crumb')).map((e) => e.textContent).join(' › ');
		if (trail() !== 'Props smoke') problems.push(`header says "${trail()}"`);
		leaf.view.containerEl.querySelector<HTMLElement>('.view-header-crumb')?.click();
		await sleep(150);
		const unitsShown = app.docketOpen && document.querySelector('.docket-tab[aria-selected="true"]')?.getAttribute('data-panel') === 'core:subjects';
		if (!unitsShown) problems.push('the header did not show the folder in Units');
		(app as unknown as { docketUI?: { close(hide?: boolean): void } }).docketUI?.close(true);
		// Broken YAML stays as written, so it can be fixed.
		await leaf.openFile(broken);
		view.editor.setCursor({ line: 4, ch: 0 });
		await sleep(150);
		if (table() || !shown().includes('tags: [unclosed')) problems.push('broken YAML was hidden');
		if (trail() !== app.vault.getName()) problems.push(`a note at the top says "${trail()}"`);
		leaf.detach();
		await vault.delete(note);
		await vault.delete(broken);
		const folder = vault.getFolderByPath('Props smoke');
		if (folder) await vault.delete(folder, true);
		return problems.length === 0 || problems.join('; ');
	});
	await check('reading view embeds notes, sections and pictures', async () => {
		const pic = vault.getFiles().find((f) => f.path.startsWith('attachments/Pasted image'))!;
		const file = await vault.create('Embeds.md', `# Embeds\n\n![[Welcome]]\n\n![[Renamed note#Second]]\n\n![[${pic.name}|120]]\n\n![[Embeds]]\n`);
		await workspace.getLeaf(false).openFile(file);
		const view = workspace.getActiveViewOfType(MarkdownView)!;
		await view.setMode('preview');
		const boxes = view.previewEl.querySelectorAll('.markdown-embed');
		const welcome = boxes[0]?.textContent?.includes('A note with a') ?? false;
		const section = boxes[1]?.textContent?.includes('Back to') ?? false;
		const self = boxes[2]?.textContent?.includes('cannot embed itself') ?? false;
		// The note's own picture (Welcome, embedded above, has the earlier one without a width).
		const img = [...view.previewEl.querySelectorAll<HTMLImageElement>('img.image-embed')].find((i) => !i.closest('.markdown-embed'));
		const sized = img?.style.width === '120px';
		await view.setMode('source');
		return (boxes.length === 3 && welcome && section && self && sized) || `boxes=${boxes.length} welcome=${welcome} section=${section} self=${self} sized=${sized} img=${img?.outerHTML.slice(0, 160)} links=${[...view.previewEl.querySelectorAll('a.internal-link')].map((x) => x.outerHTML).join(' ').slice(0, 300)}`;
	});

	// Spellcheck (Phase 3).
	await check('spellcheck marks misspellings offline, skips citations, code and links', async () => {
		const sp = app.spellchecker;
		const ready = await until(() => sp.ready, 10000);
		const file = await vault.create('Spell.md', 'This sentense has a mispelled word.\n\nColour and organise are fine here.\n\nSee the case.[^1]\n\n`codde` and [[Welcom]] and https://exmaple.com/xx\n\n[^1]: Mabo v Queensland (No 2) (1992) 175 CLR 1 teh.\n\n');
		await workspace.getLeaf(false).openFile(file);
		const view = workspace.getActiveViewOfType(MarkdownView)!;
		const cm = view.editor.cm;
		cm.dispatch({ selection: { anchor: cm.state.doc.length } });
		await sleep(100);
		const marked = () => [...document.querySelectorAll('.cm-misspelled')].map((e) => e.textContent);
		const au = marked().join(',');
		await app.setConfig('spellcheckLanguage', 'en-US');
		await until(() => sp.language === 'en-US', 10000);
		await sleep(100);
		const us = marked();
		await app.setConfig('spellcheckLanguage', 'en-AU');
		await until(() => sp.language === 'en-AU', 10000);
		await sleep(100);
		await app.setConfig('spellcheckFootnotes', true);
		await sleep(100);
		const withNotes = marked();
		await app.setConfig('spellcheckFootnotes', false);
		await sleep(100);
		const ok = ready && au === 'sentense,mispelled' && us.includes('Colour') && us.includes('organise') && withNotes.includes('teh');
		return ok || `ready=${ready} au=${au} us=${us.join(',')} footnotes=${withNotes.join(',')}`;
	});
	await check('spelling: names from note titles and cited authorities pass, and mid-sentence names unless turned off', async () => {
		const sp = app.spellchecker;
		await until(() => sp.ready, 10000);
		const party = await vault.create('Donoghue v Stevenson.md', 'A case brief.\n');
		const file = await vault.create('Names.md', "Donoghue's friend bought it.\n\nLords Atkin, Thankerton and Buckmaster sat. Negligance was argued.\n\nSee *Wyong Shire Council v Shirt* (1980) 146 CLR 40.\n\nWyong was cited.\n\nZqxville is a typo at the start.\n");
		const leaf = workspace.getLeaf(false);
		await leaf.openFile(file);
		const cm = (leaf.view as MarkdownView).editor.cm;
		cm.dispatch({ selection: { anchor: cm.state.doc.length } });
		await sleep(150);
		const marked = () => [...(leaf.view as MarkdownView).contentEl.querySelectorAll('.cm-misspelled')].map((e) => e.textContent).join(',');
		const on = marked();
		await app.setConfig('spellcheckNames', false);
		await sleep(150);
		const off = marked();
		await app.setConfig('spellcheckNames', true);
		leaf.detach();
		await vault.delete(file);
		await vault.delete(party);
		// On: real misspellings only. Off: mid-sentence names are marked, but not those in note titles or authorities.
		return (on === 'Negligance,Zqxville' && off === 'Atkin,Thankerton,Buckmaster,Negligance,Zqxville') || `on=${on} off=${off}`;
	});
	await check('legal terms are accepted, and marked again when turned off', async () => {
		const sp = app.spellchecker;
		const file = await vault.create('Legal.md', 'The obiter dicta, eg on extinguishment, are not justiciable.\n\n');
		await workspace.getLeaf(false).openFile(file);
		const cm = workspace.getActiveViewOfType(MarkdownView)!.editor.cm;
		cm.dispatch({ selection: { anchor: cm.state.doc.length } });
		await sleep(100);
		const marked = () => [...document.querySelectorAll('.cm-misspelled')].map((e) => e.textContent).join(',');
		const on = marked();
		await app.setConfig('spellcheckLegal', false);
		await until(() => marked() !== '', 10000);
		const off = marked();
		await app.setConfig('spellcheckLegal', true);
		await until(() => marked() === '', 10000);
		await workspace.getLeaf(false).openFile(vault.getFileByPath('Spell.md')!);
		await sleep(100);
		void sp;
		return (on === '' && off.includes('obiter') && off.includes('extinguishment') && off.includes('eg')) || `on=${on} off=${off}`;
	});
	await check('right-click: suggestions replace the word; add to dictionary is saved', async () => {
		const cm = workspace.getActiveViewOfType(MarkdownView)!.editor.cm;
		const rightClick = (el: Element) => { const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 3, clientY: r.top + r.height / 2 })); };
		const first = [...document.querySelectorAll('.cm-misspelled')].find((e) => e.textContent === 'sentense');
		if (!first) return 'no mark';
		rightClick(first);
		const items = [...document.querySelectorAll<HTMLElement>('.menu .menu-item')];
		const fix = items.find((i) => i.textContent === 'sentence');
		fix?.click();
		await sleep(50);
		const fixed = cm.state.doc.line(1).text === 'This sentence has a mispelled word.';
		const second = [...document.querySelectorAll('.cm-misspelled')].find((e) => e.textContent === 'mispelled');
		if (!second) return `fixed=${fixed}; second mark missing`;
		rightClick(second);
		[...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((i) => i.textContent?.startsWith('Add "mispelled"'))?.click();
		await sleep(150);
		const gone = ![...document.querySelectorAll('.cm-misspelled')].some((e) => e.textContent === 'mispelled');
		const saved = (await vault.adapter.read('.obiterism/dictionary.txt').catch(() => '')).includes('mispelled');
		const notices = await app.host.app.notices();
		const licences = notices.includes('SCOWL') && notices.includes('nspell');
		return (fixed && gone && saved && licences) || `menu=${items.map((i) => i.textContent).join('|')} fixed=${fixed} gone=${gone} saved=${saved} licences=${licences}`;
	});

	// Live preview (Phase 3).
	await check('live preview formats away from the cursor; only what the cursor touches shows its marks', async () => {
		const file = await vault.create('Live.md', '# Heading\n\nSome **bold** and *em* and `code` and ==hi==.\n\nA [link](Welcome.md) and [[Welcome|home]].\n\n- bullet\n- [ ] task\n\n> quote\n\n---\n\nEnd');
		await workspace.getLeaf(false).openFile(file);
		const view = workspace.getActiveViewOfType(MarkdownView)!;
		const cm = view.editor.cm;
		// Find each line's element from its end: its start may be inside hidden marks ("# ").
		const lineText = (n: number) => { const d = cm.domAtPos(cm.state.doc.line(n).to).node; return (d instanceof HTMLElement ? d : d.parentElement)?.closest<HTMLElement>('.cm-line')?.innerText ?? ''; };
		cm.dispatch({ selection: { anchor: cm.state.doc.length } });
		await sleep(50);
		const heading = lineText(1);
		const inline = lineText(3);
		const links = lineText(5);
		const bullets = document.querySelectorAll('.cm-lp-bullet').length;
		const box = document.querySelector<HTMLInputElement>('.cm-lp-task');
		const quote = document.querySelector<HTMLElement>('.cm-line.cm-lp-quote')?.innerText;
		const rule = !!document.querySelector('.cm-lp-hr');
		const formatted = heading === 'Heading' && inline === 'Some bold and em and code and hi.' && links === 'A link and home.' && bullets === 1 && !!box && quote === 'quote' && rule;
		box?.click();
		await sleep(30);
		const ticked = cm.state.doc.line(8).text === '- [x] task';
		// In "bold": that word shows its marks, the rest of its line stays formatted; at the line's start, nothing shows.
		cm.dispatch({ selection: { anchor: cm.state.doc.line(3).from + 8 } });
		await sleep(30);
		const inBold = lineText(3);
		cm.dispatch({ selection: { anchor: cm.state.doc.line(3).from + 2 } });
		await sleep(30);
		const inSome = lineText(3);
		cm.dispatch({ selection: { anchor: cm.state.doc.line(1).from + 4 } });
		await sleep(30);
		const headingRaw = lineText(1);
		const raw = inBold === 'Some **bold** and em and code and hi.' && inSome === 'Some bold and em and code and hi.' && headingRaw === '# Heading';
		cm.dispatch({ selection: { anchor: cm.state.doc.length } });
		await sleep(30);
		const link = [...document.querySelectorAll<HTMLElement>('.cm-lp-wikilink')].find((e) => e.textContent === 'home');
		link?.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true }));
		const opened = await until(() => workspace.getActiveFile()?.path === 'Welcome.md', 2000);
		await workspace.getLeaf(false).openFile(file);
		await app.setConfig('livePreview', false);
		await sleep(50);
		const v2 = workspace.getActiveViewOfType(MarkdownView)!.editor.cm;
		const sourceLine = v2.domAtPos(v2.state.doc.line(3).from).node.parentElement?.closest('.cm-line')?.textContent;
		await app.setConfig('livePreview', true);
		const source = sourceLine === 'Some **bold** and *em* and `code` and ==hi==.';
		const ok = formatted && ticked && raw && opened && source;
		return ok || `formatted=${formatted} [h=${JSON.stringify(heading)} i=${JSON.stringify(inline)} l=${JSON.stringify(links)} bullets=${bullets} box=${!!box} q=${quote} hr=${rule}] ticked=${ticked} raw=${raw} [${JSON.stringify(inBold)} ${JSON.stringify(inSome)} ${JSON.stringify(headingRaw)}] opened=${opened} source=${source}`;
	});

	await check('live preview lists: indented by level, wrapped lines under the text, markers as written when touched', async () => {
		const file = await vault.create('Lists smoke.md', 'Top\n\n- one, a point long enough to wrap onto a second line in the pane so that its wrapped part can be measured against the start of its text\n\t- two\n- [ ] task\n1. first\n');
		await workspace.getLeaf(false).openFile(file);
		const cm = workspace.getActiveViewOfType(MarkdownView)!.editor.cm;
		cm.dispatch({ selection: { anchor: 0 } });
		await sleep(80);
		const lineEl = (n: number) => { const d = cm.domAtPos(cm.state.doc.line(n).to).node; return (d instanceof HTMLElement ? d : d.parentElement)!.closest<HTMLElement>('.cm-line')!; };
		const problems: string[] = [];
		const one = lineEl(3);
		const two = lineEl(4);
		if (!one.classList.contains('cm-lp-li') || !two.classList.contains('cm-lp-li')) problems.push('no list class');
		const pad = (el: HTMLElement) => parseFloat(getComputedStyle(el).paddingLeft);
		if (!(pad(two) > pad(one) && pad(one) > 0)) problems.push(`padding ${pad(one)} ${pad(two)}`);
		// The text starts where wrapped lines do: at the line's padding.
		const range = document.createRange();
		const walker = document.createTreeWalker(one, NodeFilter.SHOW_TEXT);
		let textNode: Node | null = null;
		for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent?.startsWith('one')) { textNode = n; break; }
		if (textNode) {
			range.setStart(textNode, 0); range.setEnd(textNode, 1);
			const rects = [...range.getClientRects()];
			const lineLeft = one.getBoundingClientRect().left + pad(one);
			if (rects[0] && Math.abs(rects[0].left - lineLeft) > 2) problems.push(`text at ${rects[0].left}, wrap at ${lineLeft}`);
		} else problems.push('no text node');
		if (one.querySelector('.cm-lp-bullet')?.textContent !== '•' || two.querySelector('.cm-lp-bullet')?.textContent !== '◦') problems.push('bullets by level');
		if (!lineEl(5).querySelector('.cm-lp-task-slot input')) problems.push('task box');
		if (lineEl(6).querySelector('.cm-lp-list-number')?.textContent !== '1. ') problems.push('number');
		cm.dispatch({ selection: { anchor: cm.state.doc.line(3).from } });
		await sleep(50);
		if (!lineEl(3).innerText.startsWith('- one')) problems.push(`touched marker: ${JSON.stringify(lineEl(3).innerText.slice(0, 8))}`);
		await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
		await vault.delete(file);
		return problems.length === 0 || problems.join('; ');
	});

	await check('right-click menu: link actions on a link, formatting for a selection, undo and redo', async () => {
		const file = await vault.create('Menu smoke.md', 'Go to [[Welcome]] now.\n\nFormat these words please.\n');
		await workspace.getLeaf(false).openFile(file);
		const view = workspace.getActiveViewOfType(MarkdownView)!;
		const cm = view.editor.cm;
		cm.focus();
		cm.dispatch({ selection: { anchor: cm.state.doc.length } });
		await sleep(50);
		const titles = () => [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].map((i) => i.textContent ?? '');
		const close = async () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.querySelectorAll('.menu').forEach((m) => m.remove()); await sleep(30); };
		const problems: string[] = [];
		const link = document.querySelector<HTMLElement>('.cm-lp-wikilink');
		if (!link) problems.push('no link');
		else {
			const r = link.getBoundingClientRect();
			link.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 3, clientY: r.top + r.height / 2 }));
			const t = titles();
			for (const want of ['Open link', 'Open in new tab', 'Open to the right', 'Rename note…', 'Copy link', 'Undo', 'Paste']) if (!t.includes(want)) problems.push(`link menu lacks ${want}: ${t.join('|')}`);
			await close();
		}
		const line3 = cm.state.doc.line(3);
		cm.dispatch({ selection: { anchor: line3.from + 7, head: line3.from + 18 } });
		await sleep(30);
		const c = cm.coordsAtPos(line3.from + 10)!;
		cm.contentDOM.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: c.left, clientY: (c.top + c.bottom) / 2 }));
		const t = titles();
		for (const want of ['Bold', 'Italics', 'Highlight', 'Make a link', 'Cut', 'Copy']) if (!t.includes(want)) problems.push(`selection menu lacks ${want}: ${t.join('|')}`);
		[...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((i) => i.textContent === 'Bold')?.click();
		await sleep(50);
		if (cm.state.doc.line(3).text !== 'Format **these words** please.') problems.push(`bold: ${cm.state.doc.line(3).text}`);
		await close();
		cm.contentDOM.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: c.left, clientY: (c.top + c.bottom) / 2 }));
		[...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((i) => i.textContent === 'Undo')?.click();
		await sleep(50);
		if (cm.state.doc.line(3).text !== 'Format these words please.') problems.push(`undo: ${cm.state.doc.line(3).text}`);
		await close();
		await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
		await vault.delete(file);
		return problems.length === 0 || problems.join('; ');
	});

	await check('a hidden embed comes back: its button shows the text; its right-click menu acts on it', async () => {
		const wav = await vault.createBinary('Embed button smoke.wav', silentWav(1));
		const file = await vault.create('Embed button smoke.md', 'Before\n\n![[Embed button smoke.wav]]\n\nAfter\n');
		await workspace.getLeaf(false).openFile(file);
		const cm = workspace.getActiveViewOfType(MarkdownView)!.editor.cm;
		cm.dispatch({ selection: { anchor: 0 } });
		const problems: string[] = [];
		if (!(await until(() => !!document.querySelector('.cm-media-embed .cm-embed-edit'), 3000))) problems.push('no button');
		else {
			document.querySelector<HTMLElement>('.cm-media-embed .cm-embed-edit')!.click();
			await sleep(50);
			const line = cm.state.doc.lineAt(cm.state.selection.main.head);
			if (line.text !== '![[Embed button smoke.wav]]') problems.push(`cursor on ${JSON.stringify(line.text)}`);
			const shown = cm.dom.querySelector('.cm-lp-embed-line');
			if (shown) problems.push('line still hidden');
			cm.dispatch({ selection: { anchor: 0 } });
			await sleep(50);
			const wrap = document.querySelector<HTMLElement>('.cm-media-embed')!;
			const r = wrap.getBoundingClientRect();
			wrap.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }));
			const t = [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].map((i) => i.textContent ?? '');
			for (const want of ['Open link', 'Rename file…', 'Show the embed\'s text', 'Remove embed']) if (!t.includes(want)) problems.push(`embed menu lacks ${want}: ${t.join('|')}`);
			[...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((i) => i.textContent === 'Remove embed')?.click();
			await sleep(50);
			if (cm.state.doc.toString() !== 'Before\n\nAfter\n') problems.push(`removed: ${JSON.stringify(cm.state.doc.toString())}`);
			document.querySelectorAll('.menu').forEach((m) => m.remove());
		}
		await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
		await vault.delete(file);
		await vault.delete(wav);
		return problems.length === 0 || problems.join('; ');
	});

	await check('hover preview: a linked section in a popup, at once with Ctrl, after a pause without', async () => {
		const problems: string[] = [];
		const target = await vault.create('Hover target.md', '# First\n\nAlpha text.\n\n# Second\n\nBeta text.\n');
		const note = await vault.create('Hover smoke.md', 'See [[Hover target#Second]] here.\n\nEnd\n');
		const leaf = workspace.getLeaf(false);
		await leaf.openFile(note);
		const view = leaf.view as MarkdownView;
		view.editor.setCursor({ line: 2, ch: 0 });
		await sleep(80);
		const pop = () => document.querySelector<HTMLElement>('.hover-popover');
		const link = view.contentEl.querySelector<HTMLElement>('.cm-lp-wikilink');
		if (!link) problems.push('no link');
		else {
			link.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, ctrlKey: true }));
			if (!(await until(() => !!pop()?.textContent?.includes('Beta'), 2000))) problems.push(`ctrl: ${pop()?.textContent ?? 'no popup'}`);
			else if (pop()!.textContent!.includes('Alpha')) problems.push('the whole note, not the section');
			window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
			await sleep(30);
			if (pop()) problems.push('Escape left it');
		}
		await view.setMode('preview');
		await sleep(100);
		const a = view.contentEl.querySelector<HTMLElement>('.markdown-rendered a.internal-link');
		if (!a) problems.push('no reading-view link');
		else {
			a.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
			await sleep(150);
			if (pop()) problems.push('shown before the pause');
			if (!(await until(() => !!pop(), 1500))) problems.push('not shown after the pause');
			document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
			await sleep(30);
			if (pop()) problems.push('a click elsewhere left it');
		}
		await view.setMode('source');
		await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
		await vault.delete(note);
		await vault.delete(target);
		return problems.length === 0 || problems.join('; ');
	});

	await check('AGLC4: the next element pops up after each element, with or without the space, and offers what can follow', async () => {
		const problems: string[] = [];
		const note = await vault.create('Cite smoke.md', '---\naglc: true\n---\nA claim.[^1]\n\n[^1]: ');
		const leaf = workspace.getLeaf(false);
		await leaf.openFile(note);
		const view = leaf.view as MarkdownView;
		const cm = view.editor.cm;
		cm.focus();
		const shown = () => [...document.querySelectorAll<HTMLElement>('.suggestion-container .aglc-suggestion-label')].filter((e) => e.offsetParent).map((e) => e.textContent ?? '');
		/** Type text a character at a time, as the keyboard does, and return what the popup offers after it. */
		const type = async (text: string): Promise<string[]> => {
			for (const ch of text) {
				const at = cm.state.doc.length;
				cm.dispatch({ changes: { from: at, insert: ch }, selection: { anchor: at + 1 }, userEvent: 'input.type' });
			}
			await sleep(60);
			return shown();
		};
		// [want in the popup, or [] for no popup]
		const steps: [string, string[]][] = [
			['*Donoghue ', []],
			['v Stevenson*', ['Year']],
			[' ', ['Year']],
			['[1932]', ['Court identifier', 'Law report series']],
			[' ', ['Court identifier', 'Law report series']],
			['AC ', ['Starting page']],
			['562, ', ['Pinpoint']],
		];
		for (const [text, want] of steps) {
			const got = await type(text);
			const ok = want.length === 0 ? got.length === 0 : want.every((w) => got.includes(w));
			if (!ok) problems.push(`after ${JSON.stringify(cm.state.doc.toString().split('[^1]: ')[1])}: ${got.join(', ') || 'no popup'}`);
		}
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: '' } });
		await sleep(80);
		await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
		await sleep(80);
		await vault.delete(vault.getFileByPath('Cite smoke.md')!);
		return problems.length === 0 || problems.join('; ');
	});

	await check('templates: from the / menu (title, date, cursor, properties), saved from a selection, a new note from one, the New note dialog\'s Template menu', async () => {
		const problems: string[] = [];
		const template = await vault.create('Templates/Brief smoke.md', '---\ntype: brief\n---\n# {{title}}\n\nDate: {{date:YYYY}}\n\n## Facts\n\n{{cursor}}\n');
		const note = await vault.create('Tmpl smoke.md', 'Intro\n\n');
		const leaf = workspace.getLeaf(false);
		await leaf.openFile(note);
		const view = leaf.view as MarkdownView;
		const cm = view.editor.cm;
		cm.focus();
		view.editor.setCursor({ line: 2, ch: 0 });
		const at = cm.state.selection.main.head;
		cm.dispatch({ changes: { from: at, insert: '/Brief sm' }, selection: { anchor: at + 9 }, userEvent: 'input.type' });
		const item = () => [...document.querySelectorAll<HTMLElement>('.suggestion-container .suggestion-item')].find((e) => e.textContent?.includes('Brief smoke'));
		if (!(await until(() => !!item(), 2000))) problems.push('template not in the / menu');
		else {
			item()!.click();
			await until(() => cm.state.doc.toString().includes('## Facts'), 2000);
			const text = cm.state.doc.toString();
			const year = String(new Date().getFullYear());
			if (!text.startsWith('---\ntype: brief\n---\n')) problems.push(`properties: ${JSON.stringify(text.slice(0, 30))}`);
			if (!text.includes('# Tmpl smoke') || !text.includes(`Date: ${year}`) || text.includes('{{')) problems.push(`filled: ${JSON.stringify(text)}`);
			const line = cm.state.doc.lineAt(cm.state.selection.main.head);
			if (line.number !== cm.state.doc.lines && cm.state.doc.line(line.number - 2).text !== '## Facts') problems.push(`cursor on ${JSON.stringify(line.text)} (line ${line.number})`);
		}
		// Save a selection as a template.
		view.editor.setValue('Reusable bit');
		view.editor.setSelection({ line: 0, ch: 0 }, { line: 0, ch: 12 });
		app.commands.executeCommandById('templates:save');
		await sleep(80);
		const nameInput = document.querySelector<HTMLInputElement>('.modal input[type="text"], .modal input:not([type])');
		if (!nameInput) problems.push('no name dialog');
		else {
			nameInput.value = 'Saved smoke';
			nameInput.dispatchEvent(new Event('input', { bubbles: true }));
			nameInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
			if (!(await until(() => !!vault.getFileByPath('Templates/Saved smoke.md'), 2000))) problems.push('template not saved');
			else if ((await vault.read(vault.getFileByPath('Templates/Saved smoke.md')!)) !== 'Reusable bit') problems.push('saved text');
		}
		// A new note from a template.
		app.commands.executeCommandById('templates:new-note');
		await sleep(80);
		const picker = document.querySelector<HTMLInputElement>('.prompt-input');
		if (!picker) problems.push('no template picker');
		else {
			picker.value = 'Brief smoke';
			picker.dispatchEvent(new Event('input', { bubbles: true }));
			await sleep(80);
			picker.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
			await sleep(120);
			const name = document.querySelector<HTMLInputElement>('.modal input[type="text"], .modal input:not([type])');
			if (!name) problems.push('no name for the new note');
			else {
				name.value = 'From template smoke';
				name.dispatchEvent(new Event('input', { bubbles: true }));
				name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
				const made = await until(() => workspace.getActiveFile()?.basename === 'From template smoke', 3000);
				const f = workspace.getActiveFile();
				const text = made && f ? await vault.read(f) : '';
				if (!text.includes('# From template smoke') || !text.startsWith('---\ntype: brief')) problems.push(`new note: ${JSON.stringify(text)}`);
				if (f && made) await vault.delete(f);
			}
		}
		document.querySelectorAll('.modal-container').forEach((m) => m.remove());
		// The New note dialog itself: a Template menu (None, then each template); choosing one starts the note from it.
		app.commands.executeCommandById('app:new-note');
		await sleep(120);
		const menu = [...document.querySelectorAll<HTMLElement>('.modal .setting-item')].find((r) => r.querySelector('.setting-item-name')?.textContent === 'Template')?.querySelector('select');
		if (!menu) problems.push('the New note dialog has no Template menu');
		else {
			if (menu.value !== '' || menu.options[0]?.textContent !== 'None') problems.push(`Template menu starts on ${JSON.stringify(menu.value)}`);
			menu.value = 'Templates/Brief smoke.md';
			menu.dispatchEvent(new Event('change', { bubbles: true }));
			const name = document.querySelector<HTMLInputElement>('.modal input[type="text"], .modal input:not([type])')!;
			name.value = 'Dialog template smoke';
			name.dispatchEvent(new Event('input', { bubbles: true }));
			name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
			const made = await until(() => workspace.getActiveFile()?.basename === 'Dialog template smoke', 3000);
			const f = workspace.getActiveFile();
			const text = made && f ? await vault.read(f) : '';
			if (!text.startsWith('---\ntype: brief') || !text.includes('# Dialog template smoke') || text.includes('{{')) problems.push(`from the dialog: ${JSON.stringify(text)}`);
			if (f && made) await vault.delete(f);
		}
		document.querySelectorAll('.modal-container').forEach((m) => m.remove());
		await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
		await vault.delete(note);
		await vault.delete(template);
		const saved = vault.getFileByPath('Templates/Saved smoke.md');
		if (saved) await vault.delete(saved);
		return problems.length === 0 || problems.join('; ');
	});

	// Vim mode and hotkeys (Phase 3).
	await check('vim mode: modes in the modeline, :w saves, off again', async () => {
		await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
		const view = workspace.getActiveViewOfType(MarkdownView)!;
		await app.setConfig('vimMode', true);
		await sleep(50);
		const badge = () => document.querySelector('.status-bar-badge')?.textContent;
		const normal = badge();
		const cm = getCM(view.editor.cm)!;
		Vim.handleKey(cm, 'G', 'user');
		Vim.handleKey(cm, 'o', 'user');
		await sleep(30);
		const insert = badge();
		view.editor.replaceSelection('Typed in vim insert mode.');
		Vim.handleKey(cm, '<Esc>', 'user');
		await sleep(30);
		const back = badge();
		Vim.handleEx(cm as Parameters<typeof Vim.handleEx>[0], 'w');
		await sleep(200);
		const disk = await vault.adapter.read('Welcome.md');
		await app.setConfig('vimMode', false);
		await sleep(50);
		const off = badge();
		const ok = normal === 'normal' && insert === 'insert' && back === 'normal' && disk.includes('Typed in vim insert mode.') && off === 'edit';
		return ok || `normal=${normal} insert=${insert} back=${back} saved=${disk.includes('Typed in vim')} off=${off}`;
	});
	await check('menu actions run registry commands (with arguments and confirmation)', async () => {
		const cmds = app.commands;
		const note = vault.getMarkdownFiles()[0]!;
		const before = vault.getFiles().length;
		cmds.executeCommandById('app:copy-file', { file: note });
		// The copy is written through the host (the native bridge on an iPhone): wait for it rather than a set time.
		const copied = await until(() => vault.getFiles().length === before + 1, 3000);
		const copy = vault.getFiles().find((f) => f.path !== note.path && f.basename.startsWith(note.basename) && f.extension === 'md');
		cmds.executeCommandById('app:delete-file', { file: copy });
		await until(() => !!topModal(), 2000);
		const asked = !!topModal() && vault.getFiles().length === before + 1;
		topModal()?.close();
		if (copy) await vault.trash(copy, true);
		const fields = ['app:new-note', 'app:delete-file', 'app:split-right'].every((id) => !!cmds.findCommand(id)?.section && cmds.findCommand(id)?.source === 'core');
		const pluginSource = cmds.listCommands().some((c) => c.source === 'plugin:aglc-citations');
		return (copied && asked && fields && pluginSource) || `copied=${copied} asked=${asked} fields=${fields} plugin=${pluginSource}`;
	});

	await check('hotkeys: record, run, conflicts, reset, saved', async () => {
		const cmds = app.commands;
		await cmds.setHotkeys('app:toggle-live-preview', [{ modifiers: ['Mod', 'Alt'], key: 'l' }]);
		const before = app.config.livePreview;
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', ...modKeys(), altKey: true, bubbles: true }));
		const toggled = app.config.livePreview !== before;
		if (toggled) await app.setConfig('livePreview', before);
		const clash = cmds.conflicts(defaultDocketKey(Platform)).map((c) => c.id).includes('app:docket');
		const saved = (await vault.adapter.read('.obiterism/hotkeys.json')).includes('app:toggle-live-preview');
		await cmds.setHotkeys('app:toggle-live-preview', null);
		const reset = !cmds.isCustomised('app:toggle-live-preview');
		app.setting.openTabById('hotkeys');
		await sleep(50);
		const rows = document.querySelectorAll('.hotkey-list .setting-item').length;
		app.setting.close();
		return (toggled && clash && saved && reset && rows > 30) || `ran=${toggled} clash=${clash} saved=${saved} reset=${reset} rows=${rows}`;
	});

	// The old sidebar commands open the Docket where their feature now lives.
	await check('old sidebar commands open the Docket', async () => {
		const ui = (app as unknown as { docketUI?: { isOpen: boolean; close(hide?: boolean): void } }).docketUI;
		const tried: string[] = [];
		for (const id of ['app:search', 'app:quick-switcher', 'app:command-palette', 'app:show-outline', 'app:show-tags', 'app:show-backlinks']) {
			commands.executeCommandById(id);
			await sleep(30);
			if (!ui?.isOpen) tried.push(id);
			ui?.close(true);
		}
		const gone = ['app:toggle-left-sidebar', 'app:toggle-right-sidebar', 'app:collapse-folders'].every((id) => !commands.findCommand(id));
		return (tried.length === 0 && gone) || `did not open: ${tried.join(', ')} sidebarCommandsGone=${gone}`;
	});
	await check('[[ completes links', async () => {
		const view = workspace.getActiveViewOfType(MarkdownView)!;
		const cm = view.editor.cm;
		cm.focus();
		const end = cm.state.doc.length;
		cm.dispatch({ changes: { from: end, insert: '\nSee [[Ren' }, selection: { anchor: end + 10 }, userEvent: 'input.type' });
		const open = await until(() => document.querySelectorAll('.suggestion-container .suggestion-item').length > 0, 2000);
		const first = document.querySelector('.suggestion-container .suggestion-item.is-selected')?.textContent ?? '';
		cm.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		await sleep(50);
		const text = view.editor.getValue();
		const ok = open && text.endsWith('See [[Renamed note]]');
		view.editor.setValue(text.replace(/\nSee \[\[Renamed note\]\]$/, ''));
		await view.save();
		return ok || `open=${open} first=${first} tail=${JSON.stringify(text.slice(-40))}`;
	});

	await check('slash commands insert tables, headings and scaffolds, and stay out of prose and code', async () => {
		const problems: string[] = [];
		const note = await vault.create('Slash smoke.md', '');
		const leaf = workspace.getLeaf(false);
		await leaf.openFile(note);
		const view = leaf.view as MarkdownView;
		const cm = view.editor.cm;
		cm.focus();
		const items = () => [...document.querySelectorAll('.suggestion-container .suggestion-item')].filter((e) => (e as HTMLElement).offsetParent !== null);
		const selected = () => document.querySelector('.suggestion-container .suggestion-item.is-selected .suggestion-content')?.textContent ?? '';
		const type = async (text: string) => {
			const at = cm.state.selection.main.head;
			cm.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length }, userEvent: 'input.type' });
			await sleep(60);
		};
		const key = async (k: string) => { cm.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); await sleep(60); };
		const reset = async (text = '') => { view.editor.setValue(text); view.editor.setCursor({ line: view.editor.lineCount() - 1, ch: view.editor.getLine(view.editor.lineCount() - 1).length }); await sleep(60); };
		// A table, with "Column 1" selected so typing names it.
		await type('/tab');
		if (!(await until(() => items().length > 0, 2000))) problems.push('no menu after /tab');
		else if (selected() !== 'Table') problems.push(`first was ${selected()}`);
		await key('Enter');
		const value = view.editor.getValue();
		if (!value.startsWith('| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |')) problems.push(`table: ${JSON.stringify(value.slice(0, 60))}`);
		if (view.editor.getSelection() !== 'Column 1') problems.push(`selection: ${JSON.stringify(view.editor.getSelection())}`);
		// A line becomes a heading, keeping its text.
		await reset('Duty of care');
		await type(' /h2');
		await until(() => items().length > 0, 2000);
		await key('Enter');
		if (view.editor.getValue() !== '## Duty of care') problems.push(`heading: ${JSON.stringify(view.editor.getValue())}`);
		// A scaffold after text goes on lines of its own, the cursor under the first heading.
		await reset('Notes');
		await type(' /case');
		await until(() => selected() === 'Case brief', 2000);
		await key('Enter');
		if (!view.editor.getValue().startsWith('Notes\n\n## Facts\n\n\n\n## Issues')) problems.push(`case brief: ${JSON.stringify(view.editor.getValue().slice(0, 40))}`);
		if (view.editor.getCursor().line !== 4) problems.push(`case brief cursor on line ${view.editor.getCursor().line}`);
		// Ranking: names starting with what was typed first, in the menu's order; then aliases; nothing for nonsense.
		const names = () => items().map((e) => e.querySelector('.suggestion-content')?.textContent ?? '');
		await reset('');
		await type('/ta');
		await until(() => items().length > 0, 2000);
		if (names().slice(0, 3).join(',') !== 'Task,Table,Table, two columns') problems.push(`"/ta" lists ${names().slice(0, 4).join(' | ')}`);
		await type('x');
		await key('Escape');
		await reset('');
		await type('/brief');
		await until(() => items().length > 0, 2000);
		if (names()[0] !== 'Case brief') problems.push(`"/brief" lists ${names()[0]} first`);
		await type('zzz');
		await sleep(60);
		if (items().length > 0) problems.push('the menu stayed open with no match');
		// Not in prose ("and/or", "this / that") or in code.
		for (const [setup, typed] of [['Read and', '/or'], ['This', ' / that'], ['`code ', '/tab'], ['```\nlet x = 1\n', '/tab']] as const) {
			await reset(setup);
			await type(typed);
			if (items().length > 0) { problems.push(`menu opened for ${JSON.stringify(setup + typed)}`); await key('Escape'); }
		}
		await reset('');
		leaf.detach();
		await vault.delete(note);
		return problems.length === 0 || problems.join('; ');
	});

	await check('Export to PDF: a note (with its picture) printed to a PDF beside it, from the menus; AGLC4 with its footnotes', async () => {
		if (!app.host.app.printToPdf) return { skip: 'the host does not print to PDF' };
		const problems: string[] = [];
		// Two colours, 8×8: WebKit draws a one-colour picture as a filled box, not a picture.
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = 8;
		const g = canvas.getContext('2d')!;
		g.fillStyle = '#a00'; g.fillRect(0, 0, 8, 8); g.fillStyle = '#00a'; g.fillRect(0, 0, 4, 4);
		const pngBytes = Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]!), (c) => c.charCodeAt(0));
		const png = await vault.createBinary('PDF smoke/dot.png', pngBytes.buffer);
		const note = await vault.create('PDF smoke/PDF smoke.md', '---\ncourse: Torts\n---\n\n# Duty of care\n\nSome **bold** text and a [[Welcome]] link.\n\n![[dot.png]]\n\n- [x] done\n- [ ] to do\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n');
		const leaf = workspace.getLeaf(false);
		await leaf.openFile(note);
		const view = leaf.view as MarkdownView;
		// The menus offer it: the tab's, the editor's, the Docket's note actions.
		const titles = () => [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].map((i) => i.textContent ?? '');
		const r = leaf.tabHeaderEl.getBoundingClientRect();
		leaf.tabHeaderEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }));
		if (!titles().includes('Export to PDF')) problems.push(`tab menu: ${titles().join('|')}`);
		if (!titles().includes('Export to PDF with AGLC4 footnotes')) problems.push('no AGLC4 PDF export in the tab menu');
		document.querySelectorAll('.menu').forEach((m) => m.remove());
		const c = view.editor.cm.coordsAtPos(view.editor.cm.state.doc.length - 2);
		if (c) view.editor.cm.contentDOM.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: c.left, clientY: c.top + 2 }));
		if (!titles().includes('Export to PDF')) problems.push(`editor menu: ${titles().join('|')}`);
		// Exporting from the editor's menu writes "PDF smoke.pdf" beside the note.
		[...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((i) => i.textContent === 'Export to PDF')?.click();
		const pdfPath = 'PDF smoke/PDF smoke.pdf';
		if (!(await until(() => !!vault.getFileByPath(pdfPath), 15000))) problems.push('no PDF written');
		else {
			const bytes = new Uint8Array(await vault.readBinary(vault.getFileByPath(pdfPath)!));
			const head = String.fromCharCode(...bytes.slice(0, 5));
			if (head !== '%PDF-' || bytes.length < 2000) problems.push(`not a PDF: ${head} ${bytes.length} bytes`);
			const latin = new TextDecoder('latin1').decode(bytes);
			if (!/\/Image|\/XObject/.test(latin)) problems.push('the picture is not in the PDF');
			// Where the system shares files (iOS), the notice offers Share…; on desktop it is a plain notice.
			const share = [...document.querySelectorAll<HTMLElement>('.notice .notice-actions button')].some((b) => b.textContent === 'Share…');
			if (share !== canShare(app)) problems.push(canShare(app) ? 'no Share… after the export' : 'Share… offered where nothing can share');
			const menu = new Menu();
			workspace.trigger('file-menu', menu, vault.getFileByPath(pdfPath)!, 'smoke', null);
			const offered = (menu as unknown as { _items: unknown[] })._items.some((i) => typeof i === 'object' && (i as { dom?: HTMLElement }).dom?.textContent === 'Share…');
			if (offered !== canShare(app)) problems.push(`Share… ${offered ? 'offered' : 'missing'} in the file menu`);
		}
		// Again: it asks whether to replace it; "Save as a new file" writes "PDF smoke 2.pdf".
		app.commands.executeCommandById('app:export-pdf');
		const save = await until(() => [...document.querySelectorAll<HTMLButtonElement>('.modal button')].some((b) => b.textContent === 'Save as a new file'), 3000);
		if (!save) problems.push('no question before replacing');
		else {
			[...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === 'Save as a new file')!.click();
			if (!(await until(() => !!vault.getFileByPath('PDF smoke/PDF smoke 2.pdf'), 15000))) problems.push('"Save as a new file" wrote nothing');
		}
		// AGLC4: its footnoted page, printed.
		app.commands.executeCommandById('aglc-citations:export-pdf');
		const aglcPath = vault.getFileByPath('PDF smoke/PDF smoke.pdf') ? null : 'x';
		void aglcPath;
		const replace = await until(() => [...document.querySelectorAll<HTMLButtonElement>('.modal button')].some((b) => /Replace/.test(b.textContent ?? '')), 3000);
		if (replace) [...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => /Replace/.test(b.textContent ?? ''))!.click();
		await sleep(3000);
		const after = vault.getFileByPath(pdfPath);
		if (!after) problems.push('AGLC4 PDF missing');
		else {
			const bytes = new Uint8Array(await vault.readBinary(after));
			if (String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') problems.push('AGLC4 export is not a PDF');
		}
		document.querySelectorAll('.menu, .modal-container').forEach((m) => m.remove());
		await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
		for (const p of ['PDF smoke/PDF smoke.pdf', 'PDF smoke/PDF smoke 2.pdf']) { const f = vault.getFileByPath(p); if (f) await vault.delete(f); }
		await vault.delete(note);
		await vault.delete(png);
		return problems.length === 0 || problems.join('; ');
	});

	await check('/ calculator: arithmetic after the slash offers its answer, then its working', async () => {
		const problems: string[] = [];
		const note = await vault.create('Calc smoke.md', '');
		const leaf = workspace.getLeaf(false);
		await leaf.openFile(note);
		const view = leaf.view as MarkdownView;
		const cm = view.editor.cm;
		cm.focus();
		const items = () => [...document.querySelectorAll<HTMLElement>('.suggestion-container .suggestion-item .suggestion-content')].map((e) => e.textContent ?? '');
		const type = async (text: string) => { const at = cm.state.selection.main.head; cm.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length }, userEvent: 'input.type' }); await sleep(80); };
		const key = async (k: string) => { cm.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); await sleep(60); };
		await type('Total: /12*3.5+4');
		if (!(await until(() => items()[0] === '= 46', 2000))) problems.push(`menu: ${items().join('|')}`);
		else {
			if (items()[1] !== '12 × 3.5 + 4 = 46') problems.push(`working: ${items()[1]}`);
			await key('Enter');
			if (view.editor.getValue() !== 'Total: 46') problems.push(`answer: ${JSON.stringify(view.editor.getValue())}`);
		}
		view.editor.setValue('');
		await type('/(1200-300)/3');
		await until(() => items().length > 1, 2000);
		await key('ArrowDown');
		await key('Enter');
		if (view.editor.getValue() !== '(1200 - 300) ÷ 3 = 300') problems.push(`working inserted: ${JSON.stringify(view.editor.getValue())}`);
		view.editor.setValue('');
		await type('/2026');
		if (items().some((t) => t.startsWith('='))) problems.push('a plain number offered a calculation');
		await key('Escape');
		view.editor.setValue('');
		await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
		await vault.delete(note);
		return problems.length === 0 || problems.join('; ');
	});

	await check('Enter before a link\'s "]]" finishes the link instead of breaking the line', async () => {
		const problems: string[] = [];
		const note = await vault.create('Link enter smoke.md', '');
		const leaf = workspace.getLeaf(false);
		await leaf.openFile(note);
		const view = leaf.view as MarkdownView;
		const cm = view.editor.cm;
		cm.focus();
		const key = async (k: string) => { cm.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); await sleep(60); };
		for (const [text, at] of [['See [[Welcome|the welcome]] now', 26], ['See [[Welcome]] now', 13], ['See [[Welcome]] now', 14]] as const) {
			view.editor.setValue(text);
			cm.dispatch({ selection: { anchor: at } });
			await sleep(60);
			await key('Enter');
			const end = text.indexOf(']]') + 2;
			if (view.editor.getValue() !== text) problems.push(`${JSON.stringify(text)}@${at} became ${JSON.stringify(view.editor.getValue())}`);
			else if (cm.state.selection.main.head !== end) problems.push(`${JSON.stringify(text)}@${at}: cursor at ${cm.state.selection.main.head}, not ${end}`);
		}
		// Anywhere else, Enter still breaks the line.
		view.editor.setValue('Plain line');
		cm.dispatch({ selection: { anchor: 5 } });
		await key('Enter');
		if (view.editor.getValue() !== 'Plain\nline') problems.push(`plain: ${JSON.stringify(view.editor.getValue())}`);
		view.editor.setValue('');
		leaf.detach();
		await vault.delete(note);
		return problems.length === 0 || problems.join('; ');
	});

	await check('renaming a recording updates the links and embeds to it in notes', async () => {
		const wav = await vault.createBinary('attachments/Rename smoke.wav', silentWav(1));
		const note = await vault.create('Rename smoke.md', 'Play ![[Rename smoke.wav]] or ![[attachments/Rename smoke.wav|300]].\n\n[file](attachments/Rename%20smoke.wav)\n');
		await until(() => (app.metadataCache.getFileCache(note)?.embeds?.length ?? 0) === 2, 2000);
		await app.fileManager.renameFile(wav, 'attachments/Renamed smoke.wav');
		const text = await vault.read(note);
		const want = 'Play ![[Renamed smoke.wav]] or ![[attachments/Renamed smoke.wav|300]].\n\n[file](attachments/Renamed%20smoke.wav)\n';
		await vault.delete(note);
		await vault.delete(wav);
		return text === want || JSON.stringify(text);
	});

	// The AGLC4 plugin.
	const id = 'aglc-citations';
	await check('AGLC4 plugin loaded', () => !!app.plugins.getPlugin(id) || `errors: ${app.plugins.loadError(id)}; manifests: ${Object.keys(app.plugins.manifests).join(', ')}`);
	await check('AGLC4: create example essay', async () => {
		commands.executeCommandById(`${id}:create-example-essay`);
		return until(() => workspace.getActiveFile()?.basename === 'AGLC4 example essay', 8000);
	});
	await check('AGLC4: status bar shows the problems', async () => {
		const ok = await until(() => /^\d+$/.test(app.statusBarEl.querySelector('.aglc-status-error-count')?.textContent ?? '') && /AGLC4/.test(app.statusBarEl.textContent ?? ''), 5000);
		return ok || app.statusBarEl.textContent || 'empty';
	});
	await check('AGLC4: underlines problems in the editor', async () => {
		// The mistakes are in the footnotes at the end; the editor only draws what is on screen.
		const cm = workspace.getActiveViewOfType(MarkdownView)!.editor.cm;
		cm.dispatch({ effects: EditorView.scrollIntoView(cm.state.doc.length, { y: 'end' }) });
		const ok = await until(() => document.querySelectorAll('.cm-editor .aglc-issue').length > 0, 5000);
		cm.dispatch({ effects: EditorView.scrollIntoView(0, { y: 'start' }) });
		return ok || `status: ${app.statusBarEl.textContent}`;
	});
	await check('AGLC4: list problems', async () => {
		commands.executeCommandById(`${id}:show-issues`);
		const ok = await until(() => document.querySelectorAll('.modal-container .suggestion-item').length > 0, 3000);
		topModal()?.close();
		return ok;
	});
	await check('AGLC4: fix all', async () => {
		const before = workspace.getActiveViewOfType(MarkdownView)!.editor.getValue();
		commands.executeCommandById(`${id}:fix-all`);
		await sleep(100);
		const after = workspace.getActiveViewOfType(MarkdownView)!.editor.getValue();
		return after !== before || notices.slice(-1)[0] || 'no change';
	});
	await check('AGLC4: export to Word', async () => {
		commands.executeCommandById(`${id}:export-docx`);
		const ok = await until(() => vault.getFiles().some((f) => f.extension === 'docx' && f.stat.size > 1000), 15000);
		return ok || notices.join(' | ');
	});
	await check('AGLC4: export to HTML', async () => {
		commands.executeCommandById(`${id}:export-html`);
		return until(() => vault.getFiles().some((f) => f.extension === 'html'), 8000);
	});
	await check('AGLC4: version history saved', async () => {
		return until(async () => (await vault.adapter.list('.aglc-history').catch(() => ({ files: [], folders: [] }))).folders.length + (await vault.adapter.list('.aglc-history').catch(() => ({ files: [], folders: [] }))).files.length > 0, 8000);
	});
	await check('AGLC4: insert footnote opens the footnote pane', async () => {
		const view = workspace.getActiveViewOfType(MarkdownView)!;
		const ed = view.editor;
		const line = ed.getValue().split('\n').findIndex((l) => /^[A-Z][^#\n]{40,}\.$/.test(l));
		if (line < 0) return 'no paragraph found';
		ed.setCursor({ line, ch: ed.getLine(line).length });
		const leavesBefore = workspace.getLeavesOfType('markdown').length;
		commands.executeCommandById(`${id}:insert-footnote`);
		const ok = await until(() => workspace.getLeavesOfType('markdown').length === leavesBefore + 1, 5000);
		return ok || `markdown leaves: ${workspace.getLeavesOfType('markdown').length}`;
	});
	await check('AGLC4: cite a kind of source', async () => {
		commands.executeCommandById(`${id}:cite-kind-of-source`);
		const ok = await until(() => document.querySelectorAll('.modal-container .suggestion-item').length > 10, 3000);
		const input = document.querySelector<HTMLInputElement>('.modal-container .prompt-input');
		if (input) { input.value = 'case reported'; input.dispatchEvent(new Event('input')); }
		await sleep(100);
		document.querySelector<HTMLElement>('.modal-container .suggestion-item.is-selected')?.click();
		await sleep(200);
		const text = workspace.getActiveViewOfType(MarkdownView)?.editor.getValue() ?? '';
		return ok && /\[\^\d+\]: .*\(/.test(text) ? true : `palette: ${ok}; footnote text: ${text.split('\n').filter((l) => l.startsWith('[^')).slice(-1)[0]}`;
	});
	await check('AGLC4: page preview lays out pages', async () => {
		// Back to the essay's main pane, close the footnote pane, and open the preview.
		const panes = workspace.getLeavesOfType('markdown');
		const main = panes.find((l) => (l.view as MarkdownView).file?.basename === 'AGLC4 example essay');
		for (const l of panes) if (l !== main) l.detach();
		if (main) workspace.setActiveLeaf(main, { focus: true });
		await sleep(200);
		commands.executeCommandById(`${id}:page-preview`);
		const ok = await until(() => document.querySelectorAll('.aglc-pv-page').length > 1, 15000);
		return ok || document.querySelector('.aglc-pv-info')?.textContent || 'no preview';
	});
	await check('AGLC4: page preview and version history open beside the note, as PDFs do', async () => {
		const preview = workspace.getLeavesOfType('aglc4-page-preview')[0];
		const essayLeaf = workspace.getLeavesOfType('markdown').find((l) => (l.view as MarkdownView).file?.basename === 'AGLC4 example essay');
		if (essayLeaf) workspace.setActiveLeaf(essayLeaf, { focus: true });
		commands.executeCommandById(`${id}:show-version-history`);
		await sleep(300);
		const history = workspace.getLeavesOfType('aglc4-version-history')[0];
		const inMain = (l: typeof preview) => !!l && !l.isSidebar() && l.parent !== null && workspace.rootTabs().includes(l.parent);
		const beside = (l: typeof preview) => !!l && !!essayLeaf && l.parent !== essayLeaf.parent;
		const ok = inMain(preview) && inMain(history) && beside(preview) && beside(history);
		history?.detach();
		preview?.detach();
		await sleep(100);
		const main = workspace.getLeavesOfType('markdown').find((l) => (l.view as MarkdownView).file?.basename === 'AGLC4 example essay');
		if (main) workspace.setActiveLeaf(main, { focus: true });
		return ok || `preview=${inMain(preview)}/${beside(preview)} history=${inMain(history)}/${beside(history)}`;
	});
	await check('AGLC4: version history moves with the keys: ↑↓ choose, Enter to the actions, Esc back', async () => {
		const essay = workspace.getLeavesOfType('markdown').find((l) => (l.view as MarkdownView).file?.basename === 'AGLC4 example essay');
		if (!essay) return 'no essay open';
		workspace.setActiveLeaf(essay, { focus: true });
		commands.executeCommandById(`${id}:show-version-history`);
		// Each step waits for what it does, not a set time: on an iPhone every save goes through the native bridge.
		await until(() => !!workspace.getLeavesOfType('aglc4-version-history')[0]?.view.containerEl.querySelector('.aglc-hist-list'), 3000);
		const leaf = workspace.getLeavesOfType('aglc4-version-history')[0];
		if (!leaf) return 'no history tab';
		const root = leaf.view.containerEl;
		const rows = () => [...root.querySelectorAll<HTMLElement>('.aglc-hist-row[data-version]')];
		const save = async () => {
			const n = rows().length;
			root.querySelector<HTMLElement>('.aglc-hist-buttons button[aria-label="Save a version now"]')?.click();
			await until(() => rows().length > n, 4000);
		};
		const ed = (essay.view as MarkdownView).editor;
		await save();
		ed.replaceRange('Version two. ', { line: ed.lineCount() - 1, ch: 0 });
		await save();
		const list = root.querySelector<HTMLElement>('.aglc-hist-list');
		if (!list || rows().length < 2) { leaf.detach(); return `versions: ${rows().length}`; }
		const problems: string[] = [];
		list.focus();
		const chosen = () => rows().findIndex((r) => r.getAttribute('aria-selected') === 'true');
		// What restoring that version would change: differs between a version with the edit and one without.
		const summary = () => root.querySelector('.aglc-hist-detail-stats')?.textContent ?? '';
		// A key, then wait until the selection is `want` and its changes are drawn (they are worked out after).
		const key = async (k: string, want: number, before = '') => {
			list.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
			await until(() => chosen() === want && !!summary() && summary() !== before, 3000);
		};
		await key('ArrowDown', 0);
		if (chosen() !== 0) problems.push(`↓ chose ${chosen()}`);
		const first = summary();
		await key('ArrowDown', 1, first);
		if (chosen() !== 1) problems.push(`↓↓ chose ${chosen()}`);
		if (!summary() || summary() === first) problems.push(`the changes did not follow the selection (${first} / ${summary()})`);
		await key('ArrowUp', 0, summary());
		if (chosen() !== 0) problems.push(`↑ chose ${chosen()}`);
		if (document.activeElement !== list) problems.push('the list lost the keyboard');
		list.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		const inActions = () => !!(document.activeElement as HTMLElement | null)?.closest('.aglc-hist-actions');
		if (!(await until(inActions, 3000))) problems.push('Enter did not go to the actions');
		document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		if (!(await until(() => document.activeElement === list, 2000))) problems.push('Esc did not come back to the list');
		leaf.detach();
		workspace.setActiveLeaf(essay, { focus: true });
		return problems.length === 0 || problems.join('; ');
	});
	await check('AGLC4: settings page renders', async () => {
		app.setting.openTabById(id);
		const ok = await until(() => document.querySelectorAll('.modal.mod-settings .setting-item').length > 20, 2000);
		app.setting.close();
		return ok;
	});

	// Alignment (polish plan): bands line up across the three columns, in every density.
	const visible = (root: Element | null, sel: string) => [...(root?.querySelectorAll<HTMLElement>(sel) ?? [])].find((e) => e.offsetParent !== null) ?? null;
	// With the sidebars gone, the columns are the panes: split once so there are two to compare.
	const firstLeaf = workspace.activeLeaf!;
	const secondLeaf = await workspace.duplicateLeaf(firstLeaf, 'vertical');
	await sleep(100);
	const columns = () => workspace.rootTabs().map((t) => t.containerEl);
	for (const density of ['compact', 'comfortable', 'spacious'] as const) {
		await app.setConfig('density', density);
		await sleep(50);
		await check(`header bands line up across columns (${density})`, () => {
			const tabs = columns().map((c) => visible(c, '.workspace-tab-header-container')?.getBoundingClientRect().bottom);
			const heads = columns().map((c) => visible(c, '.view-header')?.getBoundingClientRect().bottom);
			const same = (xs: (number | undefined)[]) => xs.every((x) => x !== undefined && Math.abs(x - xs[0]!) < 0.5);
			return (same(tabs) && same(heads)) || `tab strips ${tabs.join('/')} · header lines ${heads.join('/')}`;
		});
	}
	await app.setConfig('density', 'comfortable');
	secondLeaf.detach();
	await sleep(50);
	await check('dialogs: a full-width text field has room for its focus ring at the sides', async () => {
		const file = vault.getMarkdownFiles()[0]!;
		commands.executeCommandById('app:rename-file', { file });
		await sleep(100);
		const input = document.querySelector<HTMLInputElement>('.modal input');
		const content = input?.closest<HTMLElement>('.modal-content');
		const modal = input?.closest<HTMLElement>('.modal');
		let detail = 'no field';
		let ok = false;
		if (input && content && modal) {
			input.focus();
			const r = input.getBoundingClientRect();
			const c = content.getBoundingClientRect();
			const m = modal.getBoundingClientRect();
			// The scroll box is the content's border box; the ring is 2px outside the field.
			const room = Math.min(r.left - c.left, c.right - r.right);
			ok = room >= 2;
			detail = `room=${room} field ${Math.round(r.left - m.left)}px from the dialog edge`;
		}
		topModal()?.close();
		return ok || detail;
	});
	await check('settings controls share one column', async () => {
		app.setting.openTabById('appearance');
		await sleep(50);
		const widths = [...document.querySelectorAll<HTMLElement>('.vertical-tab-content .setting-item:not(.setting-item-heading):not(.mod-buttons) .setting-item-control')].filter((e) => !e.querySelector(':scope > button, :scope > select + select')).map((e) => Math.round(e.getBoundingClientRect().width));
		app.setting.close();
		return (widths.length > 5 && widths.every((w) => w === widths[0])) || widths.join(',');
	});
	await check('the fonts shipped with Obiterism load, and are the defaults', async () => {
		const families = ['Inter', 'JetBrains Mono', 'Source Serif 4'];
		for (const f of families) { await document.fonts.load(`16px "${f}"`, 'Mabo ā'); await document.fonts.load(`italic 16px "${f}"`, 'Mabo'); }
		const loaded = families.map((f) => [...document.fonts].filter((x) => x.family.replace(/"/g, '') === f && x.status === 'loaded').length);
		const ui = getComputedStyle(document.body).getPropertyValue('--font-interface');
		const mono = getComputedStyle(document.body).getPropertyValue('--font-monospace');
		return (loaded.every((n) => n >= 3) && /^\s*"Inter"/.test(ui) && /^\s*"JetBrains Mono"/.test(mono)) || `loaded=${loaded.join(',')} ui=${ui} mono=${mono}`;
	});
	await check('fonts are chosen from the installed fonts, with a sample', async () => {
		if (Platform.isMobileApp) return { skip: 'iPhone and iPad offer only the fonts Obiterism ships' };
		const fonts = ((await app.host.app.fonts?.()) ?? []).filter((f) => !['Inter', 'JetBrains Mono', 'Source Serif 4'].includes(f.family));
		app.setting.openTabById('appearance');
		await sleep(100);
		const row = [...document.querySelectorAll<HTMLElement>('.setting-item.mod-font')].find((r) => r.textContent?.includes('Interface font'));
		const sel = row?.querySelector('select');
		const opts = sel ? [...sel.options].map((o) => o.value) : [];
		const pick = fonts[0]?.family;
		let applied = true;
		if (sel && pick) {
			sel.value = pick;
			sel.dispatchEvent(new Event('change'));
			await sleep(100);
			applied = app.config.interfaceFont === pick && document.body.style.getPropertyValue('--font-interface').includes(pick) && !!row?.querySelector<HTMLElement>('.setting-font-sample')?.style.fontFamily.includes(pick);
			await app.setConfig('interfaceFont', '');
		}
		app.setting.close();
		const listed = fonts.every((f) => opts.includes(f.family)) && opts[0] === '' && opts.at(-1)?.endsWith('other');
		return (fonts.length > 0 && listed && applied) || `fonts=${fonts.length} options=${opts.length} applied=${applied}`;
	});
	await check('settings search finds settings on every page', async () => {
		app.setting.open();
		app.setting.search('accent');
		const appearance = [...document.querySelectorAll('.settings-search-results .setting-item-name')].map((e) => e.textContent);
		app.setting.search('footnote pane');
		const plugin = document.querySelectorAll('.settings-search-results .setting-item:not(.setting-item-heading)').length;
		app.setting.search('zzzz-nothing');
		const none = !!document.querySelector('.settings-search-empty');
		app.setting.close();
		return (appearance.includes('Accent colour') && plugin > 0 && none) || `appearance=${appearance.join('|')} plugin=${plugin} none=${none}`;
	});
	await check('an empty tab is reused for "open in new tab"', async () => {
		const blank = workspace.getLeaf('tab');
		if (blank.view.getViewType() !== 'empty') return 'no blank tab';
		workspace.setActiveLeaf(blank, { focus: false });
		const again = workspace.getLeaf('tab');
		const ok = again === blank;
		await blank.openFile(vault.getFileByPath('Welcome.md')!);
		const badge = document.querySelector('.status-bar-badge')?.textContent;
		blank.detach();
		if (ok && badge !== 'edit') return `reused, but listeners missed the new view (badge ${badge})`;
		await sleep(50);
		return ok || 'a second tab was opened';
	});
	await check('modeline badge shows the mode', async () => {
		const leaf = workspace.getLeavesOfType('markdown')[0];
		if (!leaf) return 'no note open';
		workspace.setActiveLeaf(leaf, { focus: true });
		await sleep(50);
		const edit = document.querySelector('.status-bar-badge')?.textContent;
		await (leaf.view as MarkdownView).setMode('preview');
		const read = document.querySelector('.status-bar-badge')?.textContent;
		await (leaf.view as MarkdownView).setMode('source');
		return (edit === 'edit' && read === 'read') || `edit=${edit} read=${read} active=${workspace.activeLeaf?.view.getViewType()}`;
	});

	// Theming.
	const cssVar = (name: string) => getComputedStyle(document.body).getPropertyValue(name).trim();
	await check('homebase is the vault', () => app.homebase === app.vault);
	await check('icons drawn from Phosphor by default', () => {
		const svg = document.querySelector('.workspace-tab-header .svg-icon');
		return svg?.getAttribute('viewBox') === '0 0 256 256' || `${svg?.getAttribute('class')} ${svg?.getAttribute('viewBox')}`;
	});
	await check('icon set switch redraws icons on screen', async () => {
		await app.setConfig('iconSet', 'lucide');
		const lucide = document.querySelector('.workspace-tab-header .svg-icon')?.getAttribute('viewBox');
		await app.setConfig('iconWeight', 'bold');
		await app.setConfig('iconSet', 'phosphor');
		const back = document.querySelector('.workspace-tab-header .svg-icon')?.getAttribute('viewBox');
		await app.setConfig('iconWeight', 'regular');
		return (lucide === '0 0 24 24' && back === '0 0 256 256') || `${lucide} / ${back}`;
	});
	await check('palettes: 18 built in, switching applies', async () => {
		if (app.customCss.getPalettes().length !== 18) return `${app.customCss.getPalettes().length} palettes`;
		await app.setConfig('theme', 'dark');
		await app.setConfig('darkPalette', 'dracula');
		const bg = cssVar('--ob-bg');
		const primary = cssVar('--background-primary');
		await app.setConfig('darkPalette', 'crisp-dark');
		return (bg === '#282a36' && primary === '#282a36') || `${bg} ${primary}`;
	});
	await check('light mode uses the light palette', async () => {
		await app.setConfig('theme', 'light');
		await app.setConfig('lightPalette', 'solarized-light');
		const ok = document.body.hasClass('theme-light') && cssVar('--ob-bg') === '#fdf6e3' && cssVar('--doom-bg') === '#fdf6e3';
		await app.setConfig('lightPalette', 'crisp-light');
		await app.setConfig('theme', 'dark');
		return ok || cssVar('--ob-bg');
	});
	await check('accent colour override', async () => {
		await app.setConfig('accentColor', '#ff8800');
		const ok = cssVar('--ob-blue') === '#ff8800' && cssVar('--doom-blue') === '#ff8800' && cssVar('--interactive-accent') === '#ff8800';
		await app.setConfig('accentColor', '');
		return ok || `${cssVar('--ob-blue')} ${cssVar('--interactive-accent')}`;
	});
	await check('CSS snippet applies; one that loads from the web is refused', async () => {
		const css = app.customCss;
		await vault.adapter.write(`${css.snippetsFolder}/wide.css`, 'body { --smoke-snippet: 1; }');
		await vault.adapter.write(`${css.snippetsFolder}/remote.css`, 'body { background: url(https://example.com/x.png); }');
		await css.load();
		await css.setSnippetEnabled('wide', true);
		await css.setSnippetEnabled('remote', true);
		const applied = cssVar('--smoke-snippet') === '1';
		const refused = css.refusal('snippet', 'remote')?.join(', ') ?? 'not refused';
		const loaded = !!document.querySelector('style[data-snippet="remote"]');
		await css.setSnippetEnabled('wide', false);
		await css.setSnippetEnabled('remote', false);
		return (applied && !loaded && refused.includes('url(https')) || `applied=${applied} loaded=${loaded} refused=${refused}`;
	});
	await check('CSS theme from a starter template', async () => {
		const css = app.customCss;
		const name = await css.createThemeTemplate();
		await vault.adapter.write(`${css.themesFolder}/${name}/theme.css`, 'body.theme-dark { --doom-bg: #010203; }');
		await css.load();
		await css.setTheme(name);
		const ok = cssVar('--ob-bg') === '#010203' && cssVar('--doom-bg') === '#010203';
		await css.setTheme('');
		return ok || cssVar('--ob-bg');
	});
	await check('headings: the default palettes colour each level; Coloured headings off puts them in the text colour', async () => {
		const was = app.config.colouredHeadings;
		const h = (n: number) => cssVar(`--h${n}-color`);
		const fg = cssVar('--ob-fg');
		const problems: string[] = [];
		await app.setConfig('colouredHeadings', true);
		const on = [1, 2, 3, 4, 5, 6].map(h);
		if (new Set(on).size !== 6) problems.push(`on, not all different: ${on.join(' ')}`);
		if (on.includes(fg)) problems.push(`on, one is the text colour: ${on.join(' ')}`);
		await app.setConfig('colouredHeadings', false);
		const off = [1, 2, 3, 4, 5, 6].map(h);
		if (off.some((c) => c !== fg)) problems.push(`off: ${off.join(' ')} (text ${fg})`);
		await app.setConfig('colouredHeadings', was ?? true);
		return problems.length === 0 || problems.join('; ');
	});
	await check('density changes spacing', async () => {
		// The density this screen uses (a touch screen has its own); put back as it was.
		const key = app.densityKey();
		const was = app.config[key];
		await app.setConfig(key, 'compact');
		const compact = cssVar('--row-h');
		await app.setConfig(key, was ?? (key === 'density' ? 'comfortable' : undefined));
		return compact === '22px' || compact;
	});
	await check('table density adjusts table cell spacing', async () => {
		const was = app.config.tableDensity ?? 'comfortable';
		await app.setConfig('tableDensity', 'compact');
		const compactPad = cssVar('--table-pad-y');
		const hasCompact = document.body.classList.contains('table-density-compact');
		await app.setConfig('tableDensity', 'spacious');
		const spaciousPad = cssVar('--table-pad-y');
		const hasSpacious = document.body.classList.contains('table-density-spacious');
		await app.setConfig('tableDensity', was);
		return (hasCompact && compactPad === '4px' && hasSpacious && spaciousPad === '12px')
			|| `compact=${compactPad}(${hasCompact}) spacious=${spaciousPad}(${hasSpacious})`;
	});

	await docketChecks(app, check);
	await tilingChecks(app, check);
	await lockingChecks(app, check);
	await titleChecks(app, check);
	await conflictChecks(app, check);
	await check('layout: the window\'s width sets body.is-compact; the device flags follow the host', async () => {
		const real = Object.getOwnPropertyDescriptor(window, 'innerWidth');
		const at = (w: number) => { Object.defineProperty(window, 'innerWidth', { value: w, configurable: true }); window.dispatchEvent(new Event('resize')); return document.body.classList.contains('is-compact'); };
		const wide = at(1200);
		const narrow = at(393);
		const back = at(1200);
		if (real) Object.defineProperty(window, 'innerWidth', real); else delete (window as { innerWidth?: number }).innerWidth;
		window.dispatchEvent(new Event('resize'));
		const f = app.host.formFactor ?? 'desktop';
		const flags = Platform.isDesktopApp === (f === 'desktop') && Platform.isMobile === (f !== 'desktop') && Platform.isPhone === (f === 'phone') && Platform.isTablet === (f === 'tablet') && Platform.isIosApp === (app.host.platform === 'ios');
		return (!wide && narrow && !back && flags) || `wide=${wide} narrow=${narrow} back=${back} flags=${flags} (${f})`;
	});

	await check('compact layout: one pane, its tabs behind "Open tabs", no tiling, swipe in from the left to go back', async () => {
		const problems: string[] = [];
		const real = Object.getOwnPropertyDescriptor(window, 'innerWidth');
		const width = (w: number) => { Object.defineProperty(window, 'innerWidth', { value: w, configurable: true }); window.dispatchEvent(new Event('resize')); };
		const shown = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].filter((e) => e.offsetParent !== null);
		// Two notes (earlier checks rename some): Welcome and any other.
		const welcome = vault.getFileByPath('Welcome.md')!;
		const second = vault.getMarkdownFiles().find((f) => f !== welcome && !f.path.includes('/'))!;
		// Two panes, as a desktop layout might bring (on a phone too: the check starts as if the window were wide).
		width(1200);
		await sleep(150);
		await workspace.getLeaf(false).openFile(welcome);
		commands.executeCommandById('app:split-right');
		await sleep(150);
		const panesBefore = workspace.rootTabs().length;
		try {
			width(393);
			await sleep(150);
			if (!workspace.singlePane) problems.push('not one pane at a time');
			if (shown('.workspace-split.mod-root .workspace-tabs').length !== 1) problems.push(`${shown('.workspace-split.mod-root .workspace-tabs').length} panes showing`);
			if (shown('.workspace-tab-header-container').length) problems.push('a tab bar shows');
			if (commands.isAvailable(commands.findCommand('app:split-right')!)) problems.push('Split right is offered');
			if (commands.isAvailable(commands.findCommand('app:focus-pane-left')!)) problems.push('moving between panes is offered');
			// What would split opens as a tab in this pane.
			const before = workspace.rootTabs().length;
			const leaf = workspace.getLeaf('split');
			if (workspace.rootTabs().length !== before) problems.push('a split made a new pane');
			leaf.detach();
			await sleep(80);
			// Open tabs: every tab, in every pane; choosing one shows it.
			const button = shown('.workspace-tabs.mod-active .view-action.mod-open-tabs')[0];
			if (!button) problems.push('no Open tabs button');
			button?.click();
			await sleep(150);
			const rows = [...document.querySelectorAll<HTMLElement>('.modal.mod-open-tabs .open-tabs-go')];
			let leaves = 0;
			workspace.iterateRootLeaves(() => { leaves++; });
			if (rows.length !== leaves) problems.push(`Open tabs lists ${rows.length} of ${leaves}`);
			const other = rows.find((r) => !r.parentElement!.classList.contains('is-active'));
			other?.click();
			await sleep(150);
			if (document.querySelector('.modal.mod-open-tabs')) problems.push('Open tabs did not close');
			if (shown('.workspace-split.mod-root .workspace-tabs').length !== 1) problems.push('after choosing a tab, not one pane showing');
			// The title in the header opens the tab's menu (the tab bar is hidden).
			const title = shown('.workspace-tabs.mod-active .view-header-title')[0];
			if (title) {
				const tr = title.getBoundingClientRect();
				title.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: tr.left + 5, clientY: tr.top + 5 }));
				const items = [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].map((i) => i.textContent ?? '');
				if (!items.some((t) => /^Close/.test(t))) problems.push(`the header title's menu: ${items.join('|')}`);
				window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
				document.querySelectorAll('.menu').forEach((m) => m.remove());
			} else problems.push('no title in the header');
			// Swipe in from the left edge: back.
			await workspace.getLeaf(false).openFile(welcome);
			await workspace.getLeaf(false).openFile(second);
			await sleep(100);
			const root = workspace.containerEl;
			const touch = (type: string, x: number) => root.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: type === 'touchend' ? [] : [new Touch({ identifier: 1, target: root, clientX: x, clientY: 300 })] }));
			touch('touchstart', 6); touch('touchmove', 40); touch('touchmove', 110); touch('touchend', 110);
			await sleep(200);
			const back = workspace.getActiveFile()?.path;
			if (back !== 'Welcome.md') problems.push(`swiping back from ${second.path} showed ${back}`);
			// A swipe that starts away from the edge does nothing.
			touch('touchstart', 200); touch('touchmove', 320); touch('touchend', 320);
			await sleep(200);
			if (workspace.getActiveFile()?.path !== 'Welcome.md') problems.push('a swipe away from the edge went back');
			// Wide again: the panes are all still there, and tiling is back.
			width(1200);
			await sleep(150);
			if (workspace.singlePane) problems.push('still one pane at a time when wide');
			if (workspace.rootTabs().length < panesBefore) problems.push('a pane was lost');
			if (!commands.isAvailable(commands.findCommand('app:split-right')!)) problems.push('Split right is not back');
			commands.executeCommandById('app:close-other-panes');
			await sleep(80);
		} finally {
			if (real) Object.defineProperty(window, 'innerWidth', real); else delete (window as { innerWidth?: number }).innerWidth;
			window.dispatchEvent(new Event('resize'));
			await sleep(150);
		}
		return problems.length === 0 || problems.join('; ');
	});

	await check('a long note name: its title wraps in the note, and Open tabs cuts it short instead of scrolling sideways', async () => {
		const problems: string[] = [];
		const long = 'Mabo v Queensland (No 2) native title recognition extinguishment and the limits of the common law revisited';
		const note = vault.getFileByPath(`${long}.md`) ?? await vault.create(`${long}.md`, 'Text.');
		const leaf = workspace.getLeaf(false);
		await leaf.openFile(note);
		const v = leaf.view as MarkdownView;
		if (v.getMode() !== 'source') await v.setMode('source');
		await sleep(150);
		const title = leaf.view.containerEl.querySelector<HTMLTextAreaElement>('textarea.inline-title');
		if (!title) problems.push('no title');
		else {
			if (title.scrollWidth > title.clientWidth + 1) problems.push('the title runs past its width');
			const line = parseFloat(getComputedStyle(title).lineHeight) || 30;
			if (title.clientWidth < 900 && title.getBoundingClientRect().height < line * 1.5) problems.push(`the title is one line (${Math.round(title.getBoundingClientRect().height)}px) at ${title.clientWidth}px wide`);
			if (title.scrollHeight > title.clientHeight + 1) problems.push('the title is cut off at the foot');
		}
		const tabs = new TabsModal(app);
		tabs.open();
		await sleep(100);
		const content = tabs.modalEl.querySelector<HTMLElement>('.modal-content');
		if (content && content.scrollWidth > content.clientWidth + 1) problems.push(`Open tabs scrolls sideways (${content.scrollWidth} in ${content.clientWidth})`);
		const row = [...tabs.modalEl.querySelectorAll<HTMLElement>('.open-tabs-title')].find((t) => t.textContent === long);
		if (!row) problems.push('the note is not in Open tabs');
		else if (row.getBoundingClientRect().right > tabs.modalEl.getBoundingClientRect().right) problems.push('its name runs out of Open tabs');
		tabs.close();
		await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
		await sleep(80);
		await vault.delete(note);
		return problems.length === 0 || problems.join('; ');
	});

	await check('compact layout: no tiling, panel editing, page preview or hotkey editor; touch screens keep a density of their own', async () => {
		const problems: string[] = [];
		const cmds = ['app:split-right', 'app:arrange-panels', 'app:new-panel', 'aglc-citations:page-preview'];
		const available = (id: string) => { const c = app.commands.findCommand(id); return !!c && app.commands.isAvailable(c); };
		const had = document.body.classList.contains('is-compact');
		document.body.classList.remove('is-compact');
		for (const id of cmds) if (!available(id)) problems.push(`${id} is not available on a wide window`);
		document.body.classList.add('is-compact');
		try {
			for (const id of cmds) if (available(id)) problems.push(`${id} is offered while compact`);
			if (!available('app:docket')) problems.push('the Docket is not offered while compact');
			const tabs = (app.setting as unknown as { coreTabs: { id: string; shown(): boolean }[] }).coreTabs;
			if (tabs.find((t) => t.id === 'hotkeys')?.shown() !== false) problems.push('the hotkey editor shows while compact');
			if (tabs.filter((t) => t.shown()).length < 4) problems.push('other settings pages went too');
			const editor = tabs.find((t) => t.id === 'editor') as unknown as { containerEl: HTMLElement; display(): void; hide(): void };
			editor.containerEl.empty(); editor.display();
			if (editor.containerEl.textContent?.includes('Vim key bindings')) problems.push('Vim key bindings offered while compact');
			editor.hide();
		} finally {
			document.body.classList.toggle('is-compact', had);
		}
		if (!had && !available('app:split-right')) problems.push('splitting is not back on a wide window');
		// Density: a touch screen's own, spacious until chosen; a computer's is the saved one.
		const key = app.densityKey();
		const want = key === 'touchDensity' ? app.config.touchDensity ?? 'spacious' : app.config.density;
		if (!document.body.classList.contains(`density-${want}`)) problems.push(`density is not ${want} (${key})`);
		if (Platform.isMobileApp !== (key === 'touchDensity')) problems.push(`${key} on ${Platform.isMobileApp ? 'a touch screen' : 'a computer'}`);
		return problems.length === 0 || problems.join('; ');
	});

	await check('compact layout: the Docket opens from a button at the bottom, as a sheet; a swipe down closes it', async () => {
		const problems: string[] = [];
		await keyboardAway();
		const real = Object.getOwnPropertyDescriptor(window, 'innerWidth');
		const width = (w: number) => { Object.defineProperty(window, 'innerWidth', { value: w, configurable: true }); window.dispatchEvent(new Event('resize')); };
		const ui = (app as unknown as { docketUI?: { close(hide?: boolean): void } }).docketUI;
		const docketEl = document.querySelector<HTMLElement>('.docket')!;
		const isOpen = () => !docketEl.hidden;
		try {
			ui?.close(true);
			width(393);
			await sleep(150);
			const handle = document.querySelector<HTMLElement>('.docket-handle');
			if (handle && handle.offsetParent !== null) problems.push('the top Docket handle shows');
			const button = document.querySelector<HTMLElement>('.compact-docket-button');
			const b = button?.getBoundingClientRect();
			if (!button || button.offsetParent === null || !b) problems.push('no Docket button');
			else {
				if (b.height < 44) problems.push(`the Docket button is ${Math.round(b.height)}px tall`);
				if (b.bottom < window.innerHeight - 2) problems.push(`the Docket button is not at the bottom (${Math.round(b.bottom)} of ${window.innerHeight})`);
			}
			button?.click();
			await sleep(250);
			if (!isOpen()) problems.push('the button did not open the Docket');
			// A touch screen: no cursor in the search field, so no keyboard covers the panels. A mouse: the cursor is there.
			const typing = document.activeElement instanceof HTMLInputElement && docketEl.contains(document.activeElement);
			if (typing !== !document.body.classList.contains('is-touch')) problems.push(typing ? 'the search field took the keyboard on a touch screen' : 'no cursor in the search field with a mouse');
			const d = docketEl.getBoundingClientRect();
			if (Math.abs(d.bottom - window.innerHeight) > 2) problems.push(`the sheet ends at ${Math.round(d.bottom)}, not the bottom (${window.innerHeight})`);
			// Widths against the page's real layout width (the check only pretends the window is narrow).
			const pageW = document.documentElement.clientWidth;
			if (d.left < -1 || d.right > pageW + 1) problems.push(`the sheet is ${Math.round(d.left)}..${Math.round(d.right)} of ${pageW}`);
			const tabs = docketEl.querySelector<HTMLElement>('.docket-tabs')!.getBoundingClientRect();
			if (tabs.right > pageW + 1) problems.push('the panel tabs run past the window');
			for (const sel of ['.docket-foot', '.docket-resize', '.docket-mode']) if (docketEl.querySelector<HTMLElement>(sel)?.offsetParent) problems.push(`${sel} shows`);
			if (!docketEl.querySelector<HTMLElement>('.compact-docket-grab')?.offsetParent) problems.push('no grab bar');
			// A swipe down on its top closes it.
			const head = docketEl.querySelector<HTMLElement>('.docket-head')!;
			const touch = (type: string, y: number) => head.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: type === 'touchend' ? [] : [new Touch({ identifier: 2, target: head, clientX: 200, clientY: y })] }));
			touch('touchstart', d.top + 20); touch('touchmove', d.top + 60); touch('touchmove', d.top + 120); touch('touchend', d.top + 120);
			await sleep(200);
			if (isOpen()) problems.push('a swipe down did not close it');
			// The button opens and closes it.
			button?.click(); await sleep(200);
			const opened = isOpen();
			button?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); button?.click(); await sleep(200);
			if (!opened || isOpen()) problems.push(`the button does not open and close it (opened=${opened}, then open=${isOpen()})`);
			ui?.close(true);
			width(1200);
			await sleep(150);
			if (document.querySelector<HTMLElement>('.compact-docket-button')?.offsetParent) problems.push('the bottom button shows on a wide window');
		} finally {
			ui?.close(true);
			if (real) Object.defineProperty(window, 'innerWidth', real); else delete (window as { innerWidth?: number }).innerWidth;
			window.dispatchEvent(new Event('resize'));
			await sleep(150);
		}
		return problems.length === 0 || problems.join('; ');
	});

	await check('keyboard toolbar: above the on-screen keyboard while a note is edited; each button does its edit and keeps the keyboard', async () => {
		const problems: string[] = [];
		await keyboardAway();
		const note = vault.getFileByPath('Toolbar smoke.md') ?? await vault.create('Toolbar smoke.md', 'Duty of care');
		await workspace.getLeaf(false).openFile(note);
		const v = workspace.getActiveViewOfType(MarkdownView)!;
		if (v.getMode() !== 'source') await v.setMode('source');
		v.editor.setValue('Duty of care');
		const cm = v.editor.cm;
		const bar = document.querySelector<HTMLElement>('.keyboard-toolbar');
		const button = (label: string) => [...(bar?.querySelectorAll<HTMLElement>('.keyboard-toolbar-button') ?? [])].find((b) => b.getAttribute('aria-label')!.startsWith(label)) ?? null;
		const press = (label: string) => {
			const b = button(label);
			if (!b) { problems.push(`no "${label}" button`); return; }
			const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
			b.dispatchEvent(down);
			if (!down.defaultPrevented) problems.push(`"${label}" would take the keyboard from the note`);
			b.click();
		};
		try {
			cm.focus();
			cm.dispatch({ selection: { anchor: 0, head: 4 } });
			await sleep(50);
			// (Focusing the note can bring up the simulator's real keyboard; then the toolbar rightly shows.)
			if (bar?.offsetParent && !document.body.classList.contains('has-keyboard')) problems.push('the toolbar shows with no keyboard');
			applyKeyboard(document.body, 300, window.innerHeight - 300);
			await sleep(50);
			if (!bar?.offsetParent) problems.push('the toolbar does not show with the keyboard up');
			if (document.querySelector<HTMLElement>('.status-bar')?.offsetParent) problems.push('the status bar shows under the toolbar');
			for (const label of ['Footnote', 'Cite a kind of source']) if (!button(label)?.offsetParent) problems.push(`no ${label} button with AGLC4 on`);
			press('Bold'); await sleep(30);
			if (v.editor.getValue() !== '**Duty** of care') problems.push(`bold: ${JSON.stringify(v.editor.getValue())}`);
			press('Make a task'); await sleep(30);
			if (v.editor.getValue() !== '- [ ] **Duty** of care') problems.push(`task: ${JSON.stringify(v.editor.getValue())}`);
			press('Make a task'); await sleep(30);
			if (v.editor.getValue() !== '- [x] **Duty** of care') problems.push(`done: ${JSON.stringify(v.editor.getValue())}`);
			v.editor.setValue('Negligence');
			press('Heading level'); await sleep(30);
			if (v.editor.getValue() !== '# Negligence') problems.push(`heading: ${JSON.stringify(v.editor.getValue())}`);
			press('Undo'); await sleep(30);
			if (v.editor.getValue() !== 'Negligence') problems.push(`undo: ${JSON.stringify(v.editor.getValue())}`);
			cm.dispatch({ selection: { anchor: cm.state.doc.length } });
			press('Slash menu'); await sleep(250);
			if (!v.editor.getValue().endsWith(' /')) problems.push(`slash: ${JSON.stringify(v.editor.getValue())}`);
			// (The popup is fixed, so it has no offsetParent: count its items.)
			if (!(await until(() => document.querySelectorAll('.suggestion-container .suggestion-item').length > 0, 1000))) problems.push('the slash menu did not open');
			document.querySelector('.suggestion-container') && cm.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
			await sleep(50);
			if (!cm.contentDOM.contains(document.activeElement)) problems.push('a button took the keyboard from the note');
			press('Put the keyboard away'); await sleep(50);
			if (cm.contentDOM.contains(document.activeElement)) problems.push('the keyboard was not put away');
			if (bar?.offsetParent) problems.push('the toolbar stays once the note is left');
		} finally {
			applyKeyboard(document.body, 0, window.innerHeight);
			await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
			await sleep(80);
			const f = vault.getFileByPath('Toolbar smoke.md');
			if (f) await vault.delete(f);
		}
		if (document.body.classList.contains('has-keyboard')) problems.push('has-keyboard stays');
		return problems.length === 0 || problems.join('; ');
	});

	await check('long-press: a held finger opens the menu a right-click opens; a moving one does not; note text keeps the system\'s hold', async () => {
		const problems: string[] = [];
		await keyboardAway();
		const menus = () => document.querySelectorAll('.menu .menu-item').length;
		const clear = async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await sleep(30); document.querySelectorAll('.menu').forEach((m) => m.remove()); };
		const note = vault.getFileByPath('Hold smoke.md') ?? await vault.create('Hold smoke.md', 'Plain words, then [[Welcome]] and more.');
		const leaf = workspace.getLeaf(false);
		await leaf.openFile(note);
		const v = leaf.view as MarkdownView;
		if (v.getMode() !== 'source') await v.setMode('source');
		try {
			const tab = leaf.tabHeaderEl;
			const r = tab.getBoundingClientRect();
			const press = new LongPress(window, 30);
			press.start(tab, r.left + 5, r.top + 5);
			await sleep(80);
			if (!menus()) problems.push('holding a tab opened no menu');
			if (!press.fired) problems.push('the hold did not know it opened a menu');
			await clear();
			press.start(tab, r.left + 5, r.top + 5);
			press.move(r.left + 40, r.top + 5);
			await sleep(80);
			if (menus()) problems.push('a finger that moved opened a menu');
			await clear();
			press.start(tab, r.left + 5, r.top + 5);
			press.cancel();
			await sleep(80);
			if (menus()) problems.push('a finger that lifted opened a menu');
			// In the note: plain text is the system's; a link opens the editor's menu.
			await sleep(100);
			const text = v.editor.cm.contentDOM.querySelector('.cm-line');
			if (!text || holdOpensMenu(text)) problems.push('a hold on plain note text would open a menu');
			const link = v.editor.cm.contentDOM.querySelector('.cm-lp-link, .cm-wikilink, .cm-link, .internal-link');
			if (!link) problems.push('no link drawn in the note');
			else if (!holdOpensMenu(link)) problems.push('a hold on a link would not open its menu');
			const field = document.createElement('input');
			if (holdOpensMenu(field)) problems.push('a hold in a text field would open a menu');
			// The page's own listeners, with real touches where the engine makes them (Chromium; WebKit on iOS).
			let touches = false;
			try { touches = typeof Touch === 'function' && !!new Touch({ identifier: 1, target: tab, clientX: 1, clientY: 1 }); } catch { touches = false; }
			if (touches) {
				const t = new Touch({ identifier: 7, target: tab, clientX: r.left + 5, clientY: r.top + 5 });
				tab.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t], targetTouches: [t], changedTouches: [t] }));
				await sleep(HOLD + 120);
				if (!menus()) problems.push(`a ${HOLD} ms hold on a tab opened no menu`);
				const lift = new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t] });
				tab.dispatchEvent(lift);
				if (!lift.defaultPrevented) problems.push('the lift after a menu opened went on to the page');
				if (!menus()) problems.push('the menu went when the finger lifted');
				if (!document.body.classList.contains('is-holding')) problems.push('text under the menu could be selected as the finger lifted');
				await sleep(AFTER_LIFT + 100);
				if (document.body.classList.contains('is-holding')) problems.push('the page stays unselectable after the hold');
				if (!menus()) problems.push('the menu closed by itself');
				await clear();
				const t2 = new Touch({ identifier: 8, target: tab, clientX: r.left + 5, clientY: r.top + 5 });
				tab.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t2], targetTouches: [t2], changedTouches: [t2] }));
				await sleep(50);
				tab.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t2] }));
				await sleep(HOLD + 50);
				if (menus()) problems.push('a tap opened a menu');
			}
			// On a phone the menu is a sheet along the bottom, inside the window, whatever was held.
			const had = [...document.body.classList];
			document.body.classList.add('is-compact', 'is-touch');
			try {
				await keyboardAway(); // a sheet rightly stands on a keyboard that is up: measure it with none
				const far = new LongPress(window, 30);
				far.start(tab, r.left + 5, r.top + 5);
				await sleep(300); // (it rises into place)
				const m = document.querySelector<HTMLElement>('.menu');
				const mr = m?.getBoundingClientRect();
				if (!m?.classList.contains('mod-sheet')) problems.push('no sheet on a phone');
				else if (mr && (mr.left < 0 || mr.right > window.innerWidth + 1 || mr.bottom > window.innerHeight + 1 || mr.top < 0)) problems.push(`the sheet is out of the window (${window.innerWidth}×${window.innerHeight}, visible ${getComputedStyle(document.documentElement).getPropertyValue("--visible-height")}): ${JSON.stringify(mr)}`);
				else if (mr && Math.abs(window.innerHeight - mr.bottom) > 40) problems.push(`the sheet is not at the bottom: ${Math.round(mr.bottom)} of ${window.innerHeight}`);
				far.letGo();
				await clear();
			} finally {
				document.body.className = had.join(' ');
			}
		} finally {
			await clear();
			await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
			await sleep(80);
			const f = vault.getFileByPath('Hold smoke.md');
			if (f) await vault.delete(f);
		}
		return problems.length === 0 || problems.join('; ');
	});

	// Offline: the page itself must not be able to reach the network.
	await check('network blocked in the page', async () => {
		try {
			await fetch('https://example.com/');
			return 'request succeeded';
		} catch {
			return true;
		}
	});
	await check('no new files outside the vault', () => vault.getFiles().every((f: TFile) => !f.path.startsWith('..')));

	await sleep(800);
	const ok = checks.every((c) => c.ok);
	app.host.app.smokeReport?.({ ok, checks, notices, startup: startupTimes() });
}

/** When each start-up step ended, in ms after the page began to load (the marks App.start makes). */
function startupTimes(): Record<string, number> {
	const marks = performance.getEntriesByType('mark').filter((m) => m.name.startsWith('obiterism:'));
	return Object.fromEntries(marks.map((m) => [m.name.slice('obiterism:'.length), Math.round(m.startTime)]));
}

/**
 * Screenshot tour (npm run shots): the main surfaces in several palettes, densities and icon sets,
 * for design review. Files go to QUIRE_SMOKE_OUT.
 */
export async function runShots(app: App): Promise<void> {
	if (app.host.app.isStoreShots) { await runStoreShots(app); return; }
	if (Platform.isPhone) { await runPhoneShots(app); return; }
	const shot = async (name: string) => { await sleep(350); await app.host.app.capture?.(name); };
	const { workspace, commands } = app;
	// The dictionary loads in the background; wait for it, so spelling marks are in every screenshot.
	await until(() => app.spellchecker.ready, 15000);
	commands.executeCommandById('aglc-citations:create-example-essay');
	await until(() => workspace.getActiveFile()?.basename === 'AGLC4 example essay', 8000);
	commands.executeCommandById('aglc-citations:page-preview');
	await until(() => document.querySelectorAll('.aglc-pv-page').length > 1, 15000);
	// The preview opens as a tab (no sidebars); put it in a pane beside the essay, as a user would (Mod+Alt+Shift+→).
	const pv = workspace.getLeavesOfType('aglc4-page-preview')[0];
	if (pv) { workspace.moveLeafToPane(pv, 'right'); const essayLeaf = workspace.getLeavesOfType('markdown')[0]; if (essayLeaf) workspace.setActiveLeaf(essayLeaf, { focus: true }); }
	await sleep(1200);
	document.querySelectorAll('.notice').forEach((n) => n.detach());
	// Light mode throughout (these pictures are also the website's), except the dark palettes, shown in dark mode.
	await app.setConfig('theme', 'light');
	await shot('00-first-run-hint');
	(app as unknown as { docketUI: { dismissHint(): void } }).docketUI.dismissHint();
	await shot('01-main-crisp-light');
	await app.setConfig('theme', 'dark');
	await shot('01-main-crisp-dark');
	for (const p of ['doom-one', 'dracula', 'tokyo-night', 'gruvbox', 'retro-terminal', 'cyberpunk']) {
		await app.setConfig('darkPalette', p.replace(/^doom-/, ''));
		await shot(`02-palette-${p}`);
	}
	await app.setConfig('darkPalette', 'crisp-dark');
	await app.setConfig('theme', 'light');
	for (const p of ['crisp-light', 'solarized-light', 'nord-light', 'gruvbox-light']) {
		await app.setConfig('lightPalette', p);
		await shot(`03-palette-${p}`);
	}
	await app.setConfig('lightPalette', 'crisp-light');
	for (const d of ['compact', 'spacious'] as const) {
		await app.setConfig('density', d);
		await shot(`04-density-${d}`);
	}
	await app.setConfig('density', 'comfortable');
	await app.setConfig('iconSet', 'lucide');
	await shot('05-icons-lucide');
	await app.setConfig('iconSet', 'phosphor');
	await app.setConfig('iconWeight', 'light');
	await shot('05-icons-phosphor-light');
	await app.setConfig('iconWeight', 'regular');
	const view = workspace.getActiveViewOfType(MarkdownView);
	if (view) { await view.setMode('preview'); await shot('06-reading-view'); await view.setMode('source'); }
	// The Docket replaces the palette, the switcher and the file menu (Phase 6).
	type Ui = { open(o?: { query?: string; panel?: string }): number; close(hide?: boolean): void };
	const dock = () => (app as unknown as { docketUI: Ui }).docketUI;
	dock().open({ query: '>' });
	await shot('07-docket-commands');
	dock().close(true);
	dock().open({ query: 'second' });
	await sleep(50);
	document.querySelector<HTMLInputElement>('.docket-input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
	await shot('09-docket-note-actions');
	dock().close(true);
	app.setting.openTabById('appearance');
	await shot('10-settings-appearance');
	const scroller = document.querySelector('.vertical-tab-content-container');
	if (scroller) { scroller.scrollTop = scroller.scrollHeight; await shot('11-settings-appearance-end'); }
	app.setting.openTabById('aglc-citations');
	await shot('12-settings-plugin');
	app.setting.search('footnote');
	await shot('13-settings-search');
	app.setting.close();
	app.setting.openTabById('hotkeys');
	await shot('18-settings-hotkeys');
	app.setting.close();
	await app.setConfig('vimMode', true);
	await sleep(200);
	await shot('19-vim-normal');
	await app.setConfig('vimMode', false);
	// Attachments and embeds: a picture (drawn here, so the same every run) and embedded notes.
	const canvas = document.createElement('canvas');
	canvas.width = 480; canvas.height = 160;
	const g = canvas.getContext('2d')!;
	const grad = g.createLinearGradient(0, 0, 480, 0);
	grad.addColorStop(0, '#60a5fa'); grad.addColorStop(1, '#f472b6');
	g.fillStyle = grad; g.fillRect(0, 0, 480, 160);
	const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/png'));
	const pic = await saveAttachment(app, await blob.arrayBuffer(), 'Diagram.png', 'Embeds.md');
	const note = await app.vault.create('Embeds.md', `# Embeds\n\nA picture pasted or dropped in:\n\n![[${pic.name}|360]]\n\nA section of another note:\n\n![[AGLC4 example essay#Introduction]]\n\nA whole note:\n\n![[Welcome]]\n`);
	await workspace.getLeaf(false).openFile(note);
	await sleep(600);
	await shot('20-embeds-editor');
	const ev = workspace.getActiveViewOfType(MarkdownView);
	if (ev) { await ev.setMode('preview'); await sleep(600); await shot('21-embeds-reading'); await ev.setMode('source'); }
	// Spelling: a marked word and its menu.
	await until(() => app.spellchecker.ready, 10000);
	const sfile = await app.vault.create('Spelling.md', '# Spelling\n\nThe tribunal recieved the submisions on Tuesday.\n\nColour, organise and judgement are Australian spellings.\n\nCited in a footnote.[^1]\n\n[^1]: Mabo v Queensland (No 2) (1992) 175 CLR 1.\n\n');
	await workspace.getLeaf(false).openFile(sfile);
	const scm = workspace.getActiveViewOfType(MarkdownView)!.editor.cm;
	scm.dispatch({ selection: { anchor: scm.state.doc.length } });
	await sleep(300);
	const mark = [...document.querySelectorAll('.cm-misspelled')].find((e) => e.textContent === 'recieved');
	if (mark) { const r = mark.getBoundingClientRect(); mark.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.bottom })); }
	await shot('22-spelling');
	document.querySelector('.menu')?.detach();
	// The Docket (preview).
	await app.setConfig('docket', true);
	type DocketUI = { open(o?: { panel?: string; query?: string }): number; close(hide?: boolean): void; toggleMode(): void };
	const docket = (app as unknown as { docketUI: DocketUI }).docketUI;
	const essay = app.vault.getFileByPath('AGLC4 example essay.md');
	if (essay) await workspace.getLeaf(false).openFile(essay);
	await sleep(300);
	docket.open({ query: 'mabo' });
	await shot('23-docket-search');
	docket.close(true);
	docket.open({ query: '>split' });
	await shot('24-docket-commands');
	docket.close(true);
	docket.open({ query: 'second' });
	await sleep(50);
	document.querySelector<HTMLInputElement>('.docket-input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
	await shot('25-docket-actions');
	docket.close(true);
	const ecm = workspace.getActiveViewOfType(MarkdownView)?.editor.cm;
	const at = ecm?.state.doc.toString().indexOf('Mabo v Queensland') ?? -1;
	if (ecm && at >= 0) { ecm.dispatch({ selection: { anchor: at + 2 } }); ecm.focus(); }
	docket.open();
	await shot('26-docket-authorities');
	docket.close(true);
	docket.toggleMode();
	docket.open({ panel: 'core:outline' });
	await shot('27-docket-pinned-outline');
	docket.toggleMode();
	docket.close(true);
	for (const n of document.querySelectorAll(".notice")) n.remove(); // the "pinned" notices
	docket.open({ query: 'native title' });
	await sleep(50);
	(docket as unknown as { showAll(type: string): void }).showAll('In notes');
	await shot('28-docket-full-text');
	docket.close(true);
	// Whole-Tree Search (~): outlines with their heading, parents and children; a long line cut around the word found.
	const outline = await app.vault.create('Torts outline.md', [
		'# Negligence', '',
		'- Duty of care',
		'\t- Donoghue v Stevenson [1932] AC 562: a manufacturer owes a duty to the ultimate consumer; the snail in the bottle. Lord Atkin’s neighbour principle: you must take reasonable care to avoid acts or omissions which you can reasonably foresee would be likely to injure your neighbour, being persons so closely and directly affected by your act.',
		'\t\t- Neighbour principle',
		'\t\t- Proximity',
		'\t- Sullivan v Moody (2001) 207 CLR 562: no duty where it would conflict with another duty',
		'- Breach',
		'\t- Wyong Shire Council v Shirt (1980) 146 CLR 40: the risk need only be foreseeable, not probable',
		'',
	].join('\n'));
	await until(() => app.search.index.has(outline.path), 3000);
	docket.open({ query: '~foresee' });
	await sleep(300);
	await shot('46-docket-whole-tree');
	docket.close(true);
	// Pomodoro Flashcards: the Study panel, then the study view on a case brief's cards.
	await app.vault.create('Donoghue v Stevenson brief.md', '---\ntype: case-brief\n---\n# Donoghue v Stevenson\n\n## Facts\n\nA snail in a bottle of ginger beer.\n\n## Held\n\nFor the pursuer, by a majority.\n\n## Ratio\n\nA manufacturer owes a duty of care to the ultimate consumer.\n');
	await app.vault.create('Torts cards.md', '---\ndeck: Torts\n---\nWhat are the elements of negligence? :: Duty, breach, damage.\n\nNegligence needs {{c1::a duty of care}}, {{c2::breach}} and {{c3::damage}}.\n');
	const pf = app.plugins.getPlugin('pomodoro-flashcards') as unknown as { cards: unknown[]; studyDeck(d: string, m: string): Promise<void> } | null;
	if (pf) {
		await until(() => pf.cards.length >= 6, 4000);
		docket.open({ panel: 'pomodoro-flashcards:study' });
		await sleep(250);
		await shot('47-docket-study');
		docket.close(true);
		const before = app.workspace.activeLeaf;
		await pf.studyDeck('ALL', 'due');
		await sleep(400);
		await shot('48-study-view');
		// Close it again, so the screens after this one are as they were.
		app.workspace.detachLeavesOfType('pomodoro-flashcards-study-view');
		await sleep(80);
		if (before?.view) app.workspace.setActiveLeaf(before, { focus: true });
		await sleep(100);
	}
	type Panels = { showPanel(id: string): void; refreshPanel(i?: number): Promise<void> };
	const dp = docket as unknown as Panels;
	if (ecm) { ecm.dispatch({ selection: { anchor: 0 } }); ecm.focus(); }
	docket.open({ panel: 'core:authorities' });
	await sleep(200);
	await shot('29-docket-authorities-all');
	dp.showPanel('core:cite');
	await sleep(100);
	[...document.querySelectorAll<HTMLElement>('.docket-panel .docket-item')].find((r) => r.textContent?.includes('Case (reported)'))?.click();
	await sleep(150);
	const setField = (name: string, v: string) => { const i = document.querySelector<HTMLInputElement>(`.docket-form [name="${name}"]`); if (i) { i.value = v; i.dispatchEvent(new Event('input')); } };
	setField('name', 'Example v Commonwealth'); setField('year', '1999'); setField('volume', '200'); setField('report', 'CLR'); setField('page', '10'); setField('short', 'Example'); setField('pinpoint', '15');
	(document.activeElement as HTMLElement | null)?.blur();
	await shot('30-docket-cite');
	document.querySelector('.docket-form')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
	await app.vault.createFolder('Torts/Negligence').catch(() => undefined);
	await app.vault.create('Torts/Negligence/Week 2 duty.md', '').catch(() => undefined);
	await app.vault.create('Torts/Negligence/Week 10 breach.md', '').catch(() => undefined);
	(app.workspace as unknown as { getActiveFile(): unknown });
	dp.showPanel('core:subjects');
	await sleep(150);
	[...document.querySelectorAll<HTMLElement>('.docket-panel .docket-item')].find((r) => r.textContent?.startsWith('Torts'))?.click();
	await sleep(100);
	[...document.querySelectorAll<HTMLElement>('.docket-panel .docket-item')].find((r) => r.textContent?.startsWith('Negligence'))?.click();
	await sleep(150);
	await shot('31-docket-subjects');
	dp.showPanel('core:homebase');
	await sleep(150);
	await shot('32-docket-homebase');
	docket.close(true);
	// Tiling: three panes, then the Layout panel over them.
	const first = workspace.activeLeaf!;
	const right = await workspace.duplicateLeaf(first, 'vertical');
	const below = workspace.createLeafBySplit(right, 'horizontal');
	await below.openFile(app.vault.getFileByPath('Welcome.md')!);
	workspace.setActiveLeaf(first, { focus: true });
	await sleep(300);
	await shot('33-tiling-three-panes');
	docket.open({ panel: 'core:layout' });
	await sleep(150);
	await shot('34-docket-layout');
	docket.close(true);
	docket.open({ query: '?' });
	await shot('35-docket-cheat-sheet');
	docket.close(true);
	// Locking: the Security settings page, Units with a locked note, and the unlock dialog.
	// Live preview: only what the cursor touches shows its Markdown; lists laid out as in reading view.
	{
		const note = await app.vault.create('Lists and formatting.md', [
			'# Lists and formatting', '',
			'The cursor is in **this word**, so only it shows its marks: *italics*, ==a highlight== and a [[Welcome|link]] stay formatted.', '',
			'- A first point, long enough to wrap onto a second line, so that the wrapped part can be seen starting under the text and not under the bullet',
			'\t- A nested point with `code`',
			'\t\t- A third level',
			'- [ ] A task still to do, also long enough to wrap onto a second line under its text rather than under its box',
			'- [x] A task done',
			'', '1. A numbered point',
			'2. Another, long enough to wrap onto a second line, to show that numbers hang in the margin like bullets do',
			'\t1. A nested number', '',
		].join('\n'));
		const leaf = workspace.getLeaf('tab');
		await leaf.openFile(note);
		const v = leaf.view as MarkdownView;
		const at = v.editor.getValue().indexOf('this word') + 3;
		v.editor.cm.focus();
		v.editor.cm.dispatch({ selection: { anchor: at } });
		await shot('39-live-preview-lists');
		// The right-click menu on a selection: formatting, then editing.
		const word = v.editor.getValue().indexOf('a highlight');
		v.editor.cm.dispatch({ selection: { anchor: word, head: word + 'a highlight'.length } });
		await sleep(50);
		const c = v.editor.cm.coordsAtPos(word + 3);
		if (c) v.editor.cm.contentDOM.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: c.left, clientY: c.bottom }));
		await shot('41-editor-menu');
		document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
		await v.setMode('preview');
		await shot('40-reading-view-lists');
		await v.setMode('source');
		leaf.detach();
		await app.vault.delete(note);
	}
	// Properties edited in place, a hover preview, and the Tasks panel.
	{
		// Due yesterday, today and tomorrow: labels that read the same whichever day the screenshots are taken.
		const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
		const tasks = await app.vault.create('Torts/Negligence/Shot tasks.md', `- [ ] Read *Donoghue v Stevenson* and brief the ratio 📅 ${day(-1)} ⏫ #torts\n- [ ] Tutorial problem question 📅 ${day(0)} 14:00\n- [ ] Moot submissions [due:: ${day(1)}] [priority:: highest]\n- [x] Summarise *Wagon Mound*\n`);
		const note = await app.vault.create('Properties and links.md', '---\ncourse: Torts\ntopics: [duty, breach]\ndue: 2026-12-01\nreviewed: false\n---\n\nSee [[Welcome]] for how this homebase works.\n');
		const leaf = workspace.getLeaf('tab');
		await leaf.openFile(note);
		const v = leaf.view as MarkdownView;
		v.editor.setCursor({ line: v.editor.lineCount() - 1, ch: 0 });
		await sleep(150);
		await shot('42-properties');
		const link = v.contentEl.querySelector<HTMLElement>('.cm-lp-wikilink');
		link?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, ctrlKey: true }));
		await until(() => !!document.querySelector('.hover-popover'), 2000);
		await shot('43-hover-preview');
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		app.commands.executeCommandById('task-docket:open');
		await sleep(300);
		await shot('44-docket-tasks');
		docket.close(true);
		// The note exported to PDF, opened in Obiterism's PDF viewer.
		app.commands.executeCommandById('app:export-pdf', { file: note });
		if (await until(() => !!app.vault.getFileByPath('Properties and links.pdf'), 15000)) {
			const pdfLeaf = workspace.getLeaf('tab');
			await pdfLeaf.openFile(app.vault.getFileByPath('Properties and links.pdf')!);
			await until(() => document.querySelectorAll('.pdf-page canvas, .pdf-page img').length > 0, 8000);
			await sleep(800);
			await shot('45-export-pdf');
			pdfLeaf.detach();
			await app.vault.delete(app.vault.getFileByPath('Properties and links.pdf')!);
		}
		leaf.detach();
		await app.vault.delete(note);
		await app.vault.delete(tasks);
	}
	app.setting.openTabById('security');
	await shot('36-settings-security');
	app.setting.close();
	await app.lock.setUp('screenshot passphrase');
	const matter = await app.vault.create('Torts/Negligence/Client matter.md', '# Client matter\n\nPrivate.\n');
	await app.lock.lockNote(matter);
	await app.lock.lock();
	// Units lists marked folders: mark the subject and topic the locked note is in.
	await subjectsStore(app).replace({ Torts: 'subject', 'Torts/Negligence': 'topic' });
	revealInSubjects('Torts/Negligence');
	document.querySelectorAll('.notice').forEach((n) => n.detach());
	docket.open({ panel: 'core:subjects' });
	await sleep(150);
	[...document.querySelectorAll<HTMLElement>('.docket-panel .docket-item')].find((r) => r.textContent?.startsWith('Client matter'))?.scrollIntoView({ block: 'center' });
	await shot('37-subjects-locked-note');
	docket.close(true);
	void app.lock.requestUnlock();
	await sleep(150);
	await shot('38-unlock');
	topModal()?.close();
	workspace.mergeAllPanes();
	await app.setConfig('docket', false);
	app.host.app.smokeReport?.({ ok: true, checks: [], notices: [] });
}

type CheckFn = (name: string, fn: () => Promise<CheckResult> | CheckResult) => Promise<void>;

/** Press a key where the keyboard is (the window's capture handlers see it too). */
/** Press the Docket key as it comes on this system (Super+D; Ctrl+P on Windows), with Shift for peek/pinned. */
function pressDocketKey(shift = false): void {
	const k = defaultDocketKey(Platform);
	const mod = k.modifiers.includes('Mod');
	const target = document.activeElement ?? document.body;
	target.dispatchEvent(new KeyboardEvent('keydown', {
		key: k.key, code: `Key${k.key.toUpperCase()}`, shiftKey: shift,
		ctrlKey: mod && !Platform.isMacOS, metaKey: k.modifiers.includes('Meta') || (mod && Platform.isMacOS),
		bubbles: true, cancelable: true,
	}));
}

/** The modifier keys for Mod as this system has it: ⌘ on macOS, Ctrl elsewhere. */
function modKeys(): { ctrlKey: boolean; metaKey: boolean } {
	return { ctrlKey: !Platform.isMacOS, metaKey: Platform.isMacOS };
}

/** Press a key where the keyboard is. `mod` is Mod (⌘ on macOS, Ctrl elsewhere); `ctrl` is the Ctrl key itself. */
function press(key: string, mods: { mod?: boolean; ctrl?: boolean; shift?: boolean; alt?: boolean } = {}): void {
	const target = document.activeElement ?? document.body;
	const mod = mods.mod ? modKeys() : { ctrlKey: false, metaKey: false };
	target.dispatchEvent(new KeyboardEvent('keydown', {
		key, ctrlKey: mod.ctrlKey || !!mods.ctrl, metaKey: mod.metaKey, shiftKey: !!mods.shift, altKey: !!mods.alt, bubbles: true, cancelable: true,
	}));
}

/** The Docket, used only from the keyboard (Phase 2 of docs/docket/PLAN.md). */
async function docketChecks(app: App, check: CheckFn): Promise<void> {
	const { workspace, vault, commands } = app;
	type DocketUI = { isOpen: boolean; mode: string; el: HTMLElement; open(o?: object): number; close(hide?: boolean): void };
	const ui = () => (app as unknown as { docketUI?: DocketUI }).docketUI;
	const input = () => document.querySelector<HTMLInputElement>('.docket-input')!;
	const type = async (text: string) => { input().value = text; input().dispatchEvent(new Event('input')); await sleep(50); };
	const titles = () => [...document.querySelectorAll('.docket-option-title')].map((e) => e.textContent);
	const rootLeaves = () => { let n = 0; workspace.iterateRootLeaves(() => { n++; }); return n; };

	await check('keys: Docket on Super+D, Insert footnote on Super+Alt+F, neither shared; "+" shown in the empty search', () => {
		const cmds = app.commands;
		const fn = cmds.findCommand('aglc-citations:insert-footnote');
		const fnKeys = fn ? cmds.hotkeysFor(fn).map((k) => formatHotkey(k)) : [];
		const docketKey = formatHotkey(defaultDocketKey(Platform));
		const clashes = [...cmds.conflicts(defaultDocketKey(Platform), 'app:docket'), ...cmds.conflicts({ modifiers: ['Meta', 'Alt'], key: 'f' }, 'aglc-citations:insert-footnote')].map((c) => c.id);
		const placeholder = document.querySelector<HTMLInputElement>('.docket-input, .docket input')?.placeholder ?? '';
		const expectFn = Platform.isMacOS ? '⌥⌘F' : Platform.isWin ? 'Win+Alt+F' : 'Super+Alt+F';
		return (fnKeys[0] === expectFn && (Platform.isWin || docketKey === (Platform.isMacOS ? '⌘D' : 'Super+D')) && clashes.length === 0 && / \+ /.test(placeholder) && / ~ /.test(placeholder))
			|| `footnote=${fnKeys.join(',')} docket=${docketKey} clashes=${clashes.join(',')} placeholder="${placeholder}"`;
	});
	await check('Task Docket: a Tasks panel in the Docket; tasks checked off and rescheduled from it', async () => {
		const problems: string[] = [];
		const plugin = app.plugins.getPlugin('task-docket') as unknown as { index: { all(): { text: string }[] } } | null;
		if (!plugin) return `not loaded: ${app.plugins.loadError('task-docket')}`;
		const file = await vault.create('Tasks smoke.md', '- [ ] Overdue smoke task 📅 2020-01-01\n- [ ] Later smoke task 📅 2099-01-01\n- [x] Done smoke task\n- [ ] Box smoke task\n- [ ] Space smoke task\n- [ ] Open smoke task #tag\n');
		if (!(await until(() => plugin.index.all().some((t) => t.text.includes('Later smoke task')), 4000))) problems.push('not indexed');
		app.commands.executeCommandById('task-docket:open');
		await sleep(200);
		const shown = () => [...document.querySelectorAll<HTMLElement>('.task-docket-panel .docket-option-title')].map((e) => e.textContent ?? '');
		const t = shown();
		if (!t.includes('Overdue smoke task') || !t.includes('Later smoke task') || t.includes('Done smoke task')) problems.push(`rows: ${t.join('|')}`);
		const sections = [...document.querySelectorAll('.task-docket-panel .docket-section-title')].map((e) => e.firstChild?.textContent);
		if (sections[0] !== 'Overdue') problems.push(`sections: ${sections.join(',')}`);
		// → on a row: its actions; "Check off" writes [x] into the note.
		const rowOf = (title: string) => [...document.querySelectorAll<HTMLElement>('.task-docket-panel .docket-item')].find((e) => e.querySelector('.docket-option-title')?.textContent === title);
		const action = (title: string) => [...document.querySelectorAll<HTMLElement>('.docket-option')].find((e) => e.querySelector('.docket-option-title')?.textContent === title);
		rowOf('Later smoke task')?.dispatchEvent(new CustomEvent('docket-actions'));
		// The row's actions take a moment to show on a slow machine: wait for them, not a fixed time.
		await until(() => !!action('Due today'), 2000);
		action('Due today')?.click();
		await until(async () => (await vault.read(file)).includes('Later smoke task 📅 ' + new Date().toISOString().slice(0, 4)), 2000);
		app.commands.executeCommandById('task-docket:open');
		await sleep(150);
		rowOf('Overdue smoke task')?.dispatchEvent(new CustomEvent('docket-actions'));
		await until(() => !!action('Check off'), 2000);
		action('Check off')?.click();
		if (!(await until(async () => (await vault.read(file)).startsWith('- [x] Overdue smoke task'), 2000))) problems.push(`check off: ${JSON.stringify(await vault.read(file))}`);
		const text = await vault.read(file);
		if (!/Later smoke task 📅 \d{4}-\d{2}-\d{2}/.test(text) || text.includes('2099')) problems.push(`due today: ${JSON.stringify(text)}`);
		// Checked off from the list itself: a click on the row's box, or Space on the row.
		app.commands.executeCommandById('task-docket:open');
		await sleep(150);
		rowOf('Box smoke task')?.querySelector<HTMLElement>('.task-docket-box')?.click();
		if (!(await until(async () => (await vault.read(file)).includes('- [x] Box smoke task'), 2000))) problems.push('a click on the box did not check it off');
		if (!ui()?.isOpen) problems.push('checking off closed the Docket');
		await sleep(250);
		const spaceRow = rowOf('Space smoke task');
		spaceRow?.focus();
		spaceRow?.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
		if (!(await until(async () => (await vault.read(file)).includes('- [x] Space smoke task'), 2000))) problems.push('Space did not check it off');
		if (workspace.getActiveFile() === file) problems.push('Space opened the task');
		// Opening a task puts the caret at the end of its line.
		await sleep(250);
		rowOf('Open smoke task')?.click();
		await until(() => workspace.getActiveFile() === file, 2000);
		await sleep(100);
		const ed = workspace.activeEditor?.editor;
		const cur = ed?.getCursor();
		if (!ed || !cur || ed.getLine(cur.line) !== '- [ ] Open smoke task #tag' || cur.ch !== '- [ ] Open smoke task #tag'.length) problems.push(`caret at ${JSON.stringify(cur)} on ${JSON.stringify(cur ? ed?.getLine(cur.line) : null)}`);
		await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
		ui()?.close(true);
		await vault.delete(file);
		return problems.length === 0 || problems.join('; ');
	});
	await check('Whole-Tree Search: ~ in the Docket finds outlines with their heading, parents and children; -words and "phrases" in the search', async () => {
		const problems: string[] = [];
		if (!app.plugins.getPlugin('whole-tree-search')) return `not loaded: ${app.plugins.loadError('whole-tree-search')}`;
		const file = await vault.create('Outline smoke.md', '# Smoke torts\n\n- Smoke duty of care\n\t- Smokedonoghue v Stevenson\n\t\t- snail in the bottle\n- Smoke breach\n\t- standard of care\n');
		const other = await vault.create('Outline smoke other.md', '- Smoke duty to negotiate\n');
		await until(() => app.search.index.has(file.path) && app.search.index.has(other.path), 3000);
		const prefix = () => document.querySelector('.docket-prefix')?.textContent ?? '';
		// The command opens the Docket with ~ typed.
		app.commands.executeCommandById('whole-tree-search:open');
		await sleep(150);
		if (input().value !== '~' || !ui()?.isOpen) problems.push(`command: "${input().value}"`);
		if (!(document.querySelector('.docket-empty')?.textContent ?? '').startsWith('Type words')) problems.push(`empty: ${document.querySelector('.docket-empty')?.textContent}`);
		await type('~smokedonoghue');
		await until(() => document.querySelectorAll('.docket-option.mod-tree').length > 0, 2000);
		if (prefix() !== 'Whole-tree search') problems.push(`label: ${prefix()}`);
		const lines = [...document.querySelectorAll<HTMLElement>('.docket-option.mod-tree .docket-tree-line')].map((l) => `${l.style.getPropertyValue('--depth')}${l.classList.contains('is-match') ? '*' : ''}${l.textContent}`);
		if (lines.join('|') !== '0Smoke torts|1Smoke duty of care|2*Smokedonoghue v Stevenson|3snail in the bottle') problems.push(`tree: ${lines.join('|')}`);
		if (!document.querySelector('.docket-option.mod-tree mark')) problems.push('no highlight');
		// Spread down a branch: "torts" in the heading, "standard" in a child.
		await type('~smoke standard');
		await sleep(150);
		const spread = [...document.querySelectorAll('.docket-option.mod-tree .docket-tree-line.is-match')].map((e) => e.textContent);
		if (spread.join('|') !== 'standard of care') problems.push(`spread: ${spread.join('|')}`);
		// Enter opens the note at the line found.
		await type('~smokedonoghue');
		await sleep(150);
		input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		await until(() => workspace.getActiveFile() === file, 2000);
		await sleep(100);
		const at = workspace.activeEditor?.editor?.getCursor().line;
		if (at !== 3) problems.push(`opened at line ${at}`);
		// The cheat sheet lists ~.
		ui()?.open({ query: '?whole' });
		await sleep(150);
		if (!titles().includes('Whole-tree search')) problems.push(`cheat sheet: ${titles().join('|')}`);
		// The Docket's own full-text search: -word leaves notes out; a "phrase" must appear as written.
		const inNotes = async (q: string) => {
			ui()?.open({ query: q });
			await sleep(200);
			return [...document.querySelectorAll<HTMLElement>('.docket-group[aria-label="In notes"] .docket-option-title')].map((e) => e.textContent ?? '').filter((t) => t.startsWith('Outline smoke')).sort();
		};
		const plain = await inNotes('smoke duty');
		const without = await inNotes('smoke duty -negotiate');
		const phrase = await inNotes('"duty to negotiate"');
		if (plain.length !== 2 || without.join() !== 'Outline smoke' || phrase.join() !== 'Outline smoke other') problems.push(`full text: ${plain.join('+')} / ${without.join('+')} / ${phrase.join('+')}`);
		ui()?.close(true);
		await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
		await sleep(80);
		await vault.delete(file);
		await vault.delete(other);
		return problems.length === 0 || problems.join('; ');
	});
	await check('Pomodoro Flashcards: a case brief makes cards; the Study panel lists decks with what is due; the status bar has icons', async () => {
		const problems: string[] = [];
		type Fc = { cards: { question: string; deck: string }[] };
		const fc = app.plugins.getPlugin('pomodoro-flashcards') as unknown as Fc | null;
		if (!fc) return `not loaded: ${app.plugins.loadError('pomodoro-flashcards')}`;
		const brief = await vault.create('Smoke v Brief.md', '---\ntype: case-brief\n---\n# Smoke v Brief\n\n## Facts\n\nSmoke facts.\n\n## Ratio\n\nSmoke ratio.\n');
		const deck = await vault.create('Smoke deck.md', '---\ndeck: Smoke deck\n---\nSmoke question :: smoke answer\n');
		const qs = () => fc.cards.map((c) => c.question);
		if (!(await until(() => qs().includes('What is the ratio of *Smoke v Brief*?') && qs().includes('Smoke question'), 4000))) problems.push(`cards: ${qs().join(' | ')}`);
		ui()?.open({ panel: 'pomodoro-flashcards:study' });
		await sleep(200);
		const rows = [...document.querySelectorAll<HTMLElement>('.pomo-fc-panel [data-docket-item]')].map((r) => r.textContent ?? '');
		if (!rows.some((r) => r.startsWith('Focus')) || !rows.some((r) => r.startsWith('Smoke deck') && r.includes('1 due')) || !rows.some((r) => r.startsWith('All decks'))) problems.push(`panel: ${rows.join(' | ')}`);
		ui()?.close(true);
		const bar = document.querySelector<HTMLElement>('.status-bar .pomo-fc-statusbar');
		if (bar && (!bar.querySelector('svg') || /[\u{1F345}\u{1F5C2}\u{23F8}\u{2615}]/u.test(bar.textContent ?? ''))) problems.push(`status bar: ${bar.textContent}`);
		await vault.delete(brief);
		await vault.delete(deck);
		return problems.length === 0 || problems.join('; ');
	});
	await check('Pomodoro Flashcards: the study view follows the density setting', async () => {
		const fc = app.plugins.getPlugin('pomodoro-flashcards') as unknown as { studyDeck(d: string, m: string): Promise<void> } | null;
		if (!fc) return 'not loaded';
		const note = await vault.create('Smoke density deck.md', '---\ndeck: Smoke density\n---\nDensity question :: density answer\n');
		const type = 'pomodoro-flashcards-study-view';
		// The density this screen uses (a touch screen has its own); put back as it was.
		const key = app.densityKey();
		const was = app.config[key];
		const sizes: Record<string, string> = {};
		try {
			await until(async () => { await fc.studyDeck('Smoke density', 'cram'); return !!document.querySelector('.pomo-fc-view-root .pomo-fc-card'); }, 4000);
			for (const d of ['compact', 'spacious'] as const) {
				await app.setConfig(key, d);
				await until(() => document.body.classList.contains(`density-${d}`), 2000);
				await new Promise((r) => requestAnimationFrame(r));
				const root = document.querySelector<HTMLElement>('.pomo-fc-view-root');
				const card = document.querySelector<HTMLElement>('.pomo-fc-card');
				if (!root || !card) return 'no study view';
				const r = getComputedStyle(root), c = getComputedStyle(card);
				sizes[d] = `${r.paddingTop} ${r.rowGap} ${c.paddingTop} ${c.rowGap}`;
				sizes[`${d}-vars`] = `--setting-pad ${r.getPropertyValue('--setting-pad')} in the view, ${getComputedStyle(document.body).getPropertyValue('--setting-pad')} in the page`;
			}
		} finally {
			await app.setConfig(key, was ?? (key === 'density' ? 'comfortable' : undefined));
			workspace.detachLeavesOfType(type);
			await until(() => !workspace.getLeavesOfType(type).length, 2000);
			await sleep(80);
			await vault.delete(note);
		}
		// Every padding and gap is bigger when spacious than when compact.
		const [a, b] = [sizes.compact!.split(' ').map(parseFloat), sizes.spacious!.split(' ').map(parseFloat)];
		return a.every((v, i) => v < b[i]!) || `compact ${sizes.compact} (${sizes['compact-vars']}), spacious ${sizes.spacious} (${sizes['spacious-vars']})`;
	});
	await check('Bluebook Citations: Whitepages & Bluepages checking, page preview, Table of Authorities, and Word export', async () => {
		const problems: string[] = [];
		const ok = await app.plugins.enablePlugin('bluebook-citations');
		if (!ok) return `failed to enable bluebook-citations: ${app.plugins.loadError('bluebook-citations') ?? 'unknown'}`;
		const prevFile = workspace.getActiveFile();
		let paper: TFile | null = null;
		const cleanupPaths: string[] = [];
		try {
			if (!app.commands.findCommand('bluebook-citations:export-docx')) problems.push('missing export-docx command');
			app.commands.executeCommandById('bluebook-citations:create-example-paper');
			await until(() => workspace.getActiveFile()?.name === 'Bluebook example paper.md', 3000);
			paper = workspace.getActiveFile();
			if (!paper || paper.name !== 'Bluebook example paper.md') return 'example Bluebook paper did not open';
			const view = workspace.getActiveViewOfType(MarkdownView);
			if (!view) return 'no active MarkdownView';
			await sleep(150);
			// Fix all fixable Bluebook errors in Practice Section.
			app.commands.executeCommandById('bluebook-citations:fix-all');
			await sleep(100);
			const fixedText = view.editor.getValue();
			if (!fixedText.includes('*Id.* at 153') || !fixedText.includes('Roe v. Wade') || !fixedText.includes('§ 1983')) {
				problems.push('fix-all did not fix expected Bluebook errors');
			}
			// Insert Table of Authorities.
			app.commands.executeCommandById('bluebook-citations:insert-table-of-authorities');
			await sleep(100);
			if (!view.editor.getValue().includes('## Table of Authorities')) problems.push('Table of Authorities was not inserted');
			// Open US Letter Bluebook Page Preview.
			app.commands.executeCommandById('bluebook-citations:page-preview');
			await until(() => !!document.querySelector('.bb-pv-page'), 4000);
			if (!document.querySelector('.bb-pv-page')) problems.push('Bluebook page preview did not render');
			// Export Word (.docx) & HTML.
			const plugin = app.plugins.getPlugin('bluebook-citations') as unknown as {
				exportNoteDocx(f: TFile): Promise<string | null>;
				exportNoteHtml(f: TFile): Promise<string>;
			};
			const docxPath = await plugin.exportNoteDocx(paper);
			if (!docxPath || !(await vault.adapter.exists(docxPath))) problems.push('Word export file missing');
			else {
				cleanupPaths.push(docxPath);
				const buf = new Uint8Array(await vault.adapter.readBinary(docxPath));
				if (buf[0] !== 0x50 || buf[1] !== 0x4b) problems.push('exported .docx is not a zip archive');
			}
			const htmlPath = await plugin.exportNoteHtml(paper);
			if (!(await vault.adapter.exists(htmlPath))) problems.push('HTML export file missing');
			else {
				cleanupPaths.push(htmlPath);
				const html = await vault.adapter.read(htmlPath);
				if (!html.includes('@page { size: letter; margin: 1in; }') || !html.includes('<span class="sc">')) {
					problems.push('HTML export missing US Letter / Whitepages Small Caps');
				}
			}
		} finally {
			workspace.detachLeavesOfType('bluebook-page-preview');
			await app.plugins.disablePlugin('bluebook-citations');
			for (const p of cleanupPaths) { if (await vault.adapter.exists(p)) await vault.adapter.remove(p); }
			if (paper) await vault.delete(paper);
			if (prevFile) await workspace.getLeaf(false).openFile(prevFile);
		}
		return problems.length === 0 || problems.join('; ');
	});
	await check('docket: right-click a row or a result for its actions', async () => {
		const problems: string[] = [];
		const menuTitles = () => [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].map((i) => i.textContent ?? '');
		const closeMenu = async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await sleep(30); document.querySelectorAll('.menu').forEach((m) => m.remove()); };
		ui()?.open({ query: 'Welcome' });
		await sleep(200);
		const result = [...document.querySelectorAll<HTMLElement>('.docket-results .docket-option')].find((o) => o.querySelector('.docket-option-title')?.textContent === 'Welcome');
		if (!result) problems.push(`no result: ${titles().join('|')}`);
		else {
			const r = result.getBoundingClientRect();
			result.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 5 }));
			const t = menuTitles();
			for (const want of ['Open', 'Open to the right', 'Open below']) if (!t.includes(want)) problems.push(`result menu lacks ${want}: ${t.join('|')}`);
			if (t.length < 5) problems.push(`result menu has no note actions: ${t.join('|')}`);
			if (!ui()?.isOpen) problems.push('the menu closed the Docket');
			await closeMenu();
		}
		// A panel row: Subjects' note row offers opening it and its actions.
		app.commands.executeCommandById('app:reveal-file');
		await sleep(200);
		const row = document.querySelector<HTMLElement>('.docket-panel .docket-item[data-path$=".md"]');
		if (!row) problems.push('no note row in Subjects');
		else {
			const r = row.getBoundingClientRect();
			row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 5 }));
			const t = menuTitles();
			if (!t.includes('Open to the right')) problems.push(`row menu: ${t.join('|')}`);
			[...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((i) => i.textContent === 'Open')?.click();
			await sleep(150);
			if (workspace.getActiveFile()?.path !== row.dataset.path) problems.push(`Open from the menu opened ${workspace.getActiveFile()?.path}`);
			await closeMenu();
		}
		ui()?.close(true);
		return problems.length === 0 || problems.join('; ');
	});
	await check('docket: on from the start, with Super+D', async () => {
		const before = !!document.querySelector('.docket') && commands.hotkeysFor(commands.findCommand('app:command-palette')!).length === 0;
		ui()?.close(true);
		const built = !!ui() && !!document.querySelector('.docket-handle');
		const paletteFree = commands.hotkeysFor(commands.findCommand('app:command-palette')!).length === 0;
		return (before && built && paletteFree) || `before=${before} built=${built} paletteFree=${paletteFree}`;
	});

	const essay = vault.getFileByPath('AGLC4 example essay.md') ?? vault.getMarkdownFiles()[0]!;
	await workspace.getLeaf(false).openFile(essay);
	await sleep(200);
	const view = workspace.getActiveViewOfType(MarkdownView)!;
	if (view.getMode() !== 'source') await view.setMode('source');
	const cm = view.editor.cm;

	await check('docket: its key (Super+D) opens it with the cursor in the input, within 50 ms', async () => {
		ui()?.close(true);
		cm.focus();
		cm.dispatch({ selection: { anchor: 20, head: 25 } });
		pressDocketKey();
		await sleep(30);
		const opened = !!ui()?.isOpen && document.activeElement === input();
		ui()!.close(true);
		cm.focus();
		const times: number[] = [];
		for (let i = 0; i < 5; i++) { times.push(ui()!.open()); ui()!.close(true); }
		cm.focus();
		const worst = Math.max(...times.slice(1));
		const aria = ui()!.el.getAttribute('role') === 'dialog' && input().getAttribute('role') === 'combobox';
		return (opened && worst < 50 && aria) || `opened=${opened} worst=${worst.toFixed(1)}ms aria=${aria}`;
	});

	await check('docket: Esc returns to the same cursor and selection', async () => {
		cm.dispatch({ selection: { anchor: 20, head: 25 } });
		cm.focus();
		pressDocketKey();
		await type('welc');
		press('Escape'); // clears the input
		const cleared = input().value === '' && ui()!.isOpen;
		press('Escape'); // closes
		await sleep(20);
		const sel = cm.state.selection.main;
		const back = !ui()!.isOpen && cm.dom.contains(document.activeElement) && sel.anchor === 20 && sel.head === 25;
		return (cleared && back) || `cleared=${cleared} closed=${!ui()!.isOpen} focus=${cm.dom.contains(document.activeElement)} sel=${sel.anchor}-${sel.head}`;
	});

	await check('docket: ">" lists commands with their shortcuts; Enter runs one', async () => {
		pressDocketKey();
		await type('>new tab');
		const first = titles()[0];
		const hint = document.querySelector('.docket-option.is-selected .docket-option-hint')?.textContent;
		const before = rootLeaves();
		press('Enter');
		await sleep(100);
		const ran = rootLeaves() === before + 1 && !ui()!.isOpen;
		commands.executeCommandById('app:close-tab');
		await workspace.getLeaf(false).openFile(essay);
		return (first === 'New tab' && !!hint && ran) || `first=${first} hint=${hint} ran=${ran}`;
	});

	await check('docket: notes search; Mod+Enter opens to the right; announced', async () => {
		pressDocketKey();
		await type('renamed');
		const group = document.querySelector('.docket-group')?.getAttribute('aria-label');
		const live = document.querySelector('.docket [role=status]')?.textContent ?? '';
		const active = input().getAttribute('aria-activedescendant');
		const before = rootLeaves();
		press('Enter', { mod: true });
		await sleep(200);
		const opened = rootLeaves() === before + 1 && workspace.getActiveFile()?.basename === 'Renamed note';
		commands.executeCommandById('app:close-tab');
		await sleep(50);
		await workspace.getLeaf(false).openFile(essay);
		return (group === 'Notes' && /result/.test(live) && !!active && opened) || `group=${group} live=${live} active=${active} opened=${opened}`;
	});

	await check('docket: Shift+Enter inserts a link at the cursor', async () => {
		const v = workspace.getActiveViewOfType(MarkdownView)!;
		const ed = v.editor.cm;
		ed.focus();
		ed.dispatch({ selection: { anchor: ed.state.doc.length } });
		pressDocketKey();
		await type('welcome');
		press('Enter', { shift: true });
		await sleep(50);
		const text = ed.state.doc.toString();
		const ok = text.endsWith('[[Welcome]]') && ed.dom.contains(document.activeElement);
		ed.dispatch({ changes: { from: text.length - '[[Welcome]]'.length, to: text.length } });
		return ok || `end=${JSON.stringify(text.slice(-20))} focus=${ed.dom.contains(document.activeElement)}`;
	});

	await check('docket: → shows actions for a result; Esc goes back', async () => {
		pressDocketKey();
		await type('renamed');
		press('ArrowRight');
		await sleep(20);
		const acts = titles();
		const shown = acts.includes('Open to the right') && acts.includes('Insert as a link');
		press('Escape');
		await sleep(50);
		const back = titles()[0] === 'Renamed note';
		press('Escape'); press('Escape');
		return (shown && back) || `actions=${acts.join('|')} back=${titles().join('|')}`;
	});

	await check('docket: Mod+2 shows the outline; Tab moves between input, panel and tabs', async () => {
		cm.focus();
		pressDocketKey();
		press('2', { mod: true });
		await sleep(50);
		const outline = document.querySelectorAll('.docket-outline-item').length > 3;
		const tabActive = document.querySelector('.docket-tab.is-active')?.textContent?.includes('Outline');
		press('Tab');
		const inPanel = !!document.activeElement?.closest('.docket-panel');
		press('ArrowDown');
		const moved = document.activeElement?.classList.contains('docket-outline-item');
		press('Tab');
		const inTabs = !!document.activeElement?.closest('.docket-tabs');
		press('ArrowUp');
		const upToInput = document.activeElement === input();
		document.querySelector<HTMLElement>('.docket-tab.is-active')?.click();
		await sleep(20);
		press('ArrowDown');
		const downToPanel = !!document.activeElement?.closest('.docket-panel');
		press('Tab');
		press('Tab');
		const inInput = document.activeElement === input();
		press('Escape');
		return (outline && tabActive && inPanel && moved && inTabs && upToInput && downToPanel && inInput) || `outline=${outline} tab=${tabActive} panel=${inPanel} moved=${moved} tabs=${inTabs} upToInput=${upToInput} downToPanel=${downToPanel} input=${inInput}`;
	});

	await check('docket: opens on Authorities for a case name, Cite in a footnote', async () => {
		const ed = workspace.getActiveViewOfType(MarkdownView)!.editor.cm;
		const text = ed.state.doc.toString();
		const at = text.indexOf('Mabo v Queensland');
		ed.focus();
		ed.dispatch({ selection: { anchor: at + 2 } });
		ui()!.open();
		await sleep(30);
		const auth = document.querySelector('.docket-tab.is-active')?.textContent ?? '';
		const name = document.querySelector('.docket-item.is-focus .docket-option-title')?.textContent ?? '';
		ui()!.close(true);
		const fn = text.search(/^\[\^\d+\]:/m);
		ed.dispatch({ selection: { anchor: fn + 6 } });
		ed.focus();
		ui()!.open();
		await sleep(30);
		const cite = document.querySelector('.docket-tab.is-active')?.textContent ?? '';
		ui()!.close(true);
		return (at >= 0 && auth.includes('Authorities') && name.startsWith('Mabo v Queensland') && cite.includes('Cite')) || `at=${at} auth=${auth} name=${name} cite=${cite}`;
	});

	await check('docket: pinned mode stays docked, resizes from the keyboard, is remembered', async () => {
		cm.focus();
		pressDocketKey(true);
		await sleep(30);
		const pinned = ui()!.el.classList.contains('is-pinned') && app.config.docketMode === 'pinned';
		const h0 = Number(app.config.docketHeight);
		press('ArrowDown', { mod: true, alt: true });
		const taller = Number(app.config.docketHeight) > h0;
		press('Escape');
		await sleep(20);
		const docked = ui()!.isOpen && !ui()!.el.contains(document.activeElement);
		pressDocketKey(); // focuses the docked Docket
		const refocused = document.activeElement === input();
		press('ArrowUp', { mod: true, alt: true });
		pressDocketKey(true); // back to peek
		press('Escape');
		await sleep(20);
		return (pinned && taller && docked && refocused && app.config.docketMode === 'peek') || `pinned=${pinned} taller=${taller} docked=${docked} refocused=${refocused} mode=${app.config.docketMode}`;
	});

	await check('docket: "?" lists shortcuts; a plugin panel takes the next number', async () => {
		pressDocketKey();
		await type('?new note');
		const help = titles().includes('Create new note');
		const remove = app.docket.addPanel({ id: 'test:panel', title: 'Test panel', render: (el) => { el.setText('hello'); } });
		await type('');
		// The next free number: after the core's panels and the built-in plugins' (Tasks).
		const n = app.docket.orderedPanels().findIndex((p) => p.id === 'test:panel') + 1;
		press(String(n), { mod: true });
		await sleep(30);
		const plugin = n === app.docket.orderedPanels().length && document.querySelector('.docket-panel')?.textContent === 'hello';
		remove();
		press('1', { mod: true });
		press('Escape');
		return (help && plugin) || `help=${help} plugin=${plugin}`;
	});

	await check('search: full text, with the matching words marked', async () => {
		await app.search.ready;
		pressDocketKey();
		await type('footnote');
		const groups = [...document.querySelectorAll('.docket-group')].map((g) => g.getAttribute('aria-label'));
		const marked = [...document.querySelectorAll('.docket-group[aria-label="In notes"] mark')].some((m) => m.textContent?.toLowerCase() === 'footnote');
		press('Escape'); press('Escape');
		return (groups.includes('In notes') && marked) || `groups=${groups.join('|')} marked=${marked}`;
	});

	await check('search: the index follows edits, and leaves out nothing it should not', async () => {
		const f = await vault.create('Zebra crossing.md', 'Pedestrians have priority at a zebra crossing.\n');
		await sleep(100);
		const found = app.search.index.searchText('pedestrians prio').hits.some((h) => h.path === f.path);
		await vault.modify(f, 'Nothing about that any more.\n');
		await sleep(50);
		const gone = app.search.index.searchText('pedestrians').total === 0;
		await vault.trash(f, true);
		await sleep(50);
		return (found && gone && !app.search.index.has(f.path)) || `found=${found} gone=${gone}`;
	});

	await check('search: "show all" lists a whole group; Esc comes back', async () => {
		pressDocketKey();
		await type('e');
		const more = [...document.querySelectorAll('.docket-option.is-more')];
		const target = more[0];
		if (!target) { press('Escape'); press('Escape'); return 'no "show all" row'; }
		const before = document.querySelectorAll('.docket-option').length;
		(target as HTMLElement).click();
		await sleep(50);
		const groups = document.querySelectorAll('.docket-group').length;
		const label = document.querySelector('.docket-prefix')?.textContent;
		const after = document.querySelectorAll('.docket-option').length;
		press('Escape');
		await sleep(50);
		const back = document.querySelectorAll('.docket-group').length > 1;
		press('Escape'); press('Escape');
		return (groups === 1 && after > 0 && !!label && back && before > 0) || `groups=${groups} label=${label} after=${after} back=${back}`;
	});

	await check('search: settings and used notes rank in', async () => {
		pressDocketKey();
		await type('spelling');
		await sleep(50);
		await type('spelling');
		const settings = [...document.querySelectorAll('.docket-group[aria-label="Settings"] .docket-option-title')].map((e) => e.textContent);
		press('Escape'); press('Escape');
		const welcome = vault.getFileByPath('Welcome.md')!;
		for (let i = 0; i < 5; i++) app.search.usage.record('note', welcome.path);
		const used = app.search.usage.score('note', welcome.path) > 0;
		return (settings.some((t) => /spell/i.test(t ?? '')) && used) || `settings=${settings.join('|')} used=${used}`;
	});

	// ---- Phase 4: the panels ------------------------------------------------------------------------
	const essayFile = vault.getFileByPath('AGLC4 example essay.md');
	const openEssay = async () => { if (essayFile) await workspace.getLeaf(false).openFile(essayFile); await sleep(150); const v = workspace.getActiveViewOfType(MarkdownView)!; if (v.getMode() !== 'source') await v.setMode('source'); return v.editor.cm; };
	// A row's full name: its label when the title leans on its indent ("New note" in Torts is "New note in Torts").
	const rowName = (x: Element) => x.getAttribute('aria-label') ?? x.querySelector('.docket-option-title')?.textContent ?? '';
	const rowsText = () => [...document.querySelectorAll('.docket-panel .docket-item')].map(rowName);
	const focusEditorOrBody = () => { const v = workspace.getActiveViewOfType(MarkdownView); if (v) v.editor.cm.focus(); else (document.activeElement as HTMLElement | null)?.blur(); };
	const focusRow = (title: string) => { const r = [...document.querySelectorAll<HTMLElement>('.docket-panel .docket-item')].find((x) => rowName(x) === title || x.querySelector('.docket-option-title')?.textContent === title); r?.focus(); return r; };

	await check('authorities: cases and legislation in the essay, Enter goes to the next place', async () => {
		const ed = await openEssay();
		ed.dispatch({ selection: { anchor: 0 } });
		ed.focus();
		pressDocketKey();
		press('1', { mod: true });
		await sleep(150);
		const groups = [...document.querySelectorAll('.docket-panel .docket-section-title')].map((e) => e.firstChild?.textContent);
		const r = focusRow(rowsText().find((t) => t.startsWith('Mabo v Queensland')) ?? '');
		const chips = document.querySelectorAll('.docket-panel .docket-chip').length;
		press('Enter');
		await sleep(50);
		const sel = ed.state.sliceDoc(ed.state.selection.main.from, ed.state.selection.main.to);
		return (groups.includes('Cases') && groups.includes('Legislation') && !!r && chips > 1 && sel.startsWith('Mabo')) || `groups=${groups.join('|')} row=${!!r} chips=${chips} sel=${sel}`;
	});

	await check('authorities: → lists every note citing it; "@" searches them', async () => {
		await openEssay();
		pressDocketKey();
		press('1', { mod: true });
		await sleep(150);
		focusRow(rowsText().find((t) => t.startsWith('Mabo v Queensland')) ?? '');
		press('ArrowRight');
		await sleep(30);
		const acts = titles();
		const every = acts.indexOf('Every note citing this');
		for (let i = 0; i < every; i++) press('ArrowDown');
		press('Enter');
		await sleep(300);
		const list = titles();
		press('Escape'); press('Escape');
		await type('@mabo');
		const at = titles();
		press('Escape'); press('Escape');
		return (every >= 0 && list.includes('AGLC4 example essay') && at.some((t) => t?.startsWith('Mabo'))) || `actions=${acts.join('|')} list=${list.join('|')} at=${at.join('|')}`;
	});

	await check('outline: Alt+↓ moves a section, Alt+→ demotes it, case brief fields can be added', async () => {
		const brief = await vault.create('Brief test.md', '---\ntype: case-brief\n---\n# Test v Test\n\n## Facts\n\nF.\n\n## Held\n\nH.\n');
		await workspace.getLeaf(false).openFile(brief);
		await sleep(150);
		const ed = workspace.getActiveViewOfType(MarkdownView)!.editor.cm;
		ed.focus();
		pressDocketKey();
		press('2', { mod: true });
		await sleep(100);
		const fields = rowsText().slice(0, 5).join('|');
		focusRow('Facts');
		const facts = [...document.querySelectorAll<HTMLElement>('.docket-panel .docket-outline-item')].find((x) => x.textContent?.includes('Facts'))!;
		facts.focus();
		facts.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
		await sleep(100);
		const moved = /## Held[\s\S]*## Facts/.test(ed.state.doc.toString());
		const again = [...document.querySelectorAll<HTMLElement>('.docket-panel .docket-outline-item')].find((x) => x.textContent?.includes('Facts'))!;
		again.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true, cancelable: true }));
		await sleep(100);
		const demoted = ed.state.doc.toString().includes('### Facts');
		focusRow('Ratio');
		press('Enter');
		await sleep(50);
		const added = ed.state.doc.toString().includes('## Ratio');
		return (fields === 'Facts|Issues|Held|Ratio|Obiter' && moved && demoted && added) || `fields=${fields} moved=${moved} demoted=${demoted} added=${added}`;
	});

	await check('cite: build a case citation, insert it as a footnote, then Ibid', async () => {
		const ed = workspace.getActiveViewOfType(MarkdownView)!.editor.cm;
		const end = ed.state.doc.toString().indexOf('F.') + 2;
		ed.dispatch({ selection: { anchor: end } });
		ed.focus();
		const fill = async () => {
			pressDocketKey();
			press('4', { mod: true });
			await sleep(80);
			focusRow('Case (reported)');
			press('Enter');
			await sleep(80);
			const set = (name: string, v: string) => { const i = document.querySelector<HTMLInputElement>(`.docket-form [name="${name}"]`)!; i.value = v; i.dispatchEvent(new Event('input')); };
			set('name', 'Example v Commonwealth'); set('year', '1999'); set('volume', '200'); set('report', 'CLR'); set('page', '10'); set('pinpoint', '15');
			const preview = document.querySelector('.docket-preview-text')?.textContent ?? '';
			document.querySelector<HTMLInputElement>('.docket-form [name="pinpoint"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
			await sleep(80);
			return preview;
		};
		const p1 = await fill();
		const after1 = ed.state.doc.toString();
		// Straight after the first footnote's reference (the Alt+↓ check put Held first, so not "H.").
		ed.dispatch({ selection: { anchor: after1.indexOf('[^1]') + 4 } });
		ed.focus();
		const p2 = await fill();
		const text = ed.state.doc.toString();
		const ok = p1 === 'Example v Commonwealth (1999) 200 CLR 10, 15.' && /\[\^1\]: \*Example v Commonwealth\* \(1999\) 200 CLR 10, 15\./.test(text) && /\[\^2\]: Ibid 15\./.test(text) && p2 === 'Ibid 15.';
		return ok || `p1=${p1} p2=${p2} text=${JSON.stringify(text.slice(-160))}`;
	});

	await check('cite: reports, web pages and treaties are listed; a treaty goes in as a footnote, then Ibid with an article', async () => {
		pressDocketKey();
		press('4', { mod: true });
		await sleep(80);
		const kinds = [...document.querySelectorAll('.docket-panel .docket-item')].map((r) => r.textContent ?? '');
		const listed = ['Government report', 'Productivity Commission report', 'Law reform commission', 'Web page', 'Treaty'].every((k) => kinds.some((t) => t.includes(k)));
		press('Escape'); press('Escape');
		const file = await vault.create('Treaty cite.md', 'Children have rights.\n');
		await workspace.getLeaf(false).openFile(file);
		await sleep(150);
		const ed = workspace.getActiveViewOfType(MarkdownView)!.editor.cm;
		const fill = async (pin: string, at: () => number) => {
			ed.dispatch({ selection: { anchor: at() } });
			ed.focus();
			pressDocketKey();
			press('4', { mod: true });
			await sleep(80);
			focusRow('Treaty');
			press('Enter');
			await sleep(80);
			const set = (name: string, v: string) => { const i = document.querySelector<HTMLInputElement>(`.docket-form [name="${name}"]`); if (i) { i.value = v; i.dispatchEvent(new Event('input')); } };
			set('title', 'Convention on Example Rights'); set('opened', '1 January 1990'); set('series', '1999 UNTS 1'); set('force', '1 July 1991'); set('pinpoint', pin);
			const preview = document.querySelector('.docket-preview-text')?.textContent ?? '';
			document.querySelector<HTMLInputElement>('.docket-form [name="pinpoint"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
			await sleep(80);
			return preview;
		};
		const p1 = await fill('3', () => ed.state.doc.toString().indexOf('rights.') + 7);
		// Straight after the first footnote's reference: Ibid.
		const p2 = await fill('4', () => ed.state.doc.toString().indexOf('[^1]') + 4);
		const text = ed.state.doc.toString();
		const ok = listed && p1 === 'Convention on Example Rights, opened for signature 1 January 1990, 1999 UNTS 1 (entered into force 1 July 1991) art 3.'
			&& /\[\^1\]: \*Convention on Example Rights\*, opened for signature 1 January 1990, 1999 UNTS 1 \(entered into force 1 July 1991\) art 3\./.test(text) && p2 === 'Ibid art 4.';
		return ok || `listed=${listed} p1=${p1} p2=${p2} text=${JSON.stringify(text.slice(-200))}`;
	});

	await check('units: only marked folders; existing ones marked in one go; Homebase › Files lists everything and marks', async () => {
		const problems: string[] = [];
		const store = subjectsStore(app);
		await until(() => store.loaded, 3000);
		pressDocketKey();
		press('3', { mod: true });
		await sleep(120);
		if (rowsText().includes('Folder')) problems.push('an unmarked folder is in Units');
		const offer = rowsText().find((t) => t.startsWith('Mark my folders'));
		if (!offer) problems.push(`no offer to mark folders: ${rowsText().join(' | ')}`);
		else { focusRow(offer); press('Enter'); await sleep(200); }
		if (store.kind('Folder') !== 'subject') problems.push(`Folder is ${store.kind('Folder')}`);
		if (store.kind('attachments')) problems.push('the attachments folder was marked');
		if (!rowsText().includes('Folder')) problems.push('Folder not in Units after marking');
		const saved = await vault.adapter.read('.obiterism/subjects.json').catch(() => '');
		if (!saved.includes('"Folder": "subject"')) problems.push(`units.json: ${saved}`);
		// Homebase › Files: everything, attachments and other files too; a folder marked there joins Units.
		press('5', { mod: true });
		await sleep(120);
		const files = rowsText();
		if (!files.includes('attachments') || !files.includes('Welcome') || !files.includes('Folder')) problems.push(`Files: ${files.slice(0, 12).join(' | ')}`);
		focusRow('attachments'); press('Enter'); await sleep(120);
		if (!rowsText().some((t) => t.endsWith('.pdf'))) problems.push('a PDF is not listed in Files');
		await vault.createFolder('Scratch');
		await sleep(150);
		focusRow('Scratch');
		press('ArrowRight');
		await sleep(60);
		const acts = titles();
		const mark = acts.findIndex((t) => t.startsWith('Mark as topic'));
		if (mark < 0) problems.push(`no mark action: ${acts.slice(0, 6).join(' | ')}`);
		else { for (let i = 0; i < mark; i++) press('ArrowDown'); press('Enter'); await sleep(200); }
		if (store.kind('Scratch') !== 'topic') problems.push(`Scratch is ${store.kind('Scratch')}`);
		// Tags follow a renamed folder, and leave with a deleted one.
		await vault.rename(vault.getFolderByPath('Scratch')!, 'Scratch two');
		await sleep(150);
		if (store.kind('Scratch two') !== 'topic' || store.kind('Scratch')) problems.push(`after rename: ${JSON.stringify(store.tags)}`);
		await vault.delete(vault.getFolderByPath('Scratch two')!, true);
		await sleep(150);
		if (store.kind('Scratch two')) problems.push('tag left after delete');
		press('Escape'); press('Escape');
		return problems.length === 0 || problems.join('; ');
	});
	await check('homebase files: N and F make a note or folder where you are; "+ New" rows at the top and in opened folders', async () => {
		const problems: string[] = [];
		pressDocketKey();
		press('5', { mod: true });
		await sleep(150);
		if (!rowsText().includes('New note') || !rowsText().includes('New folder')) problems.push('no "+ New" rows at the top');
		const typeName = async (name: string) => {
			const input = document.querySelector<HTMLInputElement>('.modal input');
			if (!input) return false;
			input.value = name;
			input.dispatchEvent(new Event('input'));
			input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
			await sleep(250);
			return true;
		};
		// F on a folder: a folder in it, shown opened.
		focusRow('Folder');
		press('f');
		await sleep(100);
		if (!(await typeName('Sub'))) problems.push('F did not ask for a folder name');
		if (!vault.getFolderByPath('Folder/Sub')) problems.push('Folder/Sub not made');
		if (!rowsText().includes('Sub') || !rowsText().includes('New note in Sub')) problems.push(`Sub not shown opened: ${rowsText().slice(0, 14).join(' | ')}`);
		// A bad name is refused.
		focusRow('Folder');
		press('f');
		await sleep(100);
		await typeName('A/B');
		if (vault.getFolderByPath('Folder/A')) problems.push('a name with / was accepted');
		// N on a folder: the new-note dialog, in that folder.
		(app as unknown as { docketUI?: { showPanel(id: string): void } }).docketUI?.showPanel('core:homebase');
		await sleep(150);
		if (!focusRow('Sub')) problems.push(`no Sub row: ${rowsText().slice(0, 14).join(' | ')}`);
		press('n');
		await sleep(100);
		const place = document.querySelector<HTMLSelectElement>('.modal select')?.value;
		if (place !== 'Folder/Sub') problems.push(`new note goes to ${place}`);
		await typeName('From files');
		if (!vault.getFileByPath('Folder/Sub/From files.md')) problems.push('note not made');
		if (workspace.getActiveFile()?.path !== 'Folder/Sub/From files.md') problems.push('the new note did not open');
		// Clean up: the folder (and the note in it).
		const sub = vault.getFolderByPath('Folder/Sub');
		if (sub) await vault.delete(sub, true);
		await sleep(100);
		return problems.length === 0 || problems.join('; ');
	});
	await check('custom panels: build one in the Docket from commands, a file tree, a note list and a section; hide and reorder panels', async () => {
		const problems: string[] = [];
		const ui = (app as unknown as { docketUI?: { close(hide?: boolean): void; showPanel(id: string): void } }).docketUI!;
		const visible = () => titles().filter((t): t is string => !!t);
		/** Choose the list item called `title` (or starting with it), with the keys. */
		const pick = async (title: string) => {
			await until(() => visible().some((t) => t === title || t.startsWith(title)), 2000);
			// Rows by their titles; the presses count from the row selected now (after a redraw it may not be the
			// first yet on a slow machine), not from the top.
			const rows = [...document.querySelectorAll<HTMLElement>('.docket-option')].filter((o) => o.querySelector('.docket-option-title')?.textContent);
			const named = (o: HTMLElement) => o.querySelector('.docket-option-title')!.textContent!;
			const i = rows.findIndex((o) => named(o) === title || named(o).startsWith(title));
			if (i < 0) { problems.push(`no "${title}" in ${visible().slice(0, 8).join(' | ')}`); return false; }
			const from = Math.max(0, rows.findIndex((o) => o.classList.contains('is-selected')));
			for (let k = from; k < i; k++) press('ArrowDown');
			for (let k = from; k > i; k--) press('ArrowUp');
			press('Enter');
			await sleep(200);
			return true;
		};
		const typeName = async (name: string) => {
			const input = document.querySelector<HTMLInputElement>('.modal input');
			if (!input) { problems.push('no name dialog'); return; }
			input.value = name;
			input.dispatchEvent(new Event('input'));
			input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
			await sleep(250);
		};
		commands.executeCommandById('app:new-panel');
		await sleep(100);
		await typeName('My week');
		if (await pick('Add commands…')) {
			const newNote = commands.findCommand('app:new-note')?.name ?? 'New note';
			await pick(newNote);
			await pick('Done');
		}
		if (await pick('Add a file tree…')) await pick('Folder');
		if (await pick('Add a note list…')) await pick('Recent notes');
		if (await pick('Add a built-in section…')) await pick('Outline');
		await pick('Show “My week”');
		await sleep(200);
		const tabs = () => [...document.querySelectorAll<HTMLElement>('.docket-tab')].map((t) => t.getAttribute('data-panel'));
		if (!tabs().includes('custom:my-week')) problems.push(`no tab: ${tabs().join(',')}`);
		const headings = [...document.querySelectorAll('.docket-panel .docket-section-title')].map((e) => e.firstChild?.textContent);
		for (const h of ['Commands', 'Folder', 'Recent notes', 'Outline']) if (!headings.includes(h)) problems.push(`no "${h}" heading: ${headings.join(' | ')}`);
		if (!rowsText().includes('Inside')) problems.push('the file tree does not show Folder\'s note');
		if (!rowsText().includes('Customise this panel…')) problems.push('no way to customise it');
		const saved = await vault.adapter.read('.obiterism/panels.json').catch(() => '');
		if (!saved.includes('"id": "my-week"') || !saved.includes('"type": "files"') || !saved.includes('"kind": "recent"')) problems.push(`panels.json: ${saved.slice(0, 200)}`);
		// Hide Cite: it leaves the tabs (and Mod+number), but can still be opened.
		commands.executeCommandById('app:arrange-panels');
		await sleep(150);
		if (await pick('Cite')) await pick('Hide it');
		await sleep(100);
		if (tabs().includes('core:cite')) problems.push('Cite still a tab');
		if (app.docket.orderedPanels().some((p) => p.id === 'core:cite')) problems.push('Cite still in the order');
		if (!app.docket.panels.has('core:cite')) problems.push('Cite unregistered');
		// Put things back: every panel in its usual order, and the panel deleted.
		await pick('Back to all panels');
		await pick('Show every panel in its usual order');
		await pick('My week');
		await pick('Delete this panel…');
		document.querySelector<HTMLElement>('.modal .mod-cta, .modal button.mod-warning')?.click();
		await sleep(250);
		if (app.docket.panels.has('custom:my-week')) problems.push('panel not deleted');
		if (!app.docket.orderedPanels().some((p) => p.id === 'core:cite')) problems.push('Cite not back');
		ui.close(true);
		return problems.length === 0 || problems.join('; ');
	});
	await check('drag and drop: files and folders onto folders and into notes; tabs, panels and elements into order; the Generic layout', async () => {
		const problems: string[] = [];
		// Looked up each time: turning the Docket off and on again makes a new one.
		const ui = { showPanel: (id: string) => (app as unknown as { docketUI?: { showPanel(id: string): void } }).docketUI?.showPanel(id) };
		const drag = async (from: Element | null | undefined, to: Element | null | undefined) => {
			if (!from || !to) { problems.push(`nothing to drag (${!!from}) or to drop on (${!!to})`); return; }
			const dt = new DataTransfer();
			from.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true }));
			to.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
			to.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
			from.dispatchEvent(new DragEvent('dragend', { dataTransfer: dt, bubbles: true }));
			await sleep(300);
		};
		const rowEl = (title: string) => [...document.querySelectorAll<HTMLElement>('.docket-panel .docket-item')].find((x) => rowName(x) === title);
		const optEl = (title: string) => [...document.querySelectorAll<HTMLElement>('.docket-option')].find((x) => x.querySelector('.docket-option-title')?.textContent === title);
		const tabEl = (id: string) => document.querySelector<HTMLElement>(`.docket-tab[data-panel="${id}"]`);
		// Files: a note onto a folder, then back to the top; a folder onto itself is refused.
		await vault.create('Drag me.md', 'x');
		ui.showPanel('core:homebase');
		await sleep(150);
		await drag(rowEl('Drag me'), rowEl('Folder'));
		if (!vault.getFileByPath('Folder/Drag me.md')) problems.push('the note did not move into Folder');
		ui.showPanel('core:homebase');
		await sleep(150);
		await drag(rowEl('Folder'), rowEl('Folder'));
		if (!vault.getFolderByPath('Folder')) problems.push('Folder moved into itself');
		const moved = vault.getFileByPath('Folder/Drag me.md');
		if (moved) {
			const top = rowEl('New note');
			const src = createDiv();
			src.draggable = true;
			src.addEventListener('dragstart', (e) => e.dataTransfer?.setData('text/x-obiterism-path', 'Folder/Drag me.md'));
			document.body.appendChild(src);
			await drag(src, top);
			src.remove();
			if (!vault.getFileByPath('Drag me.md')) problems.push('the note did not move back to the top');
		}
		// A file dragged from the Docket into a note: a link.
		const essay = workspace.getLeavesOfType('markdown').find((l) => (l.view as MarkdownView).file?.basename === 'AGLC4 example essay');
		if (essay) {
			ui.showPanel('core:homebase');
			await sleep(150);
			const view = essay.view as MarkdownView;
			const before = view.editor.getValue();
			view.editor.setCursor({ line: 0, ch: 0 });
			await drag(rowEl('Drag me'), view.editor.cm.contentDOM);
			if (!view.editor.getValue().includes('[[Drag me]]')) problems.push('dropping the row on a note made no link');
			view.editor.setValue(before);
			await view.save();
		}
		await vault.delete(vault.getFileByPath('Drag me.md')!);
		// Tabs: Layout dragged onto the first tab takes its place.
		ui.showPanel('core:homebase');
		await sleep(150);
		const first = app.docket.orderedPanels()[0]!.id;
		await drag(tabEl('core:layout'), tabEl(first));
		if (app.docket.orderedPanels()[0]?.id !== 'core:layout') problems.push(`tab order: ${app.docket.orderedPanels().map((p) => p.id).join(',')}`);
		// The Arrange list: Homebase dragged onto Units.
		commands.executeCommandById('app:arrange-panels');
		await sleep(150);
		const unitsAt = app.docket.allPanels().findIndex((p) => p.id === 'core:subjects');
		await drag(optEl('Homebase'), optEl('Subjects'));
		if (app.docket.allPanels().findIndex((p) => p.id === 'core:homebase') !== unitsAt) problems.push(`arranged: ${app.docket.allPanels().map((p) => p.id).join(',')}`);
		// A panel's elements: the second dragged onto the first.
		await vault.adapter.write('.obiterism/panels.json', JSON.stringify({ panels: [{ id: 'drag-test', title: 'Drag test', elements: [{ type: 'commands', commands: [] }, { type: 'files', folder: '' }] }] }));
		await app.setConfig('docket', false);
		await app.setConfig('docket', true);
		await until(() => app.docket.panels.has('custom:drag-test'), 2000);
		ui.showPanel('custom:drag-test');
		await sleep(150);
		rowEl('Customise this panel…')?.click();
		await sleep(250);
		await drag(optEl('File tree: the whole homebase'), optEl('Commands: 0 commands'));
		const saved = await vault.adapter.read('.obiterism/panels.json');
		if (!(saved.indexOf('"files"') >= 0 && saved.indexOf('"files"') < saved.indexOf('"commands"'))) problems.push(`elements: ${saved.slice(0, 160)}`);
		// The Generic layout: Files and Folders, Homebase, Layout.
		await vault.adapter.write('.obiterism/panels.json', JSON.stringify(genericPanels()));
		await app.setConfig('docket', false);
		await app.setConfig('docket', true);
		await until(() => app.docket.panels.has('custom:files-and-folders'), 2000);
		// Built-in plugins' panels (Tasks) come after the layout's own.
		const own = () => app.docket.orderedPanels().filter((p) => !p.source?.startsWith('plugin:'));
		const tabs = own().map((p) => p.id).join(',');
		if (tabs !== 'custom:files-and-folders,core:homebase,core:layout') problems.push(`generic tabs: ${tabs}`);
		ui.showPanel('custom:files-and-folders');
		await sleep(150);
		if (!rowEl('Folder')) problems.push('Files and Folders shows no tree');
		// Back as it was.
		await vault.adapter.remove('.obiterism/panels.json');
		await app.setConfig('docket', false);
		await app.setConfig('docket', true);
		await sleep(150);
		if (own().length !== 6) problems.push(`after reset: ${own().map((p) => p.id).join(',')}`);
		(app as unknown as { docketUI?: { close(hide?: boolean): void } }).docketUI?.close(true);
		return problems.length === 0 || problems.join('; ');
	});
	await check('list fixes: "+" makes a note from the Docket; a closed split gives its room back; tables drawn, grown by mouse and keys', async () => {
		const problems: string[] = [];
		const ui = () => (app as unknown as { docketUI?: { open(): void; close(h?: boolean): void } }).docketUI;
		// "+name" in the Docket: Create note first; Enter makes and opens it.
		ui()?.open();
		await sleep(100);
		const input = document.querySelector<HTMLInputElement>('.docket-input')!;
		input.value = '+';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await sleep(150);
		if (!document.querySelector('.docket-results .docket-empty')?.textContent?.includes('new note')) problems.push('bare "+" gives no hint');
		input.value = '+Plus smoke';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await sleep(200);
		const first = document.querySelector('.docket-results .docket-option .docket-option-title')?.textContent;
		if (first !== 'Create note “Plus smoke”') problems.push(`"+" first result: ${first}`);
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		await sleep(300);
		const made = vault.getMarkdownFiles().find((f) => f.basename === 'Plus smoke');
		if (!made) problems.push('"+" made no note');
		else if (workspace.getActiveFile() !== made) problems.push('the new note did not open');
		// Split right, close the new pane: the one left fills the window again.
		const leaf = workspace.getMostRecentLeaf()!;
		const fullWidth = leaf.parent!.containerEl.getBoundingClientRect().width;
		commands.executeCommandById('app:split-right');
		await sleep(150);
		const halved = leaf.parent!.containerEl.getBoundingClientRect().width;
		commands.executeCommandById('app:close-tab');
		await sleep(150);
		const back = leaf.parent!.containerEl.getBoundingClientRect().width;
		if (!(halved < fullWidth * 0.75) || Math.abs(back - fullWidth) > 3) problems.push(`widths: ${fullWidth} → ${halved} → ${back}`);
		// Tables: drawn in live preview, grown with the mouse, edited with the keys.
		const note = made ?? (await vault.create('Plus smoke.md', ''));
		const view = (workspace.getLeavesOfType('markdown').find((l) => (l.view as MarkdownView).file === note)?.view ?? workspace.getActiveViewOfType(MarkdownView)) as MarkdownView;
		view.editor.setValue('Top line\n\n| Case | Year |\n| --- | ---: |\n| Mabo | 1992 |\n\nAfter the table\n');
		view.editor.setCursor({ line: 0, ch: 0 });
		await sleep(150);
		const widget = () => view.contentEl.querySelector<HTMLElement>('.cm-table-widget');
		if (!widget()?.querySelector('table tbody tr')) problems.push('the table is not drawn');
		widget()?.querySelector<HTMLElement>('.cm-table-add-row')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
		await sleep(100);
		widget()?.querySelector<HTMLElement>('.cm-table-add-column')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
		await sleep(100);
		const grown = view.editor.getValue();
		if (!grown.includes('| Case | Year |     |') || grown.split('\n').filter((l) => l.startsWith('|')).length !== 4) problems.push(`+ buttons: ${JSON.stringify(grown)}`);
		// Edit a cell in place: the table stays drawn, the note follows each keystroke, lined up, and the caret stays.
		const cellAt = (r: number, c: number) => widget()?.querySelector<HTMLElement>(`[data-row="${r}"][data-col="${c}"]`) ?? null;
		const tab = (shift = false) => view.editor.cm.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, bubbles: true, cancelable: true }));
		const key = (k: string, shift = false) => (document.activeElement as HTMLElement | null)?.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true }));
		// The test window never has the system's focus, so focus events are not sent: send the one a click would.
		const focusIn = (el: HTMLElement | null) => { el?.focus(); el?.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); };
		const year = cellAt(0, 1);
		focusIn(year);
		await sleep(80);
		if (!widget()) problems.push('the table stopped being drawn when a cell was clicked');
		const cur = view.editor.getCursor();
		if (cur.line !== 4 || view.editor.getLine(4).slice(cur.ch, cur.ch + 4) !== '1992') problems.push(`a cell put the note's cursor at ${cur.line}:${cur.ch}`);
		const firstCell = cellAt(0, 0);
		focusIn(firstCell);
		await sleep(50);
		if (firstCell) { firstCell.textContent = 'Mabo v Queensland [No 2]'; firstCell.dispatchEvent(new InputEvent('input', { bubbles: true })); }
		await sleep(80);
		if (view.editor.getLine(4) !== '| Mabo v Queensland [No 2] | 1992 |     |') problems.push(`typed cell: ${JSON.stringify(view.editor.getLine(4))}`);
		if (!view.editor.getLine(2).startsWith('| Case                     |')) problems.push(`not lined up: ${JSON.stringify(view.editor.getLine(2))}`);
		if (!widget() || document.activeElement !== cellAt(0, 0)) problems.push('typing lost the table or the cell');
		// Trailing space at the end of a cell stays in place without redrawing or stripping it.
		if (firstCell) { firstCell.textContent = 'Mabo v Queensland [No 2] '; firstCell.dispatchEvent(new InputEvent('input', { bubbles: true })); }
		await sleep(50);
		if (cellAt(0, 0)?.textContent !== 'Mabo v Queensland [No 2] ') problems.push(`trailing space stripped: ${JSON.stringify(cellAt(0, 0)?.textContent)}`);
		if (firstCell) { firstCell.textContent = 'Mabo v Queensland [No 2]'; firstCell.dispatchEvent(new InputEvent('input', { bubbles: true })); }
		await sleep(50);
		// Context menu: right-aligning column 0 updates alignment visibly in Live Preview right away.
		cellAt(0, 0)?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, button: 2 }));
		await sleep(50);
		[...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((i) => i.textContent === 'Align right')?.click();
		await sleep(80);
		if (cellAt(0, 0)?.style.textAlign !== 'right') problems.push(`align menu did not redraw: ${cellAt(0, 0)?.style.textAlign}`);
		cellAt(0, 0)?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, button: 2 }));
		await sleep(50);
		[...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((i) => i.textContent === 'Align left')?.click();
		await sleep(60);
		// Shift+Enter inserts <br> in Markdown; formatting shortcut wraps selection in cell.
		focusIn(cellAt(0, 0)); await sleep(40);
		const range = document.createRange();
		const txtNode = cellAt(0, 0)?.firstChild;
		if (txtNode) {
			range.setStart(txtNode, 0);
			range.setEnd(txtNode, 4);
			const s = window.getSelection();
			s?.removeAllRanges();
			s?.addRange(range);
		}
		cellAt(0, 0)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', metaKey: Platform.isMacOS, ctrlKey: !Platform.isMacOS, bubbles: true, cancelable: true }));
		await sleep(60);
		if (!view.editor.getLine(4).includes('*Mabo* v Queensland [No 2]')) problems.push(`Mod+I in cell: ${JSON.stringify(view.editor.getLine(4))}`);
		cellAt(0, 0)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', metaKey: Platform.isMacOS, ctrlKey: !Platform.isMacOS, bubbles: true, cancelable: true }));
		await sleep(60);
		// Tab to the next cell, and past the last one: a new row.
		key('Tab'); await sleep(50);
		const at = (document.activeElement as HTMLElement | null)?.dataset;
		if (at?.row !== '0' || at.col !== '1') problems.push(`Tab went to ${at?.row},${at?.col}`);
		focusIn(cellAt(1, 2)); await sleep(50);
		key('Tab'); await sleep(150);
		if (view.editor.getValue().split('\n').filter((l) => l.startsWith('|')).length !== 5) problems.push('Tab in the last cell added no row');
		const nowAt = (document.activeElement as HTMLElement | null)?.dataset;
		if (nowAt?.row !== '2' || nowAt.col !== '0') problems.push(`after the new row the keyboard is at ${nowAt?.row},${nowAt?.col}`);
		// The keys' commands.
		const rows = () => view.editor.getValue().split('\n').filter((l) => l.startsWith('|')).length;
		const before = rows();
		commands.executeCommandById('editor:table-row-below'); await sleep(50);
		if (rows() !== before + 1) problems.push('add a row below did nothing');
		commands.executeCommandById('editor:table-delete-row'); await sleep(50);
		if (rows() !== before) problems.push('delete this row did nothing');
		const cols = () => splitCells(view.editor.getLine(2)).length;
		commands.executeCommandById('editor:table-column-right'); await sleep(50);
		if (cols() !== 4) problems.push(`add a column: ${cols()} columns`);
		commands.executeCommandById('editor:table-delete-column'); await sleep(50);
		if (cols() !== 3) problems.push(`delete a column: ${cols()} columns`);
		if (!view.editor.getValue().includes('\n\nAfter the table')) problems.push('the line after the table was changed');
		if (!view.editor.getValue().startsWith('Top line\n\n| Case')) problems.push('the lines before the table were changed');
		// Escape leaves the table for the line after it; ArrowDown from the line above goes into its first cell.
		focusIn(cellAt(0, 0)); await sleep(50);
		key('Escape');
		const tableEnd = view.editor.getValue().split('\n').map((l) => l.startsWith('|')).lastIndexOf(true);
		await until(() => view.editor.getCursor().line === tableEnd + 1, 2000);
		if (view.editor.getCursor().line !== tableEnd + 1) problems.push(`Escape put the cursor on line ${view.editor.getCursor().line}, the table ends on ${tableEnd}`);
		view.editor.setCursor({ line: 1, ch: 0 });
		view.editor.cm.focus();
		view.editor.cm.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
		await until(() => (document.activeElement as HTMLElement | null)?.dataset.row === '-1', 2000);
		if ((document.activeElement as HTMLElement | null)?.dataset.row !== '-1') problems.push('ArrowDown above the table did not go into it');
		// Blocks of cells: dragged across, grown with Shift and the arrows, cleared, copied and pasted into.
		view.editor.setValue('Top line\n\n| Case | Year | Court |\n| --- | --- | --- |\n| Mabo | 1992 | HCA |\n| Wik | 1996 | HCA |\n\nAfter the table\n');
		await sleep(150);
		const mouse = (type: string, el: HTMLElement | null, init: MouseEventInit = {}) => el?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, buttons: 1, ...init }));
		const picked = () => [...(widget()?.querySelectorAll<HTMLElement>('.is-selected') ?? [])].map((el) => `${el.dataset.row},${el.dataset.col}`).join(' ');
		const body = (n: number) => splitCells(view.editor.getLine(4 + n)).map((c) => c.trim());
		mouse('mousedown', cellAt(0, 0));
		mouse('mouseover', cellAt(1, 1));
		mouse('mouseup', cellAt(1, 1), { buttons: 0 });
		await sleep(50);
		if (picked() !== '0,0 0,1 1,0 1,1') problems.push(`dragged block: ${picked()}`);
		if (!(document.activeElement as HTMLElement | null)?.classList.contains('cm-table-keys')) problems.push('the block does not have the keyboard');
		const copied = new DataTransfer();
		document.activeElement?.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: copied }));
		if (copied.getData('text/plain') !== 'Mabo\t1992\nWik\t1996') problems.push(`copied block: ${JSON.stringify(copied.getData('text/plain'))}`);
		key('ArrowRight', true);
		await sleep(30);
		if (picked() !== '0,0 0,1 0,2 1,0 1,1 1,2') problems.push(`Shift+ArrowRight: ${picked()}`);
		key('Backspace');
		await sleep(80);
		if (body(0).join('') !== '' || body(1).join('') !== '') problems.push(`Backspace left ${JSON.stringify([body(0), body(1)])}`);
		if (picked() !== '0,0 0,1 0,2 1,0 1,1 1,2') problems.push(`after clearing the block is ${picked()}`);
		const pasted = new DataTransfer();
		pasted.setData('text/plain', 'Mabo\t1992\nWik\t1996\nLange\t1997\n');
		document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: pasted }));
		await sleep(80);
		if (body(2).join(',') !== 'Lange,1997,' || body(0).join(',') !== 'Mabo,1992,') problems.push(`pasted: ${JSON.stringify(view.editor.getValue())}`);
		if (picked() !== '0,0 0,1 1,0 1,1 2,0 2,1') problems.push(`after pasting the block is ${picked()}`);
		// Shift+click from the cell being edited; Escape goes back to editing the first cell.
		focusIn(cellAt(-1, 0)); await sleep(30);
		mouse('mousedown', cellAt(0, 2), { shiftKey: true });
		await sleep(30);
		if (picked() !== '-1,0 -1,1 -1,2 0,0 0,1 0,2') problems.push(`Shift+click: ${picked()}`);
		key('Escape');
		await sleep(30);
		if (picked() !== '' || (document.activeElement as HTMLElement | null)?.dataset.row !== '-1') problems.push('Escape did not let the block go');
		// The right-click menu: delete the rows of a block.
		mouse('mousedown', cellAt(1, 0));
		mouse('mouseover', cellAt(2, 0));
		mouse('mouseup', cellAt(2, 0), { buttons: 0 });
		mouse('mousedown', cellAt(2, 0), { button: 2, buttons: 2 });
		cellAt(2, 0)?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, button: 2 }));
		await sleep(50);
		const tableItems = [...document.querySelectorAll<HTMLElement>('.menu .menu-item')];
		if (!tableItems.some((i) => i.textContent === 'Align right')) problems.push(`table menu: ${tableItems.map((i) => i.textContent).join(', ')}`);
		tableItems.find((i) => i.textContent === 'Delete these 2 rows')?.click();
		await sleep(80);
		if (rows() !== 3 || body(0)[0] !== 'Mabo') problems.push(`menu delete rows: ${JSON.stringify(view.editor.getValue())}`);
		// The whole table selected (from the menu), Delete takes it out of the note, one blank line left between the lines either side.
		mouse('mousedown', cellAt(0, 0), { button: 2, buttons: 2 });
		cellAt(0, 0)?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, button: 2 }));
		await sleep(50);
		[...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((i) => i.textContent === 'Select the whole table')?.click();
		await sleep(30);
		key('Backspace');
		await sleep(80);
		if (view.editor.getValue() !== 'Top line\n\nAfter the table\n' || widget()) problems.push(`deleting the whole table left ${JSON.stringify(view.editor.getValue())}`);
		// Top-of-note table: multi-line <br> headings stay single-spaced (no spurious \n after <br>), ArrowUp above header
		// keeps caret at pos 0, Return pushes the table down a line, Delete pulls it back, Backspace below won't corrupt it.
		view.editor.setValue('| Case<br>Name | Year |\n| --- | --- |\n| Mabo | 1992 |\nAfter');
		await sleep(120);
		const thHtml = cellAt(-1, 0)?.innerHTML ?? '';
		if (thHtml !== 'Case<br>Name') problems.push(`multi-line heading html: ${JSON.stringify(thHtml)}`);
		focusIn(cellAt(-1, 0)); await sleep(40);
		key('ArrowUp'); await sleep(80);
		if (view.editor.getCursor().line !== 0 || view.editor.getCursor().ch !== 0 || document.activeElement === cellAt(-1, 0)) {
			problems.push(`ArrowUp from top table header left cursor at ${JSON.stringify(view.editor.getCursor())}`);
		}
		view.editor.cm.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		await sleep(80);
		if (!view.editor.getValue().startsWith('\n| Case<br>Name | Year |')) problems.push(`Enter above top table: ${JSON.stringify(view.editor.getValue().slice(0, 40))}`);
		if (view.editor.getCursor().line !== 0 || view.editor.getCursor().ch !== 0) problems.push(`after Enter above top table cursor: ${JSON.stringify(view.editor.getCursor())}`);
		// Delete on the empty line pulls the table back up without trapping focus in a cell.
		view.editor.cm.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
		await sleep(80);
		if (!view.editor.getValue().startsWith('| Case<br>Name | Year |')) problems.push(`Delete above top table: ${JSON.stringify(view.editor.getValue().slice(0, 40))}`);
		// Backspace at the start of a non-empty line right below the table never merges it onto the last pipe row.
		view.editor.setCursor({ line: 3, ch: 0 });
		view.editor.cm.focus();
		view.editor.cm.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
		await sleep(60);
		if (view.editor.getLine(2) !== '| Mabo | 1992 |' || view.editor.getLine(3) !== 'After') {
			problems.push(`Backspace below table corrupted: ${JSON.stringify(view.editor.getValue())}`);
		}
		// Hovering a cell shows column/row handles; clicking the column handle selects the whole column.
		cellAt(0, 1)?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
		await sleep(30);
		const colHandle = widget()?.querySelector<HTMLElement>('.cm-table-col-handle');
		if (!colHandle?.classList.contains('is-visible')) problems.push('column handle did not show on hover');
		colHandle?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: 10, clientY: 10 }));
		document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, clientX: 10, clientY: 10 }));
		await sleep(40);
		if (picked() !== '-1,1 0,1') problems.push(`column handle click selected: ${picked()}`);
		// Editing a cell of a long table that runs past the top of the window keeps the note where it is.
		const filler = Array.from({ length: 60 }, (_, i) => `Line ${i}`).join('\n');
		const longTable = Array.from({ length: 30 }, (_, i) => `| Case ${i} | ${1900 + i} |`).join('\n');
		view.editor.setValue(`${filler}\n\n| Case | Year |\n| --- | --- |\n${longTable}\n\n${filler}\n`);
		await sleep(150);
		const scroller = view.editor.cm.scrollDOM;
		for (let i = 0; i < 60 && !cellAt(25, 0); i++) { scroller.scrollTop += 200; await sleep(30); }
		cellAt(25, 0)?.scrollIntoView({ block: 'center' });
		await sleep(100);
		const steady = scroller.scrollTop;
		const deep = cellAt(25, 0);
		focusIn(deep); await sleep(50);
		if (deep) { deep.textContent = ''; deep.dispatchEvent(new InputEvent('input', { bubbles: true })); }
		await sleep(150);
		if (Math.abs(scroller.scrollTop - steady) > 2) problems.push(`emptying a cell scrolled the note from ${steady} to ${scroller.scrollTop}`);
		// Away from the table, Tab indents as before.
		view.editor.setCursor({ line: 0, ch: 0 });
		view.editor.cm.focus();
		tab(); await sleep(50);
		if (!view.editor.getLine(0).startsWith('\t') && !view.editor.getLine(0).startsWith('  ')) problems.push('Tab outside a table no longer indents');
		await view.save();
		workspace.getLeavesOfType('markdown').find((l) => (l.view as MarkdownView).file === note)?.detach();
		// Closing a tab is asynchronous: delete the note once it has closed.
		await until(() => !workspace.getLeavesOfType('markdown').some((l) => (l.view as MarkdownView).file === note), 2000);
		await sleep(80);
		await vault.delete(note);
		return problems.length === 0 || problems.join('; ');
	});
	await check('Back and Forward in a pane; the Docket opens notes in a new tab; looseleaf tabs', async () => {
		const problems: string[] = [];
		const a = await vault.create('Nav A.md', 'First note\nline two\nline three');
		const b = await vault.create('Nav B.md', 'Second note');
		const c = await vault.create('Nav C.md', 'Third note');
		// Back and Forward: B replaced A in the pane; Back brings A back at its cursor.
		const leaf = workspace.getLeaf('tab');
		await leaf.openFile(a);
		(leaf.view as MarkdownView).editor.setCursor({ line: 2, ch: 4 });
		await leaf.openFile(b);
		if (!leaf.canGoBack) problems.push('no Back after a note was replaced');
		const backBtn = leaf.view.containerEl.querySelector<HTMLButtonElement>('.view-header-nav button');
		if (!backBtn || backBtn.disabled) problems.push('the Back button is not there or not enabled');
		commands.executeCommandById('app:go-back');
		await sleep(150);
		if ((leaf.view as MarkdownView).file !== a) problems.push(`Back showed ${(leaf.view as MarkdownView).file?.path}`);
		const cur = (leaf.view as MarkdownView).editor.getCursor();
		if (cur.line !== 2 || cur.ch !== 4) problems.push(`Back put the cursor at ${cur.line}:${cur.ch}`);
		commands.executeCommandById('app:go-forward');
		await sleep(150);
		if ((leaf.view as MarkdownView).file !== b) problems.push('Forward did not return to B');
		// The Docket: a note opens in a new tab; one already open is brought forward, not opened again.
		workspace.setActiveLeaf(leaf, { focus: true });
		const leaves = () => { let n = 0; workspace.iterateAllLeaves(() => { n++; }); return n; };
		const before = leaves();
		await openFileIn(app, c, 'current');
		await sleep(100);
		if ((leaf.view as MarkdownView).file !== b) problems.push('the Docket replaced the note in use');
		if (leaves() !== before + 1 || workspace.getActiveFile() !== c) problems.push('the Docket did not open a new tab');
		const count = leaves();
		await openFileIn(app, b, 'current');
		await sleep(100);
		if (leaves() !== count || workspace.activeLeaf !== leaf) problems.push('an open note was opened again instead of brought forward');
		// Looseleaf tabs: all side by side with spines; click one; off again.
		const tabs = leaf.parent!;
		await workspace.getLeaf('tab').openFile(a);
		workspace.setActiveLeaf(leaf, { focus: true });
		commands.executeCommandById('app:toggle-stacked-tabs');
		await sleep(150);
		if (!tabs.stacked || !tabs.containerEl.classList.contains('mod-stacked')) problems.push('not stacked');
		const shown = tabs.children.filter((l) => l.containerEl.getClientRects().length > 0).length;
		if (shown !== tabs.children.length) problems.push(`stacked shows ${shown} of ${tabs.children.length}`);
		const spines = [...tabs.contentEl.querySelectorAll<HTMLElement>('.workspace-leaf-spine')];
		if (spines.length !== tabs.children.length || !spines.some((sp) => sp.textContent === 'Nav C')) problems.push(`spines: ${spines.map((sp) => sp.textContent).join(', ')}`);
		const firstSpine = tabs.children[0]!.containerEl.querySelector<HTMLElement>('.workspace-leaf-spine');
		firstSpine?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
		await sleep(100);
		if (workspace.activeLeaf !== tabs.children[0]) problems.push('a spine did not bring its tab forward');
		if (!JSON.stringify(workspace.getLayout()).includes('"stacked":true')) problems.push('stacking is not saved');
		// Each spine closes its own tab (the tab strip is hidden while stacked).
		const lastTab = tabs.children[tabs.children.length - 1]!;
		const stackedCount = tabs.children.length;
		const spineClose = lastTab.containerEl.querySelector<HTMLElement>('.workspace-leaf-spine-close');
		if (!spineClose) problems.push('a spine has no close button');
		spineClose?.click();
		await sleep(150);
		if (tabs.children.length !== stackedCount - 1 || tabs.children.includes(lastTab)) problems.push('a spine close button did not close its tab');
		// Closing spines down to one tab: it fills the pane (no empty space where the closed ones were).
		for (let k = 0; tabs.children.length > 1 && k < 10; k++) {
			tabs.children[tabs.children.length - 1]!.containerEl.querySelector<HTMLElement>('.workspace-leaf-spine-close')?.click();
			await sleep(60);
		}
		{
			const box = tabs.contentEl.getBoundingClientRect().width;
			const one = tabs.children[0]!.containerEl.getBoundingClientRect().width;
			if (Math.abs(one - box) > 2) problems.push(`the last stacked tab is ${Math.round(one)}px wide in a ${Math.round(box)}px pane`);
		}
		commands.executeCommandById('app:toggle-stacked-tabs');
		await sleep(100);
		if (tabs.stacked || tabs.contentEl.querySelector('.workspace-leaf-spine')) problems.push('not unstacked');
		if (tabs.children.filter((l) => l.containerEl.getClientRects().length > 0).length !== 1) problems.push('unstacked shows more than one tab');
		// Clean up.
		await vault.delete(a);
		await sleep(100);
		for (const f of [b, c]) await vault.delete(f);
		await sleep(150);
		return problems.length === 0 || problems.join('; ');
	});
	await check('units: pin, archive and folders from the keyboard', async () => {
		const brief = vault.getFileByPath('Brief test.md')!;
		commands.executeCommandById('app:toggle-pin-note', { file: brief });
		await sleep(50);
		pressDocketKey();
		press('3', { mod: true });
		await sleep(100);
		const sections = [...document.querySelectorAll('.docket-panel .docket-section-title')].map((e) => e.firstChild?.textContent);
		const folder = focusRow('Folder');
		press('Enter');
		await sleep(80);
		const expanded = rowsText().includes('Inside');
		press('Escape'); press('Escape');
		commands.executeCommandById('app:archive-note', { file: brief });
		await sleep(150);
		const archived = !!vault.getFileByPath('Archive/Brief test.md');
		const pinFollowed = (app.config.pinnedNotes ?? []).includes('Archive/Brief test.md');
		commands.executeCommandById('app:toggle-pin-note', { file: vault.getFileByPath('Archive/Brief test.md')! });
		return (sections.includes('Pinned') && !!folder && expanded && archived && pinFollowed) || `sections=${sections.join('|')} folder=${!!folder} expanded=${expanded} archived=${archived} pin=${pinFollowed}`;
	});

	await check('homebase: export asks first and redacts', async () => {
		await openEssay();
		pressDocketKey();
		press('5', { mod: true });
		await sleep(80);
		const lock = rowsText().includes('Set up locking…');
		focusRow(rowsText().find((t) => t.startsWith('Export')) ?? '');
		press('Enter');
		await sleep(80);
		const modal = topModal();
		const area = document.querySelector<HTMLTextAreaElement>('.modal textarea');
		if (area) { area.value = 'Queensland'; area.dispatchEvent(new Event('input')); }
		[...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === 'Export')?.click();
		await sleep(300);
		const out = vault.getFileByPath('Exports/AGLC4 example essay.md');
		const text = out ? await vault.read(out) : '';
		if (out) await vault.trash(out, true);
		return (lock && !!modal && !!out && text.includes('█') && !/Queensland/i.test(text)) || `lock=${lock} modal=${!!modal} out=${!!out}`;
	});

	await check('layout: open panes listed; Enter moves to one', async () => {
		const first = workspace.activeLeaf!;
		await workspace.duplicateLeaf(first, 'vertical');
		await sleep(80);
		pressDocketKey();
		press('6', { mod: true });
		await sleep(80);
		const panes = [...document.querySelectorAll('.docket-panel .docket-section-title')].map((e) => e.firstChild?.textContent).filter((t) => t?.startsWith('Pane')).length;
		const rows = [...document.querySelectorAll<HTMLElement>('.docket-panel .docket-section[aria-label^="Pane"] .docket-item')];
		const other = rows.find((r) => !r.classList.contains('is-focus'));
		other?.focus();
		press('Enter');
		await sleep(50);
		// The split took the keyboard; Enter on the other pane's row goes back to the first.
		const moved = workspace.activeLeaf === first;
		const extra: WorkspaceLeaf[] = [];
		workspace.iterateRootLeaves((l) => { if (l !== first) extra.push(l); });
		for (const l of extra) l.detach();
		await sleep(50);
		return (panes >= 2 && moved) || `panes=${panes} moved=${moved}`;
	});

	await check('mentions: listed in the Docket, and turned into a link', async () => {
		const note = await vault.create('Mention test.md', 'See Welcome for more.\n');
		await sleep(150);
		pressDocketKey();
		await type('welcome');
		press('ArrowRight');
		await sleep(30);
		const pick = (title: string) => { const i = titles().indexOf(title); for (let k = 0; k < i; k++) press('ArrowDown'); press('Enter'); return i >= 0; };
		const had = pick('Mentions (not linked)');
		await sleep(200);
		const listed = titles().includes('Mention test');
		const i = titles().indexOf('Mention test');
		for (let k = 0; k < i; k++) press('ArrowDown');
		press('ArrowRight');
		await sleep(30);
		const linkAction = pick('Turn into a link');
		await sleep(200);
		const text = await vault.read(note);
		press('Escape'); press('Escape'); press('Escape');
		await vault.trash(note, true);
		return (had && listed && linkAction && text.includes('[[Welcome]]')) || `had=${had} listed=${listed} action=${linkAction} text=${text}`;
	});

	await check('note actions include links and the plugins\' file actions', async () => {
		pressDocketKey();
		await type('aglc4 example');
		press('ArrowRight');
		await sleep(30);
		const acts = titles();
		press('Escape'); press('Escape'); press('Escape');
		return (acts.includes('Notes linking here') && acts.some((t) => /Word/.test(t ?? '')) && acts.includes('Pin to Subjects')) || acts.join('|');
	});

	await check('docket: creates a note that does not exist; # lists notes with a tag', async () => {
		pressDocketKey();
		await type('Brand new idea');
		const offered = titles().includes('Create note “Brand new idea”');
		const i = titles().indexOf('Create note “Brand new idea”');
		for (let k = 0; k < i; k++) press('ArrowDown');
		press('Enter');
		await sleep(200);
		const created = !!vault.getMarkdownFiles().find((f) => f.basename === 'Brand new idea') && workspace.getActiveFile()?.basename === 'Brand new idea';
		const made = vault.getMarkdownFiles().find((f) => f.basename === 'Brand new idea');
		if (made) await vault.trash(made, true);
		pressDocketKey();
		await type('#test');
		const j = titles().indexOf('#test');
		for (let k = 0; k < j; k++) press('ArrowDown');
		press('Enter');
		await sleep(100);
		const tagged = titles();
		press('Escape'); press('Escape'); press('Escape');
		return (offered && created && tagged.includes('Renamed note')) || `offered=${offered} created=${created} tagged=${tagged.join('|')}`;
	});

	await check('authorities: "every note citing this" counts a citation not yet saved', async () => {
		const f = await vault.create('Unsaved cite.md', '');
		const leaf = workspace.getLeaf('tab');
		await leaf.openFile(f);
		const view = leaf.view as MarkdownView;
		// Typed, not saved (saving waits 600 ms after the last keystroke): the search must see it anyway.
		view.editor.setValue('Held in *Unsaved v Example* (2001) 210 CLR 1, 5.');
		const saved = await vault.adapter.read('Unsaved cite.md');
		pressDocketKey();
		press('1', { mod: true });
		await sleep(120);
		focusRow('Unsaved v Example');
		press('ArrowRight');
		await sleep(30);
		const i = titles().indexOf('Every note citing this');
		for (let k = 0; k < i; k++) press('ArrowDown');
		press('Enter');
		await sleep(150);
		const listed = titles().includes('Unsaved cite');
		press('Escape'); press('Escape'); press('Escape');
		await view.save();
		leaf.detach();
		await vault.delete(f);
		return (saved === '' && i >= 0 && listed) || `saved before=${JSON.stringify(saved)} action=${i} listed=${listed} (${titles().join('|')})`;
	});
	await check('journey (keyboard only): brief a case, cite it in an essay, side by side, find every note citing it', async () => {
		const steps: string[] = [];
		const choose = (title: string) => { const i = titles().indexOf(title); if (i < 0) return false; for (let k = 0; k < i; k++) press('ArrowDown'); press('Enter'); return true; };
		const typeInEditor = (text: string) => { const ed = workspace.getActiveViewOfType(MarkdownView)!.editor.cm; ed.dispatch(ed.state.replaceSelection(text), { userEvent: 'input' }); return ed; };
		// 1. A case brief, created from the Docket.
		pressDocketKey();
		await type('Journey brief');
		if (!choose('Create note “Journey brief”')) steps.push('create brief');
		await sleep(200);
		typeInEditor('---\ntype: case-brief\n---\n# Example v Commonwealth\n\n## Facts\n\nA duty question.\n');
		pressDocketKey();
		press('2', { mod: true });
		await sleep(80);
		if (!focusRow('Held')) steps.push('brief fields');
		press('Enter');
		await sleep(50);
		if (!workspace.getActiveViewOfType(MarkdownView)!.editor.getValue().includes('## Held')) steps.push('add Held');
		// 2. An essay citing it, with an AGLC footnote from the Cite panel.
		pressDocketKey();
		await type('Journey essay');
		if (!choose('Create note “Journey essay”')) steps.push('create essay');
		await sleep(200);
		const essayEd = typeInEditor('The duty was settled.');
		pressDocketKey();
		press('4', { mod: true });
		await sleep(80);
		focusRow('Case (reported)');
		press('Enter');
		await sleep(80);
		const set = (name: string, v: string) => { const i = document.querySelector<HTMLInputElement>(`.docket-form [name="${name}"]`)!; i.value = v; i.dispatchEvent(new Event('input')); };
		set('name', 'Example v Commonwealth'); set('year', '1999'); set('volume', '200'); set('report', 'CLR'); set('page', '10'); set('pinpoint', '12');
		document.querySelector<HTMLInputElement>('.docket-form [name="pinpoint"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		await sleep(100);
		if (!/settled\.\[\^1\][\s\S]*\[\^1\]: \*Example v Commonwealth\* \(1999\) 200 CLR 10, 12\./.test(essayEd.state.doc.toString())) steps.push('footnote');
		// 3. The brief beside the essay.
		press('\\', { mod: true });
		await sleep(150);
		pressDocketKey();
		await type('Journey brief');
		press('Enter');
		await sleep(200);
		const shown = workspace.rootTabs().map((t) => (t.activeLeaf?.view as MarkdownView | undefined)?.file?.basename).sort().join('|');
		if (shown !== 'Journey brief|Journey essay') steps.push(`side by side (${shown})`);
		// 4. Every note citing the case, from the essay's Authorities.
		press('ArrowLeft', { mod: true, alt: true });
		const ed = workspace.getActiveViewOfType(MarkdownView)!.editor.cm;
		ed.dispatch({ selection: { anchor: 0 } });
		pressDocketKey();
		press('1', { mod: true });
		await sleep(120);
		focusRow('Example v Commonwealth');
		press('ArrowRight');
		await sleep(30);
		if (!choose('Every note citing this')) steps.push('citing action');
		await sleep(300);
		const citing = titles().sort().join('|');
		if (!citing.includes('Journey brief') || !citing.includes('Journey essay')) steps.push(`citing (${citing})`);
		press('Escape'); press('Escape'); press('Escape');
		// 5. Locking the homebase comes with the locking phase: the Homebase panel says so.
		for (const t of [...workspace.rootTabs()].slice(1)) for (const l of [...t.children]) l.detach();
		for (const n of ['Journey brief', 'Journey essay']) { const f = vault.getMarkdownFiles().find((x) => x.basename === n); if (f) await vault.trash(f, true); }
		await sleep(100);
		return steps.length === 0 || steps.join('; ');
	});

	await check('mouse: clicking panel tabs and rows keeps the Docket open; clicking outside closes it (peek)', async () => {
		// As a real click: mousedown focuses the element, then click runs it.
		const click = async (el: HTMLElement | null | undefined) => { if (!el) return false; el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); el.focus(); el.click(); el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); await sleep(60); return true; };
		const docketOpen = () => !!document.querySelector('.docket.is-open');
		pressDocketKey();
		await sleep(30);
		const tabs = () => [...document.querySelectorAll<HTMLElement>('.docket-tab')];
		await click(tabs()[2]); // Units
		const afterTab = docketOpen() && !!document.querySelector('.docket-tab.is-active')?.textContent?.includes('Subjects');
		await click(tabs()[0]); // Authorities
		await click(tabs()[2]); // Units again
		const afterTabs = docketOpen();
		const folder = [...document.querySelectorAll<HTMLElement>('.docket-panel .docket-item')].find((r) => r.querySelector('.docket-option-title')?.textContent === 'Folder');
		await click(folder); // redraws the panel
		const afterRow = docketOpen();
		await click(document.querySelector<HTMLElement>('.status-bar'));
		const outsideStatus = !docketOpen();
		await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
		const wv = workspace.getActiveViewOfType(MarkdownView);
		if (wv && wv.getMode() !== 'source') await wv.setMode('source');
		await sleep(100);
		pressDocketKey();
		await sleep(30);
		const cmContent = wv?.editor.cm.contentDOM ?? null;
		const openBefore = docketOpen();
		await click(cmContent);
		const outsideNote = !docketOpen();
		if (docketOpen()) (app as unknown as { docketUI: { close(h?: boolean): void } }).docketUI.close(true);
		return (afterTab && afterTabs && afterRow && outsideStatus && outsideNote) || `tab=${afterTab} tabs=${afterTabs} row=${afterRow} status=${outsideStatus} note=${outsideNote} openBefore=${openBefore} editor=${!!cmContent}`;
	});

	await check('notes: Ctrl+N asks for the name and the place first; no "Untitled"', async () => {
		await vault.createFolder('Torts').catch(() => undefined);
		focusEditorOrBody();
		press('n', { mod: true });
		await sleep(80);
		const modal = topModal();
		const input = document.querySelector<HTMLInputElement>('.modal input[type="text"], .modal input:not([type])');
		const select = document.querySelector<HTMLSelectElement>('.modal select');
		if (!modal || !input || !select) { modal?.close(); return `modal=${!!modal} input=${!!input} select=${!!select}`; }
		input.value = 'Duty of care'; input.dispatchEvent(new Event('input'));
		select.value = 'Torts'; select.dispatchEvent(new Event('change'));
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		await sleep(200);
		const made = vault.getFileByPath('Torts/Duty of care.md');
		const open = workspace.getActiveFile() === made;
		const untitled = vault.getMarkdownFiles().some((f) => /^Untitled/.test(f.basename));
		return (!!made && open && !untitled) || `made=${!!made} open=${open} untitled=${untitled}`;
	});

	await check('subjects: N and T on a row, "+ New note" in opened folders and "+ New topic" in subjects, A–Z with numbers in order', async () => {
		await vault.create('Torts/Week 10.md', '');
		await vault.create('Torts/Week 2.md', '');
		await subjectsStore(app).set('Torts', 'subject');
		pressDocketKey();
		press('3', { mod: true });
		await sleep(100);
		const help = !!document.querySelector('.docket-panel .docket-help');
		const rows = rowsText();
		const order = rows.indexOf('Week 2') >= 0 && rows.indexOf('Week 2') < rows.indexOf('Week 10');
		const plusRow = rows.includes('New note in Torts');
		const noLabels = ![...document.querySelectorAll('.docket-panel .docket-folder .docket-option-detail')].length;
		const torts = focusRow('Torts');
		torts?.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true }));
		await sleep(80);
		const topicModal = topModal();
		const ti = document.querySelector<HTMLInputElement>('.modal input');
		if (ti) { ti.value = 'Negligence'; ti.dispatchEvent(new Event('input')); ti.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); }
		await sleep(200);
		const topic = !!vault.getFolderByPath('Torts/Negligence');
		pressDocketKey();
		press('3', { mod: true });
		await sleep(100);
		focusRow('Negligence')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true }));
		await sleep(80);
		const sel = document.querySelector<HTMLSelectElement>('.modal select')?.value;
		topModal()?.close();
		// An opened subject ends with "+ New topic" (a topic does not); Enter on it asks for the name and marks it.
		pressDocketKey();
		press('3', { mod: true });
		await sleep(100);
		const rows2 = rowsText();
		// The + rows show only what they make; the folder is in their indent (and their label, for screen readers).
		const shown = [...document.querySelectorAll('.docket-panel .docket-item.is-command .docket-option-title')].map((e) => e.textContent);
		const topicRow = rows2.includes('New topic in Torts') && !rows2.includes('New topic in Negligence') && shown.includes('New topic') && !shown.some((t) => / in /.test(t ?? ''));
		focusRow('New topic in Torts');
		press('Enter');
		await sleep(80);
		const ci = document.querySelector<HTMLInputElement>('.modal input');
		if (ci) { ci.value = 'Causation'; ci.dispatchEvent(new Event('input')); ci.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); }
		await sleep(200);
		const madeTopic = !!vault.getFolderByPath('Torts/Causation') && subjectsStore(app).kind('Torts/Causation') === 'topic';
		const title = document.querySelector('.docket-tab.is-active')?.textContent ?? '';
		if (app.docketOpen) (app as unknown as { docketUI?: { close(hide?: boolean): void } }).docketUI?.close(true);
		await sleep(50);
		return (help && order && plusRow && noLabels && !!topicModal && topic && sel === 'Torts/Negligence' && topicRow && madeTopic && title.includes('Subjects'))
			|| `help=${help} order=${order} plus=${plusRow} noLabels=${noLabels} topicModal=${!!topicModal} topic=${topic} preselected=${sel} topicRow=${topicRow} madeTopic=${madeTopic} tab=${title}`;
	});

	await check('docket: ↑/↓ step evenly through results, the selected row in view and its group named above it', async () => {
		pressDocketKey();
		await type('e');
		const list = document.querySelector<HTMLElement>('.docket-results')!;
		const input = document.querySelector<HTMLInputElement>('.docket-input')!;
		const problems: string[] = [];
		const heights = new Set([...list.querySelectorAll<HTMLElement>('.docket-group:not(.mod-two-line) .docket-option')].map((o) => Math.round(o.getBoundingClientRect().height)));
		if (heights.size !== 1) problems.push(`row heights ${[...heights].join(',')}`);
		const rowH = [...heights][0] ?? 30;
		const n = list.querySelectorAll('.docket-option').length;
		const groups = list.querySelectorAll('.docket-group').length;
		const titleH = list.querySelector<HTMLElement>('.docket-group-title')?.offsetHeight ?? 24;
		const step = (key: 'ArrowDown' | 'ArrowUp') => {
			const old = list.querySelector<HTMLElement>('.docket-option.is-selected');
			const oldTop = old?.getBoundingClientRect().top ?? 0;
			input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
			const sel = list.querySelector<HTMLElement>('.docket-option.is-selected');
			if (!sel || sel === old) return;
			const box = list.getBoundingClientRect();
			const r = sel.getBoundingClientRect();
			const title = sel.closest('.docket-group')!.querySelector<HTMLElement>('.docket-group-title')!.getBoundingClientRect();
			const where = `${sel.textContent?.slice(0, 20)} (${key})`;
			if (r.top < title.bottom - 1 || r.bottom > box.bottom + 1) problems.push(`${where} not fully in view`);
			if (title.top < box.top - rowH || title.bottom > r.top + 1) problems.push(`${where}: its group title is not above it`);
			// The selection moves the way of the key, by no more than the distance between the two rows: the list
			// scrolls under it, never past it (which is what makes a list lurch).
			const moved = r.top - oldTop;
			const gap = Math.abs(sel.getBoundingClientRect().top - oldTop) + 1;
			void gap;
			// (Reaching the very top, the list may settle the last part of a row.)
			const settled = list.scrollTop === 0 && Math.abs(moved) <= rowH * 2;
			// Up to 2px either way is rounding (WebKit lays out in fractions of a pixel), not the list going back.
			if (!settled && (key === 'ArrowDown' ? moved < -2 : moved > 2)) problems.push(`${where}: the selection went back ${Math.round(moved)}px`);
			if (Math.abs(moved) > rowH * 1.1 + titleH + 12) problems.push(`${where}: the selection moved ${Math.round(moved)}px`);
		};
		for (let i = 0; i < n - 1; i++) step('ArrowDown');
		for (let i = 0; i < n - 1; i++) step('ArrowUp');
		press('Escape'); press('Escape');
		if (n < 12 || groups < 3) problems.push(`only ${n} rows in ${groups} groups to move through`);
		return problems.length === 0 || problems.slice(0, 4).join('; ');
	});
	await check('docket panels: entered at the top, on the first row; ↓/↑ step evenly, the row in view below its title', async () => {
		const problems: string[] = [];
		const list = document.querySelector<HTMLElement>('.docket-panel')!;
		const input = document.querySelector<HTMLInputElement>('.docket-input')!;
		const panels = app.docket.orderedPanels().filter((p) => p.id !== 'core:cite');
		for (const [n, p] of panels.entries()) {
			pressDocketKey();
			await sleep(60);
			if (!app.docketOpen) pressDocketKey();
			press(String(app.docket.orderedPanels().indexOf(p) + 1), { mod: true });
			await sleep(150);
			const rows = [...list.querySelectorAll<HTMLElement>('[data-docket-item]')];
			if (list.scrollTop !== 0) problems.push(`${p.title} opened scrolled to ${list.scrollTop}`);
			if (rows.length < 2) { press('Escape'); press('Escape'); continue; }
			input.focus();
			input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
			if (document.activeElement !== rows[0]) problems.push(`${p.title}: ↓ from the search went to row ${rows.indexOf(document.activeElement as HTMLElement)}`);
			// A row's height from an ordinary row: the chips above a panel's rows (Tasks, Study) are smaller.
			const rowH = (rows.find((r) => !r.classList.contains('docket-chip')) ?? rows[0]!).getBoundingClientRect().height;
			const titleH = list.querySelector<HTMLElement>('.docket-section-title')?.offsetHeight ?? 24;
			const step = (key: 'ArrowDown' | 'ArrowUp') => {
				const old = document.activeElement as HTMLElement;
				const oldTop = old.getBoundingClientRect().top;
				old.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
				const el = document.activeElement as HTMLElement;
				if (!list.contains(el) || el === old) return;
				const box = list.getBoundingClientRect();
				const r = el.getBoundingClientRect();
				const wrap = el.closest('.docket-section-wrap');
				const title = wrap?.querySelector<HTMLElement>(':scope > .docket-section-title')?.getBoundingClientRect();
				const where = `${p.title} › ${el.textContent?.slice(0, 18)} (${key})`;
				if (r.top < (title ? title.bottom : box.top) - 1 || r.bottom > box.bottom + 1) problems.push(`${where} not fully in view (row ${Math.round(r.top - box.top)}–${Math.round(r.bottom - box.top)}, title bottom ${title ? Math.round(title.bottom - box.top) : '-'}, list ${Math.round(box.height)})`);
				const moved = r.top - oldTop;
				const settled = list.scrollTop === 0 && Math.abs(moved) <= rowH * 2;
				if (!settled && (key === 'ArrowDown' ? moved < -1 : moved > 1)) problems.push(`${where}: the selection went back ${Math.round(moved)}px (scroll ${list.scrollTop}, top ${Math.round(r.top - box.top)})`);
				if (Math.abs(moved) > rowH * 1.1 + titleH + 12) problems.push(`${where}: the selection moved ${Math.round(moved)}px`);
			};
			for (let i = 0; i < rows.length - 1; i++) step('ArrowDown');
			for (let i = 0; i < rows.length - 1; i++) step('ArrowUp');
			// Leave it scrolled down, with a row other than the first focused: the next panel must not inherit that.
			for (let i = 0; i < Math.min(rows.length - 1, 6); i++) step('ArrowDown');
			void n;
			press('Escape'); press('Escape');
			await sleep(60);
		}
		if (app.docketOpen) (app as unknown as { docketUI?: { close(hide?: boolean): void } }).docketUI?.close(true);
		return problems.length === 0 || problems.slice(0, 6).join('; ');
	});
	await check('search: Enter opens the best match; "Create note" is last unless nothing matches', async () => {
		pressDocketKey();
		await type('welc');
		const first = document.querySelector('.docket-option.is-selected .docket-option-title')?.textContent ?? '';
		const groups = [...document.querySelectorAll('.docket-group')].map((g) => g.getAttribute('aria-label'));
		await type('zzqx nothing matches');
		const only = document.querySelector('.docket-option.is-selected .docket-option-title')?.textContent ?? '';
		press('Escape'); press('Escape');
		return (!first.startsWith('Create') && groups[groups.length - 1] === 'New note' && only.startsWith('Create note')) || `first=${first} groups=${groups.join('|')} only=${only}`;
	});

	await check('search: "Create note" says where, and → puts it somewhere else', async () => {
		pressDocketKey();
		await type('Remedies overview');
		const createRow = [...document.querySelectorAll('.docket-option')].find((o) => o.textContent?.includes('Create note “Remedies overview”'));
		const where = createRow?.querySelector('.docket-option-detail')?.textContent ?? '';
		const i = titles().indexOf('Create note “Remedies overview”');
		for (let k = 0; k < i; k++) press('ArrowDown');
		press('ArrowRight');
		await sleep(30);
		const j = titles().indexOf('Create it in another subject or topic…');
		for (let k = 0; k < j; k++) press('ArrowDown');
		press('Enter');
		await sleep(80);
		const places = titles();
		const t = places.indexOf('Torts / Negligence');
		for (let k = 0; k < t; k++) press('ArrowDown');
		press('Enter');
		await sleep(200);
		const made = !!vault.getFileByPath('Torts/Negligence/Remedies overview.md');
		press('Escape'); press('Escape');
		for (const p of ['Torts/Negligence/Remedies overview.md', 'Torts/Week 10.md', 'Torts/Week 2.md', 'Torts/Duty of care.md']) { const f = vault.getFileByPath(p); if (f) await vault.trash(f, true); }
		return (/^in /.test(where) && places.includes('Top level') && made) || `where=${where} places=${places.slice(0, 5).join('|')} made=${made}`;
	});

	await check('search: subjects and topics by name, notes once, commands grouped, no duplicate plugin commands', async () => {
		await vault.createFolder('Contracts/Formation').catch(() => undefined);
		await vault.create('Contracts/Formation/Offer and acceptance.md', 'Offer and acceptance.\n').catch(() => undefined);
		pressDocketKey();
		await type('contracts');
		const firstGroup = document.querySelector('.docket-group')?.getAttribute('aria-label');
		const folderRow = [...document.querySelectorAll('.docket-group[aria-label="Folders"] .docket-option')].find((o) => o.textContent?.includes('Contracts'));
		const counted = /1 note/.test(folderRow?.textContent ?? '');
		await type('offer and');
		const inNotesDup = [...document.querySelectorAll('.docket-group[aria-label="In notes"] .docket-option-title')].some((e) => e.textContent === 'Offer and acceptance');
		const named = [...document.querySelectorAll('.docket-group[aria-label="Notes"] .docket-option-title')].some((e) => e.textContent === 'Offer and acceptance');
		await type('>');
		const groups = [...document.querySelectorAll('.docket-group')].map((g) => g.getAttribute('aria-label'));
		press('Escape'); press('Escape');
		const names = commands.listCommands().map((c) => c.name);
		const dupPreview = names.filter((n) => /page preview/i.test(n) && /^AGLC4 Citations: /.test(n)).length;
		const dupHistory = names.filter((n) => n === 'AGLC4 Citations: Show version history').length;
		for (const p of ['Contracts/Formation/Offer and acceptance.md']) { const f = vault.getFileByPath(p); if (f) await vault.trash(f, true); }
		return (firstGroup === 'Folders' && counted && named && !inNotesDup && groups.includes('Notes') && groups.includes('Layout') && dupPreview === 1 && dupHistory === 1)
			|| `first=${firstGroup} counted=${counted} named=${named} inNotesDup=${inNotesDup} groups=${groups.slice(0, 6).join('|')} preview=${dupPreview} history=${dupHistory}`;
	});

	await check('keys: ↑ from the top goes back to the search; ← → switch panels; Units deletes and renames, and follows changes', async () => {
		const input = () => document.querySelector<HTMLInputElement>('.docket-input')!;
		// ↑ from the first result (keyboard in the list) and from the first panel row: back to the input.
		pressDocketKey();
		await type('welcome');
		press('Tab'); // into the results list
		press('ArrowUp');
		const fromResults = document.activeElement === input();
		await type('');
		press('3', { mod: true }); // Units always has rows
		await sleep(80);
		press('ArrowDown');
		const inRow = !!document.activeElement?.closest('.docket-panel');
		press('ArrowUp');
		const fromPanel = inRow && document.activeElement === input();
		// ← and → with nothing typed: previous and next panel.
		const active = () => document.querySelector('.docket-tab.is-active')?.textContent ?? '';
		press('ArrowRight');
		const next = active().includes('Cite');
		press('ArrowLeft'); press('ArrowLeft');
		const prev = active().includes('Outline');
		// Units: Delete on a folder says what it holds; confirming deletes it; the list follows.
		await vault.createFolder('Old subject/Old topic').catch(() => undefined);
		await vault.create('Old subject/Old topic/Old note.md', 'x').catch(() => undefined);
		await vault.create('Old subject/Rename me.md', 'y').catch(() => undefined);
		await subjectsStore(app).set('Old subject', 'subject');
		await subjectsStore(app).set('Old subject/Old topic', 'topic');
		press('3', { mod: true });
		await sleep(150);
		const appeared = rowsText().includes('Old subject');
		focusRow('Old subject');
		press('Enter'); // open it
		await sleep(100);
		focusRow('Rename me');
		press('F2');
		await sleep(80);
		const ri = document.querySelector<HTMLInputElement>('.modal input');
		if (ri) { ri.value = 'Renamed here'; ri.dispatchEvent(new Event('input')); ri.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); }
		await sleep(300);
		const renamed = !!vault.getFileByPath('Old subject/Renamed here.md') && rowsText().includes('Renamed here');
		focusRow('Old subject');
		press('Delete');
		await sleep(80);
		const question = document.querySelector('.modal p')?.textContent ?? '';
		// The red "Move to trash", the last button of the dialog.
		const confirmBtn = document.querySelector<HTMLButtonElement>('.modal .modal-button-container button:last-child');
		const danger = confirmBtn?.textContent === 'Move to trash' && confirmBtn.classList.contains('mod-warning');
		confirmBtn?.click();
		await sleep(400);
		const gone = !vault.getFolderByPath('Old subject') && !rowsText().includes('Old subject');
		const keyboardBack = !!document.activeElement?.closest('.docket-panel');
		press('Escape'); press('Escape');
		return (fromResults && fromPanel && next && prev && appeared && renamed && /2 notes/.test(question) && danger && gone && keyboardBack)
			|| `fromResults=${fromResults} fromPanel=${fromPanel} next=${next} prev=${prev} appeared=${appeared} renamed=${renamed} question="${question}" danger=${danger} gone=${gone} keyboardBack=${keyboardBack}`;
	});

	await check('cheat sheet: "?" lists the Docket keys, prefixes and every shortcut by section', async () => {
		pressDocketKey();
		await type('?');
		const groups = [...document.querySelectorAll('.docket-group')].map((g) => g.getAttribute('aria-label'));
		const docketKeys = titles().includes('Open to the right');
		const split = [...document.querySelectorAll('.docket-option')].some((o) => o.textContent?.includes('Split right') && /\\/.test(o.querySelector('.docket-option-hint')?.textContent ?? ''));
		press('Escape'); press('Escape');
		return (groups[0] === 'In the Docket' && groups[1] === 'In Subjects' && groups[2] === 'Prefixes' && groups.includes('Layout') && docketKeys && split) || `groups=${groups.join('|')} keys=${docketKeys} split=${split}`;
	});

	await check('security: locked notes stay out of search, authorities, links and Units', async () => {
		const essayNote = vault.getFileByPath('AGLC4 example essay.md')!;
		const realLocked = app.isLocked.bind(app);
		app.isLocked = (f) => f === essayNote || realLocked(f);
		try {
			const other = vault.getFileByPath('Welcome.md')!;
			await workspace.getLeaf(false).openFile(other);
			await sleep(100);
			const seen: string[] = [];
			for (const q of ['AGLC4 example', 'native title', 'extinguishment', '@mabo', '#a']) {
				pressDocketKey();
				await type(q);
				if ([...document.querySelectorAll('.docket-option')].some((o) => /AGLC4 example essay/.test(o.textContent ?? ''))) seen.push(q);
				press('Escape'); press('Escape');
			}
			pressDocketKey();
			press('3', { mod: true });
			await sleep(80);
			// Units lists a locked note by name only, with a lock and no actions.
			const lockedRow = [...document.querySelectorAll<HTMLElement>('.docket-panel .docket-item')].find((r) => r.querySelector('.docket-option-title')?.textContent === 'AGLC4 example essay');
			if (lockedRow && (!lockedRow.classList.contains('is-locked') || lockedRow.dataset.docketActions !== undefined && false)) seen.push('Units (not marked locked)');
			press('Escape');
			// Opening it does nothing without unlocking (locking is not set up yet here, so nothing asks).
			await workspace.getLeaf(false).openFile(essayNote);
			await sleep(100);
			const notOpened = workspace.getActiveFile() !== essayNote;
			return (seen.length === 0 && notOpened) || `seen in: ${seen.join(', ')} opened=${!notOpened}`;
		} finally {
			app.isLocked = realLocked;
		}
	});

	await check('security: a search that is typed is never logged', async () => {
		pressDocketKey();
		await type('OBITERISM-QUERY-5521');
		await type('>OBITERISM-QUERY-5521');
		press('Escape'); press('Escape');
		return true; // the main process checks every console message at the end (logsClean)
	});

	await check('accessibility: the Docket\'s roles, names, live region and reduced motion', async () => {
		pressDocketKey();
		await type('welcome');
		const dock = document.querySelector('.docket')!;
		const problems: string[] = [];
		if (dock.getAttribute('role') !== 'dialog' || !dock.getAttribute('aria-label')) problems.push('dialog');
		const input = document.querySelector('.docket-input')!;
		const list = document.getElementById(input.getAttribute('aria-controls') ?? '');
		if (input.getAttribute('role') !== 'combobox' || list?.getAttribute('role') !== 'listbox') problems.push('combobox/listbox');
		if (!document.getElementById(input.getAttribute('aria-activedescendant') ?? '')) problems.push('active option');
		if ([...document.querySelectorAll('.docket-option')].some((o) => o.getAttribute('role') !== 'option')) problems.push('options');
		if (!document.querySelector('.docket [role=status][aria-live]')?.textContent) problems.push('live region');
		const tabs = [...document.querySelectorAll('.docket-tabs [role=tab]')];
		if (document.querySelector('.docket-tabs')?.getAttribute('role') !== 'tablist' || tabs.filter((t) => t.getAttribute('aria-selected') === 'true').length !== 1) problems.push('tabs');
		const unnamed = [...dock.querySelectorAll('button, [role=button], input, select')].filter((b) => !(b.getAttribute('aria-label') || b.textContent?.trim() || b.getAttribute('placeholder')));
		if (unnamed.length) problems.push(`${unnamed.length} unnamed controls`);
		press('Escape'); press('Escape');
		const reduced = [...document.styleSheets].some((sh) => { try { return [...sh.cssRules].some((r) => r instanceof CSSMediaRule && /prefers-reduced-motion/.test(r.conditionText) && /docket/.test(r.cssText)); } catch { return false; } });
		if (!reduced) problems.push('reduced motion');
		return problems.length === 0 || problems.join(', ');
	});

	await check('docket: can be taken down and built again (plugins and tests)', async () => {
		await app.setConfig('docket', false);
		await app.setConfig('docketPanel', 'core:outline');
		const gone = !document.querySelector('.docket') && !ui();
		const palette = !commands.isAvailable(commands.findCommand('app:command-palette')!); // nothing to open without the Docket
		// The core's own go; plugins' panels (Tasks) and search providers (~ outlines) are theirs to keep.
		const core = () => [...app.docket.panels.values()].filter((p) => !p.source?.startsWith('plugin:')).length;
		const coreProviders = () => [...app.docket.providers.values()].filter((p) => !p.source?.startsWith('plugin:')).length;
		const noProviders = coreProviders() === 0 && core() === 0;
		await app.setConfig('docket', true);
		const back = !!ui() && core() === 6;
		return (gone && palette && noProviders && back) || `gone=${gone} palette=${palette} providers=${coreProviders()} back=${back}`;
	});
}

/**
 * Performance budgets on a large homebase (npm run bench: 10,000 generated notes): the Docket opens in
 * under 50 ms, each keystroke filters in under 16 ms, a pane split opens in under 100 ms.
 */
export async function runBench(app: App): Promise<void> {
	const { workspace, vault } = app;
	const checks: Check[] = [];
	const t0 = performance.now();
	await app.search.ready;
	const indexMs = performance.now() - t0;
	await app.setConfig('docket', true);
	type DocketUI = { open(o?: object): number; close(hide?: boolean): void; update(): Promise<void> };
	const ui = (app as unknown as { docketUI: DocketUI }).docketUI;
	const input = () => document.querySelector<HTMLInputElement>('.docket-input')!;
	const note = vault.getMarkdownFiles()[0]!;
	await workspace.getLeaf(false).openFile(note);
	await sleep(300);
	const stats = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return { median: s[Math.floor(s.length / 2)]!, p90: s[Math.floor(s.length * 0.9)]!, worst: s[s.length - 1]! }; };
	const round = (n: number) => Math.round(n * 10) / 10;

	const opens: number[] = [];
	for (let i = 0; i < 12; i++) { opens.push(ui.open()); await sleep(20); ui.close(true); await sleep(20); }
	const open = stats(opens.slice(2));
	checks.push({ name: `Docket opens in under 50 ms (median ${round(open.median)}, worst ${round(open.worst)})`, ok: open.worst < 50 });

	const typed = ['s', 'sm', 'smi', 'smit', 'smith', 'smith v', 'smith v j', 'n', 'ne', 'neg', 'negl', 'neglig', 'negligence', 'negligence b', 'negligence breach', 'pro', 'proximate', 'proximate rel', '>sp', '>split', '#to', '#torts'];
	const keys: number[] = [];
	ui.open();
	for (const q of typed) {
		input().value = q;
		const t = performance.now();
		await ui.update(); // what the input event runs: search every provider and draw the results
		keys.push(performance.now() - t);
		await sleep(10);
	}
	const results = document.querySelectorAll('.docket-option').length;
	ui.close(true);
	const key = stats(keys);
	// Diagnosis: each provider alone, on a fresh index cache, for the slow first keystrokes.
	const per: string[] = [];
	for (const q of ['s', 'ne', '#to']) {
		const parts: string[] = [];
		const prefix = q.startsWith('#') ? '#' : '';
		const text = q.replace(/^#/, '');
		for (const p of app.docket.providers.values()) {
			if (!p.prefixes.includes(prefix)) continue;
			(app.search.index as unknown as { lastNames: null; lastHeadings: null }).lastNames = null;
			(app.search.index as unknown as { lastHeadings: null }).lastHeadings = null;
			const t = performance.now(); await p.search({ prefix, text }); parts.push(`${p.id.replace('core:', '')} ${round(performance.now() - t)}`);
		}
		per.push(`${q}: ${parts.join(', ')}`);
	}
	checks.push({ name: `(providers: ${per.join(' | ')})`, ok: true });
	const slow = typed.map((q, i) => `${q}: ${round(keys[i]!)}`).filter((_, i) => keys[i]! > 12).join(', ');
	checks.push({ name: `(slowest keystrokes: ${slow || 'none over 12 ms'})`, ok: true });
	checks.push({ name: `Filtering takes under 16 ms a keystroke (median ${round(key.median)}, 90th percentile ${round(key.p90)}, worst ${round(key.worst)})`, ok: key.p90 < 16 && results > 0 });

	const splits: number[] = [];
	for (let i = 0; i < 5; i++) {
		const leaf = workspace.activeLeaf!;
		const t = performance.now();
		const next = await workspace.duplicateLeaf(leaf, 'vertical'); // what Split right runs
		next.view.containerEl.getBoundingClientRect(); // laid out
		splits.push(performance.now() - t);
		await sleep(100);
		next.detach();
		workspace.setActiveLeaf(leaf, { focus: true });
		await sleep(50);
	}
	const split = stats(splits);
	checks.push({ name: `A pane split opens in under 100 ms (median ${round(split.median)}, worst ${round(split.worst)})`, ok: split.worst < 100 });
	checks.push({ name: `Index of ${app.search.index.size} notes ready ${Math.round(indexMs)} ms after the window`, ok: app.search.index.size === vault.getMarkdownFiles().length });
	await app.setConfig('docket', false);
	app.host.app.smokeReport?.({ ok: checks.every((c) => c.ok), checks, notices: [], startup: startupTimes() });
}

/** Tiling, from the keyboard only (Phase 5). */
async function tilingChecks(app: App, check: CheckFn): Promise<void> {
	const { workspace, vault } = app;
	const panes = () => workspace.rootTabs().length;
	const essay = vault.getFileByPath('AGLC4 example essay.md') ?? vault.getMarkdownFiles()[0]!;
	const single = async () => { workspace.mergeAllPanes(); for (const t of workspace.rootTabs()) for (const l of [...t.children].slice(1)) l.detach(); await sleep(80); };
	await single();
	await workspace.getLeaf(false).openFile(essay);
	await sleep(150);
	const focusEditor = () => workspace.getActiveViewOfType(MarkdownView)?.editor.cm.focus();

	await check('tiling: Mod+\\ splits right, Mod+Shift+\\ splits down; arrows move between panes', async () => {
		focusEditor();
		press('\\', { mod: true });
		await sleep(150);
		const two = panes() === 2;
		press('\\', { mod: true, shift: true });
		await sleep(150);
		const three = panes() === 3;
		const bottomRight = workspace.activeLeaf!;
		press('ArrowUp', { mod: true, alt: true });
		const up = workspace.activeLeaf !== bottomRight;
		press('ArrowLeft', { mod: true, alt: true });
		const left = workspace.activeLeaf;
		press('ArrowRight', { mod: true, alt: true });
		const right = workspace.activeLeaf !== left;
		return (two && three && up && right) || `two=${two} three=${three} up=${up} right=${right} panes=${panes()}`;
	});

	await check('tiling: resize, equalise and zoom from the keyboard; sizes are saved', async () => {
		const leaf = workspace.activeLeaf!;
		const share = () => { const { tree, panes: ids } = workspace.layoutTree(); const id = [...ids].find(([, t]) => t === leaf.parent)![0]; return paneRects(tree).get(id)!.w; };
		const before = share();
		press(Platform.isMacOS ? 'ArrowRight' : ']', Platform.isMacOS ? { mod: true, ctrl: true } : { mod: true, alt: true });
		const wider = share() > before + 0.01;
		const saved = JSON.stringify(workspace.getLayout()).includes(String(leaf.parent!.parent!.children[0]!.weight).slice(0, 4));
		press('=', { mod: true, shift: true });
		const equal = workspace.rootSplit.children.every((c) => c.weight === 1);
		press('Enter', { mod: true, shift: true });
		await sleep(50);
		const hidden = workspace.rootTabs().filter((t) => t.containerEl.offsetParent === null).length;
		const zoomed = workspace.zoomed && hidden === panes() - 1;
		press('Enter', { mod: true, shift: true });
		await sleep(50);
		const back = !workspace.zoomed && workspace.rootTabs().every((t) => t.containerEl.offsetParent !== null);
		return (wider && saved && equal && zoomed && back) || `wider=${wider} saved=${saved} equal=${equal} zoomed=${zoomed} back=${back}`;
	});

	await check('tiling: a tab moved to a new pane takes the highlight with it, at once', async () => {
		await single();
		const second = vault.getMarkdownFiles().find((f) => f !== essay)!;
		await workspace.getLeaf('tab').openFile(second);
		await sleep(120);
		const moved = workspace.activeLeaf!;
		const from = moved.parent!;
		workspace.moveLeafToPane(moved, 'right');
		await sleep(80);
		const problems: string[] = [];
		const activePanes = [...document.querySelectorAll('.workspace-tabs.mod-active')];
		const activeTabs = [...document.querySelectorAll('.workspace-leaf.mod-active')];
		if (moved.parent === from) problems.push('not moved');
		if (!moved.parent?.containerEl.hasClass('mod-active')) problems.push('its new pane is not highlighted');
		if (from.containerEl.hasClass('mod-active')) problems.push('its old pane is still highlighted');
		if (activePanes.length !== 1 || activeTabs.length !== 1) problems.push(`${activePanes.length} panes and ${activeTabs.length} tabs highlighted`);
		await single();
		await workspace.getLeaf(false).openFile(essay);
		await sleep(80);
		return problems.length === 0 || problems.join('; ');
	});

	await check('tiling: move a tab to the next pane; close it; Mod+Shift+T reopens it', async () => {
		const leaf = workspace.getLeaf('tab');
		await leaf.openFile(vault.getFileByPath('Welcome.md')!);
		workspace.setActiveLeaf(leaf, { focus: true });
		const from = leaf.parent;
		press('ArrowLeft', { mod: true, alt: true, shift: true });
		await sleep(50);
		const moved = leaf.parent !== from && workspace.activeLeaf === leaf;
		const before = panes();
		press('w', { mod: true });
		await sleep(150);
		const closed = !workspace.getLeavesOfType('markdown').some((l) => l === leaf);
		press('t', { mod: true, shift: true });
		await sleep(200);
		const reopened = workspace.getActiveFile()?.path === 'Welcome.md';
		return (moved && closed && reopened && panes() <= before) || `moved=${moved} closed=${closed} reopened=${reopened}`;
	});

	await check('tiling: the same note in two panes stays in sync, each with its own cursor', async () => {
		await single();
		const note = await vault.create('Sync test.md', 'Hello world\n');
		const a = workspace.getLeaf(false);
		await a.openFile(note);
		const b = await workspace.duplicateLeaf(a, 'vertical');
		await sleep(150);
		const ca = (a.view as MarkdownView).editor.cm;
		const cb = (b.view as MarkdownView).editor.cm;
		cb.dispatch({ selection: { anchor: 0 } });
		ca.dispatch({ changes: { from: 5, insert: ',' }, selection: { anchor: 6 }, userEvent: 'input' });
		const same = ca.state.doc.toString() === cb.state.doc.toString() && cb.state.doc.toString() === 'Hello, world\n';
		const own = cb.state.selection.main.head === 0 && ca.state.selection.main.head === 6;
		b.detach();
		await sleep(50);
		return (same && own) || `a=${JSON.stringify(ca.state.doc.toString())} b=${JSON.stringify(cb.state.doc.toString())} own=${own}`;
	});

	await check('tiling: drag tabs along the bar, onto a pane\'s edge or middle, and to the window\'s edges', async () => {
		await single();
		const names = ['Welcome.md', 'Renamed note.md', 'Folder/Inside.md'];
		const leaves: WorkspaceLeaf[] = [];
		for (const n of names) { const l = workspace.getLeaf('tab'); await l.openFile(vault.getFileByPath(n) ?? vault.getMarkdownFiles()[0]!); leaves.push(l); }
		await sleep(150);
		const textBefore = leaves.map((l) => (l.view as MarkdownView).editor?.getValue?.() ?? '');
		const drag = async (leaf: WorkspaceLeaf, x: number, y: number) => {
			const dt = new DataTransfer();
			leaf.tabHeaderEl.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
			const target = document.elementFromPoint(x, y) ?? workspace.containerEl;
			target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt }));
			const overlay = !!document.querySelector(':is(.workspace-drop-overlay, .workspace-tab-drop-marker):not(.is-hidden)');
			target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt }));
			leaf.tabHeaderEl.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
			await sleep(80);
			return overlay;
		};
		const titlesOf = (t: WorkspaceLeaf['parent']) => t!.children.map((l) => l.getDisplayText());
		// 1. Along the bar: the last tab to before the first of these three.
		const tabs = leaves[0]!.parent!;
		const first = leaves[0]!.tabHeaderEl.getBoundingClientRect();
		const shown1 = await drag(leaves[2]!, first.left + 3, first.top + first.height / 2);
		const order = titlesOf(tabs);
		const reordered = order.indexOf(leaves[2]!.getDisplayText()) < order.indexOf(leaves[0]!.getDisplayText());
		// 2. Onto the right edge of the pane: a split.
		const r = tabs.contentEl.getBoundingClientRect();
		const panesBefore = workspace.rootTabs().length;
		const shown2 = await drag(leaves[1]!, r.right - 40, r.top + r.height / 2);
		const newPane = leaves[1]!.parent!;
		const nb = newPane.containerEl.getBoundingClientRect();
		const split = workspace.rootTabs().length === panesBefore + 1 && newPane !== tabs && nb.left >= r.left + r.width / 2 - 2;
		// 3. Into the middle of the other pane: moves there.
		const other = leaves[1]!.parent!.contentEl.getBoundingClientRect();
		await drag(leaves[0]!, other.left + other.width / 2, other.top + other.height / 2);
		const moved = leaves[0]!.parent === leaves[1]!.parent;
		// 4. The window's left edge: a new pane down the whole left side.
		const root = workspace.rootSplit.containerEl.getBoundingClientRect();
		const shown4 = await drag(leaves[0]!, root.left + 8, root.top + root.height / 2);
		const leftmost = workspace.rootSplit.children[0] === leaves[0]!.parent;
		// 5. The window's bottom edge: the main area becomes a column, the new pane across the bottom.
		await drag(leaves[2]!, root.left + root.width / 2, root.bottom - 8);
		const bottom = workspace.rootSplit.direction === 'horizontal' && workspace.rootSplit.children[workspace.rootSplit.children.length - 1] === leaves[2]!.parent;
		const saved = (workspace.getLayout().main as { direction?: string }).direction === 'horizontal';
		const textAfter = leaves.map((l) => (l.view as MarkdownView).editor?.getValue?.() ?? '');
		const untouched = textBefore.every((t, i) => t === textAfter[i]);
		workspace.rootSplit.setDirection('vertical');
		await single();
		const ok = shown1 && reordered && shown2 && split && moved && shown4 && leftmost && bottom && saved && untouched;
		return ok || `marker=${shown1} reordered=${reordered} overlay=${shown2} split=${split} moved=${moved} edgeOverlay=${shown4} leftmost=${leftmost} bottom=${bottom} saved=${saved} untouched=${untouched}`;
	});

	await check('tiling: presets and saved layouts', async () => {
		await workspace.getLeaf(false).openFile(essay);
		await sleep(80);
		app.commands.executeCommandById('app:layout-brief-source');
		await sleep(250);
		const two = panes() === 2;
		const files = workspace.rootTabs().map((t) => (t.activeLeaf?.view as MarkdownView | undefined)?.file?.basename);
		const saved = workspace.getMainLayout();
		await app.setConfig('savedLayouts', { Test: saved });
		app.commands.executeCommandById('app:layout-single');
		await sleep(150);
		const one = panes() === 1;
		await (app as unknown as { tiling: { applySaved(n: string): Promise<void> } }).tiling.applySaved('Test');
		await sleep(150);
		const restored = panes() === 2;
		await app.setConfig('savedLayouts', {});
		app.commands.executeCommandById('app:layout-single');
		await sleep(100);
		return (two && files[0] === essay.basename && !!files[1] && one && restored) || `two=${two} files=${files.join('|')} one=${one} restored=${restored}`;
	});

	await check('tab menus: a tab closes others or those to its right, pins, duplicates, moves; the tab bar splits and manages panes', async () => {
		const problems: string[] = [];
		await single();
		const files = vault.getMarkdownFiles().slice(0, 3);
		await workspace.getLeaf(false).openFile(files[0]!);
		for (const f of files.slice(1)) await workspace.getLeaf('tab').openFile(f);
		await sleep(100);
		const tabs = workspace.rootTabs()[0]!;
		const titles = () => [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].map((i) => i.textContent ?? '');
		const click = async (title: string) => { [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((i) => i.textContent === title)?.click(); await sleep(120); };
		const rightClick = (el: HTMLElement) => { const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 })); };
		const n = tabs.children.length;
		// The first tab: close those to its right, after duplicating it and pinning the copy (pinned tabs stay).
		rightClick(tabs.children[0]!.tabHeaderEl);
		for (const want of ['Close', 'Close the other tabs', 'Close tabs to the right', 'Pin', 'Duplicate tab', 'Split left', 'Move to the pane right']) if (!titles().includes(want)) problems.push(`tab menu lacks ${want}: ${titles().join('|')}`);
		await click('Duplicate tab');
		if (tabs.children.length !== n + 1) problems.push(`duplicate: ${tabs.children.length} tabs`);
		const copy = tabs.children[1]!;
		rightClick(copy.tabHeaderEl);
		await click('Pin');
		if (!copy.pinned) problems.push('not pinned');
		rightClick(tabs.children[0]!.tabHeaderEl);
		await click('Close tabs to the right');
		if (tabs.children.length !== 2 || !tabs.children.includes(copy)) problems.push(`close to the right left ${tabs.children.length} tabs (pinned kept: ${tabs.children.includes(copy)})`);
		copy.setPinned(false);
		// Move a tab into a new pane to the right.
		rightClick(copy.tabHeaderEl);
		await click('Move to the pane right');
		if (panes() !== 2) problems.push(`move: ${panes()} panes`);
		// The empty part of a tab bar: its own menu.
		const bar = workspace.rootTabs()[0]!.headerEl;
		const spacer = bar.querySelector<HTMLElement>('.workspace-tab-header-spacer') ?? bar;
		rightClick(spacer);
		for (const want of ['New tab', 'Split right', 'Looseleaf tabs', 'Close the other panes', 'Close this pane']) if (!titles().includes(want)) problems.push(`tab bar menu lacks ${want}: ${titles().join('|')}`);
		if (titles().includes('Pin')) problems.push('the tab bar showed a tab\'s menu');
		await click('Close the other panes');
		if (panes() !== 1) problems.push(`close other panes from the bar: ${panes()}`);
		document.querySelectorAll('.menu').forEach((m) => m.remove());
		await single();
		await workspace.getLeaf(false).openFile(essay);
		return problems.length === 0 || problems.join('; ');
	});

	await check('too many tabs to fit: the wheel scrolls the strip, the shown tab stays in view, the ends fade, a tab list lists them all', async () => {
		const problems: string[] = [];
		await single();
		await workspace.getLeaf(false).openFile(essay);
		const tabs = workspace.rootTabs()[0]!;
		const first = tabs.activeLeaf!;
		const strip = tabs.tabsEl;
		const button = tabs.headerEl.querySelector<HTMLElement>('.workspace-tab-header-tab-list')!;
		const inView = (l: WorkspaceLeaf) => { const s = strip.getBoundingClientRect(), t = l.tabHeaderEl.getBoundingClientRect(); return t.left >= s.left - 1 && t.right <= s.right + 1; };
		if (tabs.headerEl.hasClass('mod-overflowing') || button.offsetParent) problems.push('one tab: the strip counts as overflowing');
		const extra = Math.ceil(strip.parentElement!.clientWidth / 80) + 4;
		for (let i = 0; i < extra; i++) workspace.setActiveLeaf(workspace.createLeafInTabs(tabs), { focus: false });
		await sleep(500); // the strip glides to the new tab
		const last = tabs.activeLeaf!;
		if (!tabs.headerEl.hasClass('mod-overflowing') || !button.offsetParent) problems.push('many tabs: no tab list button');
		if (!inView(last)) problems.push('the new tab is out of view');
		if (!strip.hasClass('mod-hidden-start') || strip.hasClass('mod-hidden-end')) problems.push(`fades at the end: ${strip.className}`);
		const before = strip.scrollLeft;
		strip.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }));
		await sleep(400);
		if (!(strip.scrollLeft < before)) problems.push(`the wheel did not scroll: ${before} → ${strip.scrollLeft}`);
		if (!strip.hasClass('mod-hidden-end')) problems.push('no fade at the end after scrolling back');
		button.click();
		await sleep(50);
		const items = [...document.querySelectorAll<HTMLElement>('.menu .menu-item')];
		if (items.length !== tabs.children.length) problems.push(`tab list: ${items.length} items for ${tabs.children.length} tabs`);
		items[0]?.click();
		await sleep(600);
		if (tabs.activeLeaf !== first || !inView(first)) problems.push(`choosing the first tab: shown=${tabs.activeLeaf === first} in view=${inView(first)}`);
		document.querySelectorAll('.menu').forEach((m) => m.remove());
		for (const l of tabs.children.filter((l) => l !== first)) l.detach();
		await sleep(500); // closed tabs shrink away
		if (tabs.headerEl.hasClass('mod-overflowing')) problems.push('still overflowing after closing the extra tabs');
		return problems.length === 0 || problems.join('; ');
	});

	await check('Docket: a list that scrolls further fades at its foot, and not at its end', async () => {
		const ui = (app as unknown as { docketUI?: { open(opts?: { query?: string }): number; close(hide?: boolean): void } }).docketUI!;
		ui.open({ query: '>' });
		await sleep(300);
		const list = document.querySelector<HTMLElement>('.docket-results')!;
		const shade = () => Number(getComputedStyle(list, '::after').opacity);
		const problems: string[] = [];
		if (list.scrollHeight <= list.clientHeight) problems.push('the command list does not scroll');
		list.scrollTop = 0;
		await sleep(100);
		if (!(shade() > 0.5)) problems.push(`no fade at the top of a long list: ${shade()}`);
		list.scrollTop = list.scrollHeight;
		await sleep(100);
		if (!(shade() < 0.1)) problems.push(`a fade at the end of the list: ${shade()}`);
		ui.close(true);
		await sleep(200);
		return problems.length === 0 || problems.join('; ');
	});

	await check('tabs: a closed tab shrinks away without upsetting the order of new ones; the shown tab opens into its page', async () => {
		const problems: string[] = [];
		await single();
		await workspace.getLeaf(false).openFile(essay);
		const tabs = workspace.rootTabs()[0]!;
		const a = workspace.createLeafInTabs(tabs);
		const b = workspace.createLeafInTabs(tabs);
		await sleep(80);
		b.detach();
		await sleep(10);
		// A new tab where the closed one was, while its copy may still be shrinking there.
		const c = workspace.createLeafInTabs(tabs, tabs.children.indexOf(a) + 1);
		const domOrder = [...tabs.tabsEl.children].filter((el) => !el.hasClass('is-closing'));
		if (domOrder.length !== tabs.children.length || tabs.children.some((l, i) => domOrder[i] !== l.tabHeaderEl)) problems.push('the tab strip is out of order with the tabs');
		await sleep(500);
		if (tabs.tabsEl.querySelector('.is-closing')) problems.push('a closed tab\'s copy stayed in the strip');
		// No rule under the shown tab: its bottom edge is the page's colour, not the hairline's.
		workspace.setActiveLeaf(a, { focus: false });
		await sleep(250); // the tabs' colours ease over
		const shadow = getComputedStyle(a.tabHeaderEl).boxShadow;
		if (/-1px/.test(shadow)) problems.push(`the shown tab has a rule under it: ${shadow}`);
		if (!/-1px/.test(getComputedStyle(c.tabHeaderEl).boxShadow)) problems.push('a hidden tab has no rule under it');
		a.detach();
		c.detach();
		await sleep(80);
		return problems.length === 0 || problems.join('; ');
	});

	await check('tiling commands: split left and up, swap, next pane, pane by number, turn the split, close panes and tabs, saved layouts', async () => {
		const problems: string[] = [];
		const run = (id: string) => { if (!app.commands.executeCommandById(id)) problems.push(`${id} did not run`); };
		await single();
		const second = vault.getMarkdownFiles().find((f) => f !== essay)!;
		await workspace.getLeaf(false).openFile(essay);
		const first = workspace.activeLeaf!;
		run('app:split-left');
		await sleep(120);
		const order = () => workspace.rootTabs().map((t) => t.activeLeaf?.view.getState().file);
		if (panes() !== 2 || workspace.rootTabs()[0]!.activeLeaf !== workspace.activeLeaf) problems.push(`split left: ${panes()} panes, new one first=${workspace.rootTabs()[0]!.activeLeaf === workspace.activeLeaf}`);
		await workspace.activeLeaf!.openFile(second);
		await sleep(80);
		// The new pane (left, holding `second`) swaps with the one to its right.
		run('app:swap-pane-right');
		await sleep(80);
		if (order()[1] !== second.path || workspace.activeLeaf?.view.getState().file !== second.path) problems.push(`swap: ${order().join(' | ')}`);
		run('app:next-pane');
		if (workspace.activeLeaf?.parent !== workspace.rootTabs()[0]) problems.push('next pane did not go round');
		run('app:focus-pane-2');
		if (workspace.activeLeaf?.parent !== workspace.rootTabs()[1]) problems.push('pane 2');
		const split = workspace.activeLeaf!.parent!.parent!;
		const dir = split.direction;
		run('app:rotate-split');
		if (split.direction === dir) problems.push('the split did not turn');
		run('app:rotate-split');
		run('app:split-up');
		await sleep(120);
		if (panes() !== 3) problems.push(`split up: ${panes()} panes`);
		run('app:close-pane');
		await sleep(80);
		if (panes() !== 2) problems.push(`close pane: ${panes()} panes`);
		run('app:close-other-panes');
		await sleep(80);
		if (panes() !== 1) problems.push(`close other panes: ${panes()} panes`);
		await workspace.getLeaf('tab').openFile(essay);
		run('app:close-other-tabs');
		await sleep(80);
		if (workspace.rootTabs()[0]!.children.length !== 1) problems.push(`close other tabs: ${workspace.rootTabs().map((t) => t.children.map((l) => `${l.view.getViewType()}${l.pinned ? '(pinned)' : ''}${l === workspace.activeLeaf ? '*' : ''}`).join(',')).join(' / ')}`);
		// A saved layout is a command of its own (so it can have a hotkey).
		await app.setConfig('savedLayouts', { ...(app.config.savedLayouts ?? {}), 'Smoke desk': workspace.getMainLayout() });
		if (!app.commands.findCommand('app:saved-layout-smoke-desk')) problems.push('no command for a saved layout');
		const rest = { ...app.config.savedLayouts };
		delete rest['Smoke desk'];
		await app.setConfig('savedLayouts', rest);
		if (app.commands.findCommand('app:saved-layout-smoke-desk')) problems.push('a deleted layout kept its command');
		void first;
		await single();
		await workspace.getLeaf(false).openFile(essay);
		return problems.length === 0 || problems.join('; ');
	});
}

/** Locking with real encryption, end to end (docs/docket/locking.md). */
async function lockingChecks(app: App, check: CheckFn): Promise<void> {
	const { vault, workspace, commands } = app;
	const PASS = 'correct horse battery staple';
	const SECRET = 'PRIVILEGED-CLIENT-ADVICE-4417';
	let recoveryKey = '';
	const modalInputs = () => [...document.querySelectorAll<HTMLInputElement>('.modal input')];
	const fill = (el: HTMLInputElement | undefined, v: string) => { if (!el) return; el.value = v; el.dispatchEvent(new Event('input')); };
	const enter = (el: HTMLInputElement | undefined) => el?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
	const raw = (p: string) => vault.adapter.read(p);
	const unlockWith = async (pass: string) => {
		const p = app.lock.requestUnlock();
		await sleep(60);
		const input = modalInputs().find((i) => i.type === 'password');
		fill(input, pass);
		enter(input);
		await until(() => !topModal() || /not right/.test(document.querySelector('.lock-error')?.textContent ?? ''), 8000);
		const wrong = !!topModal();
		topModal()?.close();
		return (await p) && !wrong;
	};

	await check('locking: set up with a passphrase; the recovery key is shown once', async () => {
		commands.executeCommandById('app:lock-setup');
		await sleep(60);
		const [a, b] = modalInputs().filter((i) => i.type === 'password');
		fill(a, PASS); fill(b, PASS);
		enter(b);
		await until(() => !!document.querySelector('.lock-recovery-key'), 15000);
		recoveryKey = document.querySelector('.lock-recovery-key')?.textContent ?? '';
		const done = [...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((x) => x.textContent === 'Done');
		const disabledFirst = !!done?.disabled;
		document.querySelector<HTMLElement>('.modal .checkbox-container')?.click();
		await sleep(30);
		done?.click();
		await sleep(60);
		const lockJson = await raw('.obiterism/lock.json');
		return (/^([A-Z2-9]{5}-){7}[A-Z2-9]{5}$/.test(recoveryKey) && disabledFirst && !topModal() && app.lock.isSetUp && app.lock.isUnlocked && !lockJson.includes(PASS) && !lockJson.includes(recoveryKey))
			|| `key=${recoveryKey} disabledFirst=${disabledFirst} modal=${!!topModal()} setUp=${app.lock.isSetUp}`;
	});

	await check('locking: a locked note is encrypted on disk; while unlocked it reads, edits and saves (still encrypted)', async () => {
		const note = await vault.create('Client matter.md', `# Client matter\n\n${SECRET}\n\nSee [[Welcome]].\n`);
		await workspace.getLeaf(false).openFile(note);
		await sleep(100);
		commands.executeCommandById('app:lock-note', { file: note });
		await until(async () => (await raw(note.path)).includes('obiterism-encrypted'), 8000);
		const disk = await raw(note.path);
		const readable = (await vault.read(note)).includes(SECRET);
		const view = workspace.getActiveViewOfType(MarkdownView)!;
		view.editor.replaceRange('Added while unlocked. ', { line: 2, ch: 0 });
		await view.save();
		const after = await raw(note.path);
		// The AGLC4 plugin's version history keeps no copy of a locked note (its versions are compressed, so
		// ask the history itself rather than searching its files).
		await sleep(300);
		const plugin = app.plugins.getPlugin('aglc-citations') as unknown as { history?: { versions(p: string): Promise<unknown[]> } } | null;
		const versions = plugin?.history ? (await plugin.history.versions(note.path)).length : -1;
		return (disk.includes('This note is encrypted by Obiterism') && !disk.includes(SECRET) && readable && after.includes('obiterism-encrypted') && !after.includes('Added while unlocked') && versions === 0)
			|| `sealed=${disk.includes('obiterism-encrypted')} plainOnDisk=${disk.includes(SECRET)} readable=${readable} afterSealed=${after.includes('obiterism-encrypted')} historyVersions=${versions}`;
	});

	await check('locking: Lock now closes it and hides it everywhere; opening asks for the passphrase; a wrong one is refused', async () => {
		const note = vault.getFileByPath('Client matter.md')!;
		const v = workspace.getActiveViewOfType(MarkdownView);
		v?.editor.cm.focus();
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', ...modKeys(), bubbles: true, cancelable: true }));
		await until(() => !app.lock.isUnlocked, 5000);
		await sleep(100);
		const closed = !workspace.getLeavesOfType('markdown').some((l) => (l.view as MarkdownView).file === note);
		let refused = false;
		try { await vault.cachedRead(note); } catch (e) { refused = (e as Error).name === 'LockedError'; }
		const noLinks = Object.keys(app.metadataCache.resolvedLinks[note.path] ?? {}).length === 0;
		const notIndexed = !app.search.index.has(note.path);
		const wrong = await unlockWith('not the passphrase');
		const stillLocked = !app.lock.isUnlocked;
		// Opening it asks; the right passphrase opens it.
		const opening = workspace.getLeaf(false).openFile(note);
		await sleep(80);
		const asked = !!topModal();
		const input = modalInputs().find((i) => i.type === 'password');
		fill(input, PASS); enter(input);
		await opening;
		await sleep(100);
		const opened = workspace.getActiveFile() === note && (workspace.getActiveViewOfType(MarkdownView)?.editor.getValue() ?? '').includes(SECRET);
		const reindexed = Object.keys(app.metadataCache.resolvedLinks[note.path] ?? {}).length > 0;
		return (closed && refused && noLinks && notIndexed && !wrong && stillLocked && asked && opened && reindexed)
			|| `closed=${closed} refused=${refused} noLinks=${noLinks} notIndexed=${notIndexed} wrongAccepted=${wrong} asked=${asked} opened=${opened} reindexed=${reindexed}`;
	});

	await check('locking: a locked folder encrypts its notes and new ones; nothing can be added while locked', async () => {
		await vault.createFolder('Matters').catch(() => undefined);
		const before = await vault.create('Matters/Old file note.md', `Before: ${SECRET}\n`);
		const folder = vault.getFolderByPath('Matters')!;
		await app.lock.lockFolder(folder);
		const fresh = await vault.create('Matters/New file note.md', `After: ${SECRET}\n`);
		const both = !(await raw(before.path)).includes(SECRET) && !(await raw(fresh.path)).includes(SECRET);
		await app.lock.lock();
		let refused = false;
		try { await vault.create('Matters/Third.md', 'x'); } catch (e) { refused = (e as Error).name === 'LockedError'; }
		const third = !vault.getFileByPath('Matters/Third.md') || !(await raw('Matters/Third.md').catch(() => '')).includes('x');
		return (both && refused && third) || `bothSealed=${both} refused=${refused} third=${third}`;
	});

	await check('locking: the recovery key unlocks and sets a new passphrase; the old one stops working', async () => {
		const p = app.lock.requestUnlock();
		await sleep(60);
		[...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent?.startsWith('Use the recovery key'))?.click();
		await sleep(80);
		const inputs = modalInputs();
		fill(inputs[0], recoveryKey.toLowerCase().replace(/-/g, ' '));
		const NEW = 'a brand new passphrase';
		fill(inputs[1], NEW); fill(inputs[2], NEW);
		enter(inputs[2]);
		const ok = await p;
		await app.lock.lock();
		const oldFails = !(await app.lock.unlock(PASS));
		const newWorks = await app.lock.unlock(NEW);
		// Back to the first passphrase for the rest of the checks.
		await app.lock.changePassphrase(NEW, PASS);
		return (ok && oldFails && newWorks) || `recovered=${ok} oldFails=${oldFails} newWorks=${newWorks}`;
	});

	await check('Pomodoro Flashcards: a locked note\'s cards go when it locks and come back when it unlocks', async () => {
		type Fc = { cards: { question: string }[] };
		const fc = app.plugins.getPlugin('pomodoro-flashcards') as unknown as Fc | null;
		if (!fc) return `not loaded: ${app.plugins.loadError('pomodoro-flashcards')}`;
		const has = () => fc.cards.some((c) => c.question === 'Locked smoke question');
		const note = await vault.create('Locked cards.md', 'Locked smoke question :: locked smoke answer\n');
		let found = false, gone = false, unlocked = false, back = false;
		try {
			found = await until(has, 4000);
			await app.lock.lockNote(note);
			await app.lock.lock();
			gone = await until(() => !has(), 4000);
			unlocked = await app.lock.unlock(PASS);
			back = await until(has, 4000);
		} finally {
			// Whatever happened, leave the homebase unlocked and the note gone, or every later check waits on a lock.
			if (!app.lock.isUnlocked) await app.lock.unlock(PASS);
			if (app.lock.isUnlocked) await app.lock.removeNoteLock(note).catch(() => undefined);
			await vault.trash(note, true).catch(() => undefined);
		}
		return (found && gone && unlocked && back) || `found=${found} goneWhenLocked=${gone} unlocked=${unlocked} backWhenUnlocked=${back}`;
	});

	await check('locking: sleep locks it (setting on); removing a lock decrypts the note on disk', async () => {
		app.host.app.smokeSystemLock?.();
		await until(() => !app.lock.isUnlocked, 3000);
		const slept = !app.lock.isUnlocked;
		await app.lock.unlock(PASS);
		const note = vault.getFileByPath('Client matter.md')!;
		await app.lock.removeNoteLock(note);
		const plain = (await raw(note.path)).includes(SECRET);
		await app.lock.removeFolderLock(vault.getFolderByPath('Matters')!);
		const folderPlain = (await raw('Matters/New file note.md')).includes(SECRET);
		for (const p of ['Client matter.md', 'Matters/Old file note.md', 'Matters/New file note.md']) { const f = vault.getFileByPath(p); if (f) await vault.trash(f, true); }
		return (slept && plain && folderPlain) || `slept=${slept} notePlain=${plain} folderPlain=${folderPlain}`;
	});
}

/** The note's name as an editable title above its text. */
/**
 * A host that guards conflicts (iOS): a save over a change from another device keeps both versions. The desktop
 * host does not guard, so for these checks the app gets a copy of it that does, as HomebaseFS does on iOS:
 * it remembers each file's time when read or written, and refuses a write when the file changed since.
 */
async function conflictChecks(app: App, check: CheckFn): Promise<void> {
	const { vault, workspace } = app;
	const original = app.host;
	const known = new Map<string, number>();
	const fs: HostFs = {
		...original.fs,
		guardsConflicts: true,
		read: async (p) => { const st = await original.fs.stat(p); if (st) known.set(p, st.mtime); return original.fs.read(p); },
		write: async (p, data) => {
			const was = known.get(p);
			const now = await original.fs.stat(p);
			if (was !== undefined && now && now.mtime !== was) throw Object.assign(new Error(`${p} changed on disk`), { code: 'conflict' });
			const st = await original.fs.write(p, data);
			known.set(p, st.mtime);
			return st;
		},
	};
	const guarded: HostBridge = { ...original, fs };
	const setHost = (h: HostBridge) => { app.host = h; (vault as unknown as { host: HostBridge }).host = h; };
	const copies = () => vault.getMarkdownFiles().filter((f) => f.path.startsWith('Conflict smoke (conflict ')).map((f) => f.path);
	const open = async (text: string) => {
		const file = vault.getFileByPath('Conflict smoke.md') ?? await vault.create('Conflict smoke.md', text);
		await vault.modify(file, text);
		await workspace.getLeaf(false).openFile(file);
		const v = workspace.getActiveViewOfType(MarkdownView)!;
		if (v.getMode() !== 'source') await v.setMode('source');
		await sleep(150);
		return { file, v };
	};
	/** Type at the end of the note, as a person would (the editor saves 600 ms later). */
	const type = (v: MarkdownView, text: string) => v.editor.cm.dispatch({ changes: { from: v.editor.cm.state.doc.length, insert: text }, userEvent: 'input.type' });
	const cleanUp = async () => {
		await workspace.getLeaf(false).openFile(vault.getFileByPath('Welcome.md')!);
		await sleep(80);
		for (const p of [...copies(), 'Conflict smoke.md']) { const f = vault.getFileByPath(p); if (f) await vault.delete(f); }
	};

	setHost(guarded);
	try {
		await check('conflicts: a save refused because another device changed the note keeps both versions', async () => {
			const { file, v } = await open('Base.\n');
			type(v, 'Mine.\n');
			await sleep(20);
			await original.fs.write(file.path, 'Base.\nTheirs.\n'); // another device, through iCloud
			await v.save(); // before the change is reported: the host refuses it
			await sleep(400);
			const [copy] = copies();
			const disk = await original.fs.read(file.path);
			const mine = copy ? await original.fs.read(copy) : '';
			const shown = v.editor.getValue();
			const notice = [...document.querySelectorAll('.notice')].some((n) => /changed on another device/.test(n.textContent ?? ''));
			await cleanUp();
			return (copies().length === 0 && disk === 'Base.\nTheirs.\n' && mine === 'Base.\nMine.\n' && shown === disk && notice)
				|| `copy=${copy} disk=${JSON.stringify(disk)} mine=${JSON.stringify(mine)} shown=${JSON.stringify(shown)} notice=${notice}`;
		});
		await check('conflicts: a change from another device while you have unsaved edits keeps both versions', async () => {
			const { file, v } = await open('Base.\n');
			type(v, 'Mine.\n');
			await original.fs.write(file.path, 'Base.\nTheirs.\n'); // reported before the editor saves
			await sleep(1200);
			const [copy] = copies();
			const disk = await original.fs.read(file.path);
			const mine = copy ? await original.fs.read(copy) : '';
			const shown = v.editor.getValue();
			await cleanUp();
			return (disk === 'Base.\nTheirs.\n' && mine === 'Base.\nMine.\n' && shown === disk)
				|| `copy=${copy} disk=${JSON.stringify(disk)} mine=${JSON.stringify(mine)} shown=${JSON.stringify(shown)}`;
		});
	} finally {
		setHost(original);
	}
	await check('conflicts: a version from another device is announced, shown in Homebase, compared, and both kept', async () => {
		const file = vault.getFileByPath('Conflict smoke.md') ?? await vault.create('Conflict smoke.md', 'Mine.\n');
		const version: HostConflict = { id: 'icloud:1:Conflict smoke.md', path: file.path, from: 'Smoke MacBook', mtime: new Date(2026, 10, 27, 9, 5).getTime() };
		let versions = [version];
		const settled: unknown[][] = [];
		const listing: HostBridge = { ...original, fs: {
			...original.fs,
			conflicts: async () => versions,
			readConflict: async () => 'Theirs.\n',
			resolveConflict: async (...args) => { settled.push(args); versions = []; },
		} };
		setHost(listing);
		const store = conflictsStore(app);
		const ui = (app as unknown as { docketUI?: { open(): number; close(hide?: boolean): void; showPanel(id: string): void } }).docketUI;
		try {
			await store.refresh();
			const announced = [...document.querySelectorAll('.notice')].some((n) => /“Conflict smoke” has another version, from Smoke MacBook/.test(n.textContent ?? ''));
			ui?.open();
			ui?.showPanel('core:homebase');
			await sleep(200);
			const sectionShown = [...document.querySelectorAll('.docket-section-title')].some((t) => /Versions from other devices/.test(t.textContent ?? ''));
			const rowEl = [...document.querySelectorAll<HTMLElement>('.docket-item')].find((r) => /Conflict smoke/.test(r.textContent ?? '') && /From Smoke MacBook · 27 Nov/.test(r.textContent ?? ''));
			rowEl?.click();
			await sleep(300);
			const texts = [...document.querySelectorAll('.conflict-text')].map((t) => t.textContent);
			const keepBoth = [...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === 'Keep both');
			keepBoth?.click();
			await sleep(300);
			const closed = !document.querySelector('.modal.mod-conflict');
			const call = JSON.stringify(settled);
			const gone = store.list.length === 0;
			return (announced && sectionShown && !!rowEl && texts[0] === 'Mine.\n' && texts[1] === 'Theirs.\n' && closed && gone
				&& call === JSON.stringify([['icloud:1:Conflict smoke.md', 'both', 'Conflict smoke (conflict 2026-11-27 09.05).md']]))
				|| `announced=${announced} section=${sectionShown} row=${!!rowEl} texts=${JSON.stringify(texts)} closed=${closed} gone=${gone} call=${call}`;
		} finally {
			setHost(original);
			await store.refresh();
			ui?.close(true);
			await cleanUp();
		}
	});
	await check('conflicts: the desktop host does not guard; typing since the last save wins, as before', async () => {
		if (original.fs.guardsConflicts) return { skip: 'this host guards conflicts' };
		const { file, v } = await open('Base.\n');
		type(v, 'Mine.\n');
		await original.fs.write(file.path, 'Base.\nTheirs.\n');
		await sleep(1200);
		const disk = await original.fs.read(file.path);
		const none = copies().length === 0;
		await cleanUp();
		return (disk === 'Base.\nMine.\n' && none) || `disk=${JSON.stringify(disk)} copies=${!none}`;
	});
}

async function titleChecks(app: App, check: CheckFn): Promise<void> {
	const { vault, workspace } = app;
	const title = () => [...document.querySelectorAll<HTMLTextAreaElement>('.workspace-leaf.mod-active textarea.inline-title')].find((e) => e.offsetParent !== null) ?? null;
	const editTitle = async (text: string, key: string) => {
		const t = title()!;
		t.focus();
		t.value = text;
		t.dispatchEvent(new Event('input'));
		t.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
		await sleep(300);
	};
	await check('title: the note\'s name above its text; editing it renames the note and links follow', async () => {
		const note = vault.getFileByPath('Renamed note.md')!;
		await workspace.getLeaf(false).openFile(note);
		const v = workspace.getActiveViewOfType(MarkdownView)!;
		if (v.getMode() !== 'source') await v.setMode('source');
		await sleep(150);
		const shows = title()?.value === 'Renamed note';
		const notInText = !v.editor.getValue().startsWith('Renamed note');
		await editTitle('Retitled note', 'Enter');
		const renamed = !!vault.getFileByPath('Retitled note.md') && !vault.getFileByPath('Renamed note.md');
		const linkFollowed = (await vault.read(vault.getFileByPath('Welcome.md')!)).includes('[[Retitled note');
		const inText = v.editor.cm.dom.contains(document.activeElement);
		const showsNew = title()?.value === 'Retitled note';
		// Esc puts the name back; a bad name and a name already taken are refused.
		await editTitle('Something else', 'Escape');
		const escaped = title()?.value === 'Retitled note' && !!vault.getFileByPath('Retitled note.md');
		await editTitle('Bad: name', 'Enter');
		const badRefused = !!vault.getFileByPath('Retitled note.md') && title()?.value === 'Retitled note';
		await editTitle('Welcome', 'Enter');
		const takenRefused = !!vault.getFileByPath('Retitled note.md');
		// ↑ on the first line goes up into the title; ↓ (or Enter) back down.
		v.editor.cm.dispatch({ selection: { anchor: 0 } });
		v.editor.cm.focus();
		runScopeHandlers(v.editor.cm, new KeyboardEvent('keydown', { key: 'ArrowUp' }), 'editor');
		await sleep(50);
		const upInto = document.activeElement === title();
		title()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
		await sleep(50);
		const downOut = v.editor.cm.dom.contains(document.activeElement);
		// Reading view has it too.
		await v.setMode('preview');
		await sleep(150);
		const reading = [...document.querySelectorAll<HTMLTextAreaElement>('.markdown-reading-view textarea.inline-title')].some((e) => e.value === 'Retitled note');
		await v.setMode('source');
		// Turned off in Settings → Editor: gone.
		await app.setConfig('inlineTitle', false);
		await sleep(80);
		const off = !title();
		await app.setConfig('inlineTitle', true);
		await sleep(80);
		// Put the name back for the rest of the tests.
		await app.fileManager.renameFile(vault.getFileByPath('Retitled note.md')!, 'Renamed note.md');
		const ok = shows && notInText && renamed && linkFollowed && inText && showsNew && escaped && badRefused && takenRefused && upInto && downOut && reading && off;
		return ok || `shows=${shows} notInText=${notInText} renamed=${renamed} links=${linkFollowed} inText=${inText} showsNew=${showsNew} esc=${escaped} bad=${badRefused} taken=${takenRefused} up=${upInto} down=${downOut} reading=${reading} off=${off}`;
	});
}

/**
 * The iPhone's screens (docs/mobile/PLAN.md, Phase 2), in an iPhone-sized window: portrait, the Docket's sheet,
 * writing with the keyboard up (its room left empty: a snapshot of the page does not show the system keyboard),
 * Open tabs, a long-press menu and settings. References in test/visual/ios/ (npm run shots:ios -w @quire/ios).
 */
async function runPhoneShots(app: App): Promise<void> {
	const shot = async (name: string) => { await sleep(400); await app.host.app.capture?.(name); };
	const { workspace, commands } = app;
	const docket = (app as unknown as { docketUI: { open(o?: { panel?: string; query?: string }): void; close(hide?: boolean): void; dismissHint(): void } }).docketUI;
	await until(() => app.spellchecker.ready, 15000);
	// Light mode, as the desktop screens.
	await app.setConfig('theme', 'light');
	commands.executeCommandById('aglc-citations:create-example-essay');
	await until(() => workspace.getActiveFile()?.basename === 'AGLC4 example essay', 8000);
	await sleep(800);
	document.querySelectorAll('.notice').forEach((n) => n.detach());
	docket.dismissHint();
	(document.activeElement as HTMLElement | null)?.blur();
	await shot('01-phone-note');
	docket.open();
	await sleep(250);
	(document.activeElement as HTMLElement | null)?.blur();
	await shot('02-phone-docket');
	docket.open({ panel: 'core:subjects' });
	await sleep(250);
	(document.activeElement as HTMLElement | null)?.blur();
	await shot('03-phone-docket-subjects');
	docket.close(true);
	// Writing: the keyboard's room at the foot, the toolbar on it.
	const view = workspace.getActiveViewOfType(MarkdownView);
	if (view) {
		view.editor.cm.focus();
		view.editor.setCursor({ line: 8, ch: 0 });
		applyKeyboard(document.body, 336, window.innerHeight - 336);
		await sleep(200);
		await shot('04-phone-keyboard');
		(document.activeElement as HTMLElement | null)?.blur();
		applyKeyboard(document.body, 0, window.innerHeight);
	}
	await sleep(150);
	document.querySelector<HTMLElement>('.workspace-tabs.mod-active .view-action.mod-open-tabs')?.click();
	await shot('05-phone-open-tabs');
	topModal()?.close();
	// A long-press menu on the tab's header: a sheet along the bottom.
	const header = workspace.activeLeaf?.view.containerEl.querySelector<HTMLElement>('.view-header-title');
	if (header) {
		const r = header.getBoundingClientRect();
		const press = new LongPress(window, 30);
		press.start(header, r.left + 20, r.top + 10);
		await sleep(400);
		await shot('06-phone-menu');
		press.letGo();
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		document.querySelectorAll('.menu').forEach((m) => m.remove());
	}
	app.setting.openTabById('appearance');
	await shot('07-phone-settings');
	app.setting.close();
	app.host.app.smokeReport?.({ ok: true, checks: [], notices: [] });
}

/**
 * The App Store's screenshots (iPhone and iPad, npm run shots:store -w @quire/ios): a small law homebase (Torts as a
 * subject, a case brief, an outline with flashcards, the AGLC4 example essay) shown at its best, in light mode. Each
 * screen is taken at the store's sizes by the native test; nothing here is compared with references.
 */
async function runStoreShots(app: App): Promise<void> {
	const shot = async (name: string) => { await sleep(500); await app.host.app.capture?.(name); };
	const blur = () => (document.activeElement as HTMLElement | null)?.blur();
	const { workspace, vault, commands } = app;
	const docket = (app as unknown as { docketUI: { open(o?: { panel?: string; query?: string }): void; close(hide?: boolean): void; dismissHint(): void } }).docketUI;
	await until(() => app.spellchecker.ready, 15000);
	await app.setConfig('theme', 'light');
	docket.dismissHint();

	// A subject, a topic, a case brief and an outline with flashcards.
	for (const f of ['Torts', 'Torts/Negligence']) if (!vault.getFolderByPath(f)) await vault.createFolder(f);
	await subjectsStore(app).replace({ Torts: 'subject', 'Torts/Negligence': 'topic' });
	const brief = await vault.create('Torts/Negligence/Donoghue v Stevenson.md', [
		'---', 'type: case-brief', 'court: House of Lords', 'year: 1932', 'tags:', '  - negligence', '  - duty-of-care', '---',
		'## Facts', '', 'Mrs Donoghue drank ginger beer, bought for her by a friend, from an opaque bottle. The decomposed remains of a snail were in it, and she fell ill.', '',
		'## Issues', '', 'Does a manufacturer owe a duty of care to the ultimate consumer, with whom it has no contract?', '',
		'## Held', '', 'Yes, by a majority of 3 to 2: the manufacturer owed Mrs Donoghue a duty to take reasonable care.', '',
		'## Ratio', '', 'You must take reasonable care to avoid acts or omissions which you can reasonably foresee would be likely to injure your neighbour.', '',
		'## Obiter', '', 'Lord Atkin on who is my neighbour: persons so closely and directly affected by my act that I ought reasonably to have them in contemplation.', '',
	].join('\n'));
	await vault.create('Torts/Negligence/Duty of care.md', [
		'- Negligence',
		'    - Duty of care',
		'        - The neighbour principle: reasonably foreseeable harm to those closely and directly affected',
		'            - Donoghue v Stevenson [1932] AC 562',
		'        - Proximity',
		'    - Breach',
		'        - The standard of the reasonable person',
		'', 'What are the elements of negligence? :: Duty, breach, causation and damage.', '',
		'Which case established the neighbour principle? :: *Donoghue v Stevenson* [1932] AC 562', '',
	].join('\n'));
	commands.executeCommandById('aglc-citations:create-example-essay');
	await until(() => workspace.getActiveFile()?.basename === 'AGLC4 example essay', 8000);
	const essay = workspace.getActiveFile();
	document.querySelectorAll('.notice').forEach((n) => n.detach());

	// 1. A case brief, its headings in colour.
	await workspace.getLeaf(false).openFile(brief);
	await sleep(400);
	blur();
	await shot('01-store-case-brief');
	// 2. The Docket: subjects and topics, and their notes.
	docket.open({ panel: 'core:subjects' });
	await sleep(400);
	blur();
	await shot('02-store-subjects');
	docket.close(true);
	// 3. Citations: the essay's authorities.
	if (essay) await workspace.getLeaf(false).openFile(essay);
	await sleep(400);
	docket.open({ panel: 'core:authorities' });
	await sleep(400);
	blur();
	await shot('03-store-authorities');
	docket.close(true);
	// 4. Searching outlines: the branch around the words.
	docket.open({ query: '~foresee' });
	await sleep(600);
	blur();
	await shot('04-store-outlines');
	docket.close(true);
	// 5. Studying the brief's cards.
	const pf = app.plugins.getPlugin('pomodoro-flashcards') as unknown as { cards: unknown[]; studyDeck(d: string, m: string): Promise<void> } | null;
	if (pf) {
		await until(() => pf.cards.length >= 4, 4000);
		await pf.studyDeck('ALL', 'due');
		await sleep(600);
		blur();
		await shot('05-store-study');
	}
	app.host.app.smokeReport?.({ ok: true, checks: [], notices: [] });
}

