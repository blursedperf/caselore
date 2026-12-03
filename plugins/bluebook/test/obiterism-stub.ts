/** Minimal Vitest stub for @obiterism/api when running unit tests outside Electron. */
import { StateField } from '@codemirror/state';

export class Plugin {}
export class PluginSettingTab {}
export class Setting {}
export class ItemView {}
export class MarkdownView {}
export class Modal {}
export class SuggestModal<T> { getSuggestions(_q: string): T[] { return []; } }
export class EditorSuggest<T> { getSuggestions(): T[] { return []; } }
export class Notice { constructor(public message: string) {} }
export class TFile { path = ''; basename = ''; extension = ''; name = ''; }
export const editorInfoField = StateField.define<{ file?: { path: string } }>({ create: () => ({}), update: (v) => v });
export const normalizePath = (p: string) => p.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/|\/$/g, '');
export const debounce = <T extends (...args: unknown[]) => void>(fn: T) => fn;
export const setIcon = () => undefined;
export const exportedNotice = () => undefined;
