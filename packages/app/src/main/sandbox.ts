/**
 * The Mac App Store build runs in Apple's sandbox, where Obiterism may only use folders the user chose in an Open
 * dialog, and keeps that access across launches only through a security-scoped bookmark of the folder. This keeps
 * one bookmark per homebase (in the app's settings, beside the recent list) and starts using a homebase's bookmark
 * before it is opened. Everywhere else (the notarised download, Linux, the smoke runs) nothing here does anything:
 * the app reaches any folder as before.
 */
import { app } from 'electron';
import * as os from 'node:os';
import * as path from 'node:path';

/** The Mac App Store build (Electron's mas build sets process.mas). */
export const IN_SANDBOX = (process as NodeJS.Process & { mas?: boolean }).mas === true;

/** Bookmarks by homebase folder, kept in the app's settings (quire.json) as `bookmarks`. */
export type Bookmarks = Record<string, string>;

/** Stops using the homebase open now, so the sandbox can let go of it when another is opened. */
let stopCurrent: (() => void) | null = null;

/** Remember the bookmark the Open dialog gave for a folder. */
export function rememberBookmark(bookmarks: Bookmarks, folder: string, bookmark: string | undefined): void {
	if (IN_SANDBOX && bookmark) bookmarks[folder] = bookmark;
}

/**
 * Start using a homebase's bookmark before it is opened (and stop using the one before). Returns false in the
 * sandbox when there is no bookmark for it: the folder cannot be reached until it is chosen again.
 */
export function regainAccess(bookmarks: Bookmarks, folder: string): boolean {
	if (!IN_SANDBOX) return true;
	stopCurrent?.();
	stopCurrent = null;
	const bookmark = bookmarks[folder];
	// The app's own container (the example homebase is copied there) needs no bookmark.
	if (!bookmark) return path.resolve(folder).startsWith(os.homedir() + path.sep);
	try {
		stopCurrent = app.startAccessingSecurityScopedResource(bookmark) as () => void;
		return true;
	} catch (e) {
		console.error('Could not use the bookmark of a homebase', e);
		return false;
	}
}

/** Forget a homebase's bookmark (when it is removed from the recent list). */
export function forgetBookmark(bookmarks: Bookmarks, folder: string): void {
	delete bookmarks[folder];
}
