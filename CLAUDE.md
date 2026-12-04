# Obiterism (formerly Caselore, Docketeer and Quire): notes for coding agents

A local-first, offline Markdown notes app for law students: a folder of plain `.md` files (a *homebase*), a
CodeMirror 6 editor with live preview, the **Docket** (a keyboard-first tray of search and panels), tiling panes,
and a plugin API shaped like Obsidian's. GitHub: **blursedperf/obiterism** (renamed from blursedperf/quire, then
blursedperf/Docketeer and blursedperf/caselore; GitHub redirects the old URLs, but not the website's, which is
at **blursedperf.github.io/obiterism**). Default branch: **`master`**. History is kept linear.

Read `PLAN.md` for the design and its *Offline guarantees*; read **`docs/mobile/PLAN.md`** before any iOS work.

## Layout

| Path | What |
|---|---|
| `packages/api` | `@obiterism/api`: the plugin API and the renderer's runtime (vault, metadata cache, workspace, editor, live preview, Docket registry). `src/host.ts` is the contract with the platform (`window.obiterism`). |
| `packages/app` | Electron app: `src/main` (main process, preload bridge, `homebase-files.ts`, `obiterism://app/` protocol, network lockdown), `src/renderer` (core UI, Docket, panels, `smoke.ts` end-to-end checks and screenshots), `build.mjs`; `packaging/` holds the icon and entitlements |
| `packages/ios` | `@obiterism/ios`: the Swift `WKWebView` shell (`Obiterism/`, `ObiterismTests/`) and its web host bridge (`src/`), in progress (see *Mobile port* below) |
| `plugins/aglc4` | Built-in plugin: AGLC4 citations (footnotes, checks, Word/HTML/PDF export) |
| `plugins/bluebook` | Built-in plugin: US Bluebook citations (Whitepages and Bluepages, preview, Word export) |
| `plugins/task-docket` | Built-in plugin: the Tasks panel in the Docket |
| `plugins/pomodoro-flashcards` | Built-in plugin: flashcards in notes and case briefs, SM-2 review, a Pomodoro timer, the Study panel in the Docket |
| `plugins/whole-tree-search` | Built-in plugin: `~` in the Docket searches outlines (`src/parser.ts` is the Obsidian plugin's, as it was) |
| `scripts/offline-audit.mjs` | Fails the build on any network API in shipped code |
| `test/visual/linux/` | Screenshot references compared by CI |

Internal names are Obiterism's (since 0.27.0): `@obiterism/*` workspaces, `obiterism://app/`, `window.obiterism`,
the `.obiterism/` folder in each homebase, `subjects.json` (formerly units), `obiterism.json`, `--ob-*` CSS tokens,
`core:subjects`, `OBITERISM_SMOKE_OUT`. Use these in new code.

Keep the old names working; never remove these compatibility shims: the `@quire/api` import map, `window.quire`,
`--doom-*` CSS fallbacks, `core:units`, automatic migration from `.quire/`, `units.json` and `quire.json`,
`QUIRE_SMOKE_OUT`, decryption of v1 locked notes (`quire-note-v1`; new notes are sealed as v2), and the
`aglc-citations` plugin id. `AGENTS.md` lists the same rules; `docs/mobile/decisions.md` §1 has the history and how each
old name keeps working.

## Commands

```bash
npm ci
npm test          # typecheck, CSS token lint, unit tests (api, app, every plugin), build, iOS web tests, offline audit
npm run smoke     # builds, then runs the Electron app headless through every end-to-end check (~1 min)
npm run shots     # screenshots; set OBITERISM_SMOKE_OUT=<dir> to choose where they go
node scripts/shots-diff.mjs <dir> --platform linux   # compare with test/visual/linux/
```

- `npm test` and `npm run smoke` must both be green before any commit you call done.
- **Run from source (npm start, the smoke runs), the app uses its own settings folder**, *Obiterism Dev*
  (`~/Library/Application Support/Obiterism Dev/` on macOS, `~/.config/Obiterism Dev/` on Linux), never the
  installed app's. Test runs still never write even that file: the run reports `settingsUntouched: false` if it
  changed. Never write a settings file from tests.
- **How the owner works on changes** (from source, test installers of a branch, betas, releases) is in
  `docs/DEVELOPING.md`. Nothing is published until a version tag is pushed; a tag with a hyphen is a beta.
- The smoke run has a 120-second guard (`packages/app/src/main/main.ts`); it takes about 60 s on a fast machine.
- In smoke checks, closing a tab (`leaf.detach()`) is asynchronous: wait (`await sleep(80)`) before counting.
  Reopen `Welcome.md` before deleting a note that is open, or later checks break.

## House style

- Tabs, TypeScript strict, Australian/British spelling in UI text and docs ("colour", "licence").
- Short, plain doc comments that say what something is for; names a user would recognise in UI text.
- `CHANGELOG.md`: an `## Unreleased` section at the top; one bold lead per change, written for users (what it does,
  where to find it), then a short "For plugins:" note when the API changed.
- One commit per change, with a message saying what changed. End commit messages with the
  `Co-Authored-By:` line your harness gives you.
- **Offline is absolute.** No network APIs, analytics, crash reporting or dependencies that reach the network.
  New code paths must pass `scripts/offline-audit.mjs`; extend it when you add a new kind of code.

## Releasing (desktop)

1. Work on a feature branch. Push it and run CI on it: `gh workflow run ci.yml --ref <branch>` (CI only runs by
   itself on `master` and pull requests).
2. If the **screenshots** job fails because screens changed on purpose, download the run's `screenshots`
   artifact, copy its PNGs (not `obiterism-smoke.png`) into `test/visual/linux/`, check each changed screen still
   shows what it is for, and commit "Screenshot references: … (from CI run N)". Run CI again until it is green.
   Screens must not depend on the date (use dates relative to today in what they show).
3. Release commit "Release X.Y.Z: <summary>": `node scripts/set-version.mjs X.Y.Z` sets the version everywhere it
   is written (the four `package.json`s, `package-lock.json`, `apiVersion` in `packages/api/src/index.ts`, both
   `MARKETING_VERSION`s in the iOS project); turn `## Unreleased` into `## vX.Y.Z`. A beta (`X.Y.Z-beta.N`, tag
   `vX.Y.Z-beta.N`) becomes a GitHub pre-release and leaves the website alone; its notes are *Unreleased*.
4. Fast-forward `master` to the branch. If `master` moved (the owner sometimes edits files on GitHub), rebase the
   branch onto it and `git push --force-with-lease` first.
5. Tag `vX.Y.Z` (annotated, "Obiterism X.Y.Z: <summary>") and push `master` and the tag. The tag runs
   `.github/workflows/release.yml`: tests, installers for Linux (x64, arm64) and macOS, and the GitHub release.

Latest release: **0.29.2** (redesigned charter wax-seal app icon). Ask the owner before pushing tags or releasing.

## Mobile port (iPhone and iPad)

Follow **`docs/mobile/PLAN.md`** in order: it has the rules for agents (§0), the architecture (a thin Swift
`WKWebView` shell, an `obiterism://` scheme handler, a bridge with the same channel names as `preload.ts`) and the
phases with checkboxes. Record decisions in `docs/mobile/decisions.md`. Stop and ask where the plan says to.

State on 2026-12-04:

- **The owner's devices, in order: macOS, then iPhone; the iPad is a distant third** (`docs/mobile/decisions.md` §8).
  Phase 2 is the iPhone, with full editing; Phase 3 is the iPad, later and trimmed.
- **Phases 0 to 2 are built and on `master`** (`ios-scaffold` was merged at 0.22.0; don't work on it). That covers:
  - the Swift shell (`packages/ios/Obiterism/`);
  - homebases from the folder picker, and Obiterism's own folder in iCloud Drive (0.26.6, 0.26.10);
  - iCloud change watching, the conflict guard and conflict versions, and streaming media;
  - the compact layout, the Docket from the bottom, the keyboard toolbar, long-press menus, Share… and Export to
    PDF, pinch zoom, touch density and background locking.
  Checks: the page's smoke run in WebKit (`npm run test:xcode -w @obiterism/ios`, about 70 s) and iPhone
  screenshots (`npm run shots:ios -w @obiterism/ios`, baselines in `test/visual/ios/`). The owner's device exit
  checks have both passed (confirmed 2026-12-04): Phase 1, syncing with the Mac both ways and a forced conflict;
  Phase 2, a week of daily use on the iPhone.
- **Face ID unlock is designed in `docs/docket/locking.md` and waits for the owner's sign-off: do not build it
  before then.**
- **Phase 3 (iPad) hasn't started.**
- **Phase 4 (release) is partly done** (ticked in `docs/mobile/PLAN.md`):
  - done: the privacy manifest (`App/PrivacyInfo.xcprivacy`) and the `Info.plist` keys (Files app sharing,
    orientations);
  - done: export encryption, answered in App Store Connect rather than in `Info.plist`;
  - done: App Store screenshots and header images (`npm run shots:store -w @obiterism/ios`);
  - done: `scripts/set-version.mjs` sets the iOS `MARKETING_VERSION` and a new, higher build number
    (`CURRENT_PROJECT_VERSION`) for every version;
  - builds go to TestFlight (`docs/DEVELOPING.md`, *iPhone*). The owner is setting up Xcode Cloud; its manifest is
    `Obiterism.xcodeproj/xcshareddata/xcodecloud/manifest.json`, managed by Xcode. Leave it alone unless asked;
  - done: `ci.yml`'s `ios` job builds the app for the simulator and runs the XCTests and the smoke checks in WebKit;
  - not done: `release.yml` doesn't build the iOS app (its macOS job is the desktop app).
- Debug builds take `-openExample` (opens the example homebase); temporary `console.warn` lines reach the system
  log through the console relay, which is how layout was measured on the simulators.
- The native tasks need **macOS with Xcode**. On Linux, do the TypeScript tasks only and list what is left.

Setting up on a Mac:

```bash
xcode-select --install            # if `xcodebuild -version` fails; also open Xcode once to install components
gh repo clone blursedperf/obiterism && cd obiterism
npm ci && npm test
claude                            # Claude Code, started in the repo folder
```

To run on a device: connect the iPhone or iPad, trust the Mac, turn on Developer Mode (Settings → Privacy &
Security), pick a signing team in the Xcode project, then build to the device.

Open questions for the owner are listed in `docs/mobile/PLAN.md` §6. Still open: Face ID unlock, several
windows on the iPad, and the App Store name. Settled: iOS 17 minimum, iCloud Drive (not Syncthing), bundle id
`io.github.blursedperf.obiterism`.
