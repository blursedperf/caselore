# AGENTS.md — Obiterism

## 1. Project Overview
Obiterism is a local-first, strictly offline Markdown notes app for law students built around plain `.md` folders (*homebases*), a CodeMirror 6 live-preview editor, the keyboard-first **Docket** tray, tiling panes, and an Obsidian-shaped plugin API. It runs as a desktop Electron app for macOS, Windows and Linux (`packages/app`) alongside an in-progress native Swift `WKWebView` iOS shell (`packages/ios`) and four bundled plugins.

## 2. Tech Stack & Key Commands
- **Monorepo & Language**: npm workspaces (`type: "module"`), TypeScript `^7.0.2` (`ESNext`/`ES2022`, `moduleResolution: "bundler"`, `strict`, `noUncheckedIndexedAccess`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `isolatedModules`).
- **Desktop & Build**: Electron `^45.4.1`, `electron-builder` `^26.18.0`, `esbuild` `^0.28.2`.
- **Editor & Runtime**: CodeMirror 6 (`@codemirror/*`, `@replit/codemirror-vim`), Lezer (`@lezer/*`), `markdown-it` `^15.0.3` + `markdown-it-footnote`, `yaml`, `nspell` + `dictionary-en*`, `pdfjs-dist`, `lucide`, `@phosphor-icons/core`, bundled `@fontsource-variable/*` fonts.
- **Plugins & Mobile**: `docx` + `fflate` (`plugins/aglc4`), Swift / `WKWebView` (`packages/ios/Obiterism`).
- **Testing & QA**: Vitest `^5.1.1`, `pixelmatch`, `pngjs`, custom Node scripts (`offline-audit.mjs`, `css-lint.mjs`, `shots-diff.mjs`).

```bash
npm run build       # Build all 4 built-in plugins and @obiterism/app
npm start           # Build and launch Electron from source (uses Obiterism Dev settings)
npm run typecheck   # tsc --noEmit across all 7 workspaces
npm run lint:css    # Validate --space-* / --text-* CSS tokens (scripts/css-lint.mjs)
npm run audit       # Static offline/security check (scripts/offline-audit.mjs)
npm test            # typecheck + css-lint + unit tests (api, app, 4 plugins) + build + ios tests + offline-audit
npm run smoke       # Build and run headless Electron E2E checks (~1 min)
npm run shots       # Capture visual screenshots (diff via npm run shots:diff)
npm run dist        # Build desktop installers (--publish never)
npm run bench       # Build and run scripts/bench.mjs
```

## 3. Architecture & Directory Map
- `packages/api/src/` — `@obiterism/api`: plugin API and renderer runtime (`app.ts`, `vault.ts`, `workspace.ts`, `editor.ts`, `live-preview.ts`, `docket-registry.ts`, `host.ts` contract for `window.obiterism`, `cite/`, `lock/`, `themes/`).
- `packages/app/src/main/` — Electron main process (`main.ts`, `preload.ts`, `homebase-files.ts`, `sandbox.ts`, `icloud.ts`, `user-data.ts`, `obiterism://app/` protocol, network lockdown).
- `packages/app/src/renderer/` — Core UI (`main.ts`, `core.ts`, `app.css`, `tiling.ts`, `locking.ts`, `smoke.ts`, `subjects-{model,store}.ts`, `docket/` + `docket/panels/`, `pdf/`).
- `packages/ios/` — Native Swift `WKWebView` shell (`Obiterism/{App,Bridge,Homebase,Lockdown,Scheme}`, `ObiterismTests/`) and web host bridge (`src/{boot,host,start}.ts`).
- `plugins/aglc4/src/` — Built-in AGLC4 citations plugin (`aglc/`, `editor/`, `export/`, `history/`, `import/`, `layout/`, `prompts/`).
- `plugins/task-docket/src/` — Built-in Tasks panel in the Docket.
- `plugins/pomodoro-flashcards/src/` — Built-in SM-2 flashcards, Pomodoro timer, and Study panel.
- `plugins/whole-tree-search/src/` — Built-in `~` outline search in the Docket.
- `scripts/` — `offline-audit.mjs`, `css-lint.mjs`, `shots-diff.mjs`, `set-version.mjs`, `bench.mjs`.
- `test/visual/` — Screenshot baselines (`linux/`, `ios/`); `docs/` — design & platform plans (`DEVELOPING.md`, `docket/`, `mobile/`); `site/` — static docs site.

## 4. Coding Conventions
- **Formatting & TS**: Tabs for indentation, single quotes, semicolons, ESM, `node:` prefix for Node built-ins; obey all `tsconfig.base.json` strict flags.
- **Comments & Copy**: Concise JSDoc describing purpose; Australian/British spelling in UI text and docs (`colour`, `licence`, `notarised`).
- **Naming & Compatibility**: Canonical names use `obiterism` (`@obiterism/api`, `obiterism://`, `window.obiterism`, `.obiterism/`, `obiterism.json`, `--ob-*`, `core:subjects`). Preserve backwards-compatible aliases (`@quire/api` import map, `window.quire`, `--doom-*` CSS aliases, `core:units`, legacy v1 `quire-note-v1` decryption, and `aglc-citations` manifest ID).
- **Safe DOM & Styling**: Build DOM with helpers (`createDiv`, `createEl`, `textContent`)—never `innerHTML`, `outerHTML`, `insertAdjacentHTML`, or `eval`. Use `--space-*` and `--text-*` tokens for spacing and font sizes in `app.css` and plugin CSS.
- **Isolation**: Tests must never modify user or *Obiterism Dev* settings files; `smoke.ts` verifies `settingsUntouched`.

## 5. Guardrails
- **No new packages without asking**: Do not add or upgrade npm or Swift dependencies without explicit user approval.
- **No auto-commits**: Never commit, push, rebase, or tag unless explicitly instructed.
- **Stay strictly in scope**: Modify only files required for the request; do not refactor unrelated code, break legacy compatibility shims, or touch release/version files unasked.
- **No AI or cloud features**: Offline is absolute—never introduce AI/LLM calls, cloud backends, telemetry, analytics, crash reporters, auto-updaters, or network APIs (`fetch`, `WebSocket`, `URLSession`, `http`, etc.).

## 6. Verification Before Finishing
1. Run `npm test` and confirm typecheck, CSS lint, all workspace unit tests, build, and `offline-audit` pass.
2. Run `npm run smoke` for any desktop, renderer, API, or plugin change and ensure all E2E checks pass with `settingsUntouched`.
3. For iOS native changes (macOS + Xcode), run `npm run test:xcode -w @obiterism/ios`.
4. If UI layout or styling changed, verify screenshots with `npm run shots` and `npm run shots:diff`.
5. Run `git status` and `git diff` to verify changes are minimal, in scope, and leave no stray files.
