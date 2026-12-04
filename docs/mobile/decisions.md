# Obiterism for iPhone and iPad: decisions

Decisions made while working through [PLAN.md](PLAN.md), with the reason for each.

## 1. The rename: what users see first (Phase 0), then the internal names (0.27.0)

Everything a user sees says Obiterism: the window title, the welcome screen, settings, notices, the docs, the
installers (`Obiterism-<version>-…`, the `obiterism` package and executable, app id
`io.github.blursedperf.obiterism`) and the example homebase ("Obiterism example").

**Phase 0 kept the internal names.** At first these kept the old name, because changing them without a migration
would have broken what already existed: the `.quire/` folder in every homebase, `@quire/api`, the `quire://`
scheme and `window.quire`, the locked-note format, `quire.json` and the `QUIRE_SMOKE_OUT` variable.

**0.27.0 renamed them, with a migration.** That decision is replaced: the internal names are now Obiterism's, and
the old ones keep working.

| Now | Before | How the old name keeps working |
|---|---|---|
| `.obiterism/` in every homebase | `.quire/` | Moved to `.obiterism/` when a homebase opens and has no `.obiterism/` (`packages/api/src/vault.ts`) |
| `.obiterism/subjects.json` | `units.json` | Moved to `subjects.json` the same way; the `core:units` panel id still means `core:subjects` |
| `@obiterism/api` | `@quire/api` | The import map keeps `@quire/api` as an alias, so plugins built against it still load |
| `obiterism://app/`, `window.obiterism` | `quire://app/`, `window.quire` | `window.quire` is kept as an alias of `window.obiterism` |
| `obiterism.json` | `quire.json` | Copied across on launch when `obiterism.json` is missing (`packages/app/src/main/user-data.ts`) |
| Locked notes in v2 (`obiterism-locked: 1`, `obiterism-encrypted v2`, `obiterism-note-v2`) | v1 (`quire-locked: 1`, `quire-encrypted v1`, `quire-note-v1`) | v1 notes are still read and unlocked, for good; notes are sealed as v2 when locked again |
| `--ob-*` CSS tokens | `--doom-*` | The old tokens stay as fallbacks, so themes and snippets that use them still work |
| `OBITERISM_SMOKE_OUT` | `QUIRE_SMOKE_OUT` | Both are read; the new one wins |

Never remove these aliases and migrations: homebases, plugins, themes and locked notes made before 0.27.0 depend
on them. The AGLC4 plugin also keeps its manifest id, `aglc-citations`.

**Moving across from the old names.** Electron names the user-data folder after the app, so it is now
`Obiterism` (`~/.config/Obiterism`, `~/Library/Application Support/Obiterism`). On launch, when it has no
`obiterism.json`, the settings are copied in from its own `quire.json` or, failing that, from an old `Caselore`,
`Docketeer` or `Quire` folder, the newest name's first (`src/main/user-data.ts`). The old folders are left alone. Test runs skip this, so they never write the user's
settings. A "Caselore example", "Docketeer example" or "Quire example" folder already in Documents keeps being opened as the
example.

**Packages.** The Arch and Debian packages are now `obiterism`, and declare that they replace and conflict with
`quire`, `docketeer` and `caselore`, so installing one removes the others. On macOS each name has had its own
bundle id, so an older app (Quire.app, Docketeer.app) stays until it is deleted.

## 2. The web side of the shell (Phase 0)

- **One build, two hosts.** `packages/app/build.mjs` now exports `buildApp()`. The desktop build is unchanged
  (its output was compared file by file). iOS builds with `target: 'safari17'`, without the Electron files and
  the Electron licence, and with `boot.js` in `index.html` in place of `renderer.js`. The CSP is the same.
- **The boot order is in `start.ts`, apart from `boot.ts`**, so it can be tested without a WebView. `boot.ts`
  shows an error on the page if starting fails, as the renderer does.
- **The example homebase is sent to the page once** (`example:files`, about 0.9 MB as base64) and held in memory.
  *(Phase 0 only: from Phase 1 the homebase is a folder on disk, and the example is copied into the app's
  Documents folder; `example:files` and the in-memory homebase are gone.)*
  The CSP's `connect-src 'none'` rules out fetching it from `quire://app/`. Media still loads from
  `quire://app/vault/`, which the shell serves from the bundled example in Phase 0, so files added in memory
  (an AGLC4 Word export, say) cannot be opened as media until Phase 1.
- **Not in the host yet:** `formFactor` and the `Platform` flags (Phase 1 task), `openExample`, picking
  and opening homebases, and `printToPdf`. Settings → Fonts lists only the shipped fonts.
- **Checked off Linux:** the iOS build boots the real renderer in a throwaway Electron harness with a fake native
  side, at tablet and phone sizes, with no console errors. That is Chromium, not WebKit: the simulators in
  Phase 0 are the real test.

## 3. The Swift shell: scheme handler, bridge and lockdown (Phase 0)

PLAN §0 rule 8: the scheme handler is security-sensitive, so this was written before the code, and the owner
signed it off on 2026-11-26. It mirrors
`registerProtocol()` and `lockDown()` in `packages/app/src/main/main.ts`.

**`QuireSchemeHandler`** (`WKURLSchemeHandler` for `quire`):

- Only the host `app`; anything else answers 404.
- The path is split on `/` and each part percent-decoded. A part that is empty, `.`, `..`, or holds NUL, `\` or
  an encoded `/` answers 403.
- Routes, all from the app bundle (`Resources/app/`), read-only:
  - `/` and `/index.html`: `renderer/index.html`, with `renderer/csp.txt` as its `Content-Security-Policy`
    header. The CSP is read once at start; if it is missing or empty, `index.html` is not served (fails closed).
  - `/plugins/<id>/<file>`: `plugins/<id>/<file>`, with `id` matching `^[a-z0-9][a-z0-9_.-]*$` (any case) and
    `file` one of `main.js`, `styles.css`, `manifest.json`. Built-in plugins only: nothing from the homebase.
  - `/vault/<path>`: in Phase 0, `example-homebase/<path>`, only for the types in `vaultType()`
    (`vault-files.ts`), otherwise 403. Whole files only (200); Range (206) comes with Phase 1.
  - Anything else: `renderer/<path>`.
  - No `/print/` route yet (`printToPdf` is not in the iOS host).
- Containment: the joined path is standardised with symlinks resolved and must lie inside the route's root
  (resolved the same way, compared with a trailing `/`); otherwise 403.
- Headers: the content type from the same table as desktop (`application/octet-stream` otherwise),
  `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`. Errors are HTTP answers (403, 404), so the page
  sees them as it does on desktop.
- Files are read off the main thread. A task that WebKit stopped is never answered (answering one crashes).

**Bridge** (`WKScriptMessageHandlerWithReply`, name `quire`, in the page's content world):

- Messages are answered only from the main frame of `quire://app`; others are refused.
- The message must be `{ channel: String, args: [Any] }`. Each channel checks its arguments' types. An unknown
  channel answers an error. The channels are the Phase 0 list in `packages/ios/README.md`.
- `pdf:asset` and `spell:dictionary` take the desktop's checks unchanged (the kind and name pattern; the three
  languages).
- Settings (`app:getConfig`/`app:setConfig`) are one JSON object in `UserDefaults`; `setConfig` merges the keys
  of the patch, like `Object.assign` on desktop.

**Lockdown** (PLAN §2.7):

- A `WKContentRuleList` that blocks every load, then lets through `^quire://app/`, `^data:` and `^blob:`
  (`ignore-previous-rules`). WebKit does not tell the app about loads a rule list blocks, so these are not
  logged; navigations refused by the delegate are.
- `WKNavigationDelegate` allows only `quire://app/`; nothing is handed to other apps (no `openURL`).
- `WKUIDelegate` refuses new windows and denies camera, microphone and motion permission requests.
- Off: Safari's fraudulent-website warning (it asks a server), link previews, data detectors.
- No `NSAppTransportSecurity` exceptions in `Info.plist`, and no Swift packages.
- Web Inspector (`isInspectable`) only in Debug builds.

## 4. A thin native shell, not Capacitor (Phase 0)

PLAN §2.1 left this to Phase 0. The shell is plain Swift with UIKit: one scene, one `WKWebView`, a
`WKURLSchemeHandler` and a `WKScriptMessageHandlerWithReply`, with no Swift packages. Phase 0 found no reason for
Capacitor: the whole shell is about 600 lines, the scheme handler serves `vault/` and `plugins/` from one place,
and there is no third-party code for the offline audit to check.

What else Phase 0 settled:

- **The Xcode project uses synchronised folders** (Xcode 16 and later): `App/`, `Bridge/`, `Homebase/`,
  `Lockdown/`, `Scheme/` and `ObiterismTests/` are included whole, so a new Swift file needs no change to
  `project.pbxproj`. No project generator is needed.
- **Bundle id `io.github.blursedperf.obiterism`**, the same as the desktop app id, until the owner chooses the
  App Store one (PLAN §6). **iOS 17** is the minimum, as assumed in PLAN §6.
- **The offline audit covers Swift** now: network APIs, web addresses, opening URLs, ATS exceptions, Swift
  packages and dependency managers. Its fixtures come with the rest of the Phase 1 audit task.
- **Console errors in Debug builds** go to the system log (`ConsoleRelay`), so simulator runs can be checked
  from the command line. Release builds leave it out.
- **First runs, on the iOS 27.2 simulators (iPhone 17, iPad Pro 11-inch):** the app boots into the example
  homebase on both, with no console errors and no refused navigations. WebKit logs that it could not read
  WebPrivacy's fingerprinting list; that is a list the system keeps, not a request from Obiterism.
- **Phone layout:** the iPhone shows the desktop layout squeezed (two panes, the first-run hint running off the
  side). That is expected until the compact layout in Phase 3 (now Phase 2, §8).

## 5. Phase 1: homebases on disk

PLAN §0 rule 8: path checks, folder access and the scheme handler's `vault/` route are security-sensitive, so this
was written before the code, and the owner signed it off on 2026-11-27. It ports `resolvePath()`, `atomicWrite()`, `tree()`, the `fs:*` handlers and
`vault-files.ts` from `packages/app/src/main/`, and adds what iCloud Drive needs. The owner syncs with iCloud
Drive (PLAN §6).

### Reaching the folder

- The homebase is a folder picked with the system picker (`UIDocumentPickerViewController` for folders). The app
  keeps a **security-scoped bookmark** to it in `UserDefaults` (on this device only; it does not sync). Nothing
  else on the device is reachable: the app does not ask for other access.
- Access is started (`startAccessingSecurityScopedResource`) when the homebase opens and stopped when another
  opens. A stale bookmark is renewed from the URL it resolves to; one that no longer resolves makes the homebase
  `missing` in the recent list (the desktop's behaviour for a deleted folder).
- **Recent homebases:** up to 12, each with its bookmark and name. `forgetVault` deletes the bookmark.
  `openExample` copies the bundled example into the app's own Documents folder once and opens it from there.
  `chooseVault(create, layout)` writes the new-homebase layout ported from `homebase-layout.ts`.
- The page never sees a real path: `vault.path` is an id for the recent list (the bookmark's key), and every
  `fs:*` path is relative to the homebase.

### Path checks (every `fs:*` call and `vault/`)

- The argument must be a string without NUL. Leading `/` and `\` are dropped, as on desktop.
- The path is joined to the root and normalised (`.` and `..` resolved by name). If the result is not the root or
  inside it, the call is refused.
- Then, as on desktop, the nearest part of the path that exists is resolved with symlinks followed, and it must
  lie inside the root (resolved the same way). This stops a symlink inside the homebase from leading out of it.
- The root itself cannot be removed, trashed or renamed.
- `tree()` skips names starting with `.` and symlinks; `list()` includes hidden names (as desktop).

### Reading and writing

- Every read and write goes through `NSFileCoordinator`, so iCloud is not halfway through changing a file
  while Obiterism reads or replaces it.
- **Writes are atomic.** The new contents go to a temporary file beside the old one
  (`.<name>.<uuid>.quire-tmp`, hidden, so `tree()` and watching skip it), which then replaces the old file.
  Missing parent folders are created. If anything fails, the temporary file is removed.
- **`trash()`** uses `FileManager.trashItem`. Where the folder has no trash (some iCloud Drive and "On My iPad"
  folders), it moves the item to `<homebase>/.trash/` with a unique name and returns `true`.
- **Nothing is overwritten silently.** Native remembers the modification time it last served or wrote for each
  file. A `write` to a file that changed on disk since then is refused with the error code `conflict`. The
  renderer then saves the editor's text as `<name> (conflict <date>).md` and shows a notice, so neither version
  is lost. This applies to notes and attachments; the settings in `.quire/` stay last-write-wins, as on desktop
  (the pane layout gets a file per device, PLAN §2.6).

### iCloud Drive

- **Files not downloaded yet** are listed by `tree()` with `pending: true` (from the file's iCloud download
  status), and their download is started. The search index skips them until an `fs:events` entry says they
  arrived. Whether iOS 17 and later show them as `.<name>.icloud` stand-ins or as files without their data is
  checked on the device; both are handled.
- **Changes from other devices** are found by an `NSMetadataQuery` on the homebase while the app is open, and by
  a rescan by modification time when it returns to the foreground. Both send the existing `fs:events`.
- **Conflicts iCloud keeps** (`NSFileVersion` unresolved versions) and Syncthing's `*.sync-conflict-*` files are
  listed by a new optional `fs.conflicts()`. The Docket shows a notice and lets you keep one version or the other;
  the other version is removed only when you choose.

### Serving homebase files (`quire://app/vault/`)

- The same allow-list of types as desktop (`vaultType()`); everything else answers 403. Path checks as above.
- **Byte ranges** (206, and 416 when unsatisfiable) ported from `parseRange()` with the same tests, so lecture
  recordings seek. Files are read in pieces from a `FileHandle`, never whole into memory.
- A file not downloaded yet answers 404 and starts its download.

### Additions to `HostBridge` (all optional; desktop unchanged)

`HostEntry.pending?: true`; `fs.conflicts?()`; the `conflict` error code; `formFactor?` (PLAN §2.5). The Electron
host gets no-op versions in the same commit, per PLAN §0 rule 2.

### Tests

XCTests mirroring `packages/app/test/vault-files.test.ts`: escapes (`..`, encoded, absolute, NUL, symlinks
out), hidden files, atomic writes (no temporary file left; parent folders made), rename and copy, refusing the
root, Range answers, conflict detection, a bookmark round trip.

**What the folder picker work settled (Phase 1):**

- **`vault.path` is where the folder is, in words** ("iCloud Drive/Law/Torts", "On My iPad/Obiterism/Obiterism
  example"), because the start screen and the switcher show it. It is also the key of the folder's bookmark, so
  the page still never sees a real path.
- **A new Generic homebase's panels come from the page.** `genericPanels()` lives in the renderer, so the iOS
  bridge sends it as JSON with `app:chooseVault`; native checks it is JSON, under 1 MB, and writes
  `.quire/panels.json` only if the folder has none (as `applyHomebaseLayout()` on desktop).
- **The app's Documents folder shows in Files** (`UIFileSharingEnabled`, `LSSupportsOpeningDocumentsInPlace`),
  so the example homebase can be seen and backed up there. This was a Phase 4 item, brought forward.

**What change watching and the conflict guard settled (Phase 1):**

- **Watching is one rescan with several triggers.** Every signal leads to the same comparison of each file's
  type, size and modification time with the last scan: a file presenter on the folder (iCloud and Files
  coordinate their changes), an `NSMetadataQuery` in the scope for documents outside the app's container, coming
  back to the foreground, and a rescan every 20 seconds while the app is open, in case a change comes with no
  signal. Folders are reported only when they appear or go. Whether the metadata query sees a folder picked from
  iCloud Drive is to be checked on a device; the other triggers do not depend on it.
- **Desktop's rule for unsaved typing does not hold on a host that guards conflicts.** On desktop, a change on
  disk while you have unsaved edits is overwritten by your next save ("typing since the last save wins"). On iOS
  that would bypass the guard, because reloading the note tells native it has seen the new version. So when
  `fs.guardsConflicts` is set, the editor keeps both versions at that moment too. Desktop is unchanged, and a smoke
  check says so.
- **A locked note's conflict copy is locked too** (`VaultCrypt.onCopy`), so your version is never written out
  unencrypted.

**What iCloud downloads settled (Phase 1):**

- **Both kinds of placeholder are handled.** A hidden stand-in (`.Name.md.icloud`) is listed as the file it is
  for; a file that is there without its contents is found by its iCloud download status. Both are `pending`.
- **Only notes download by themselves.** The design said every pending file starts downloading. Notes do, as soon
  as the homebase is listed; pictures, PDFs and recordings download when they are opened (or shown), so a homebase
  with gigabytes of lecture recordings does not fill the device. Until it arrives, such a file answers 404 from
  `quire://app/vault/`.
- **Reading waits.** Opening a note that is still downloading waits up to a minute, then says it is still on its
  way. The search and link index know pending notes by name only, and take them in when the watcher reports them
  (an arrival counts as a change even when the file's time is the same).

**What versions from other devices settled (Phase 1):**

- **Three choices, not two.** The design offered keeping one version or the other. *Keep both* is added: the other
  version is saved beside the note as a conflict copy (the same name as the guard's copies), so choosing never
  has to lose anything. The version not kept is removed only when you choose.
- **Where they show:** a notice when one appears, and *Versions from other devices* at the top of the Homebase
  panel while any are there. A row opens Compare (both texts side by side); its actions settle it directly.
- **How they are found:** iCloud's unresolved `NSFileVersion`s, asked only for files whose "has unresolved
  conflicts" flag is set, and Syncthing's `.sync-conflict-` files beside their note. An id names the note and the
  version; native finds the version again from it, through the usual path checks, and refuses anything else.
  *Changed after the owner's test:* the version was named by its saved time, which failed when several conflicts
  on one note were left unsettled (older ones could not be settled). It is now a token native keeps for iCloud's
  own `persistentIdentifier` of the version, stable while it is listed; a version whose contents are not on the
  device says so. Settings in `.quire/` are not listed (they stay last-write-wins).
- **Tested:** Syncthing completely in XCTests; for iCloud, refusing bad ids, since the simulator cannot make
  conflict versions. The first real iCloud conflict is part of the Phase 1 exit check.

**What streaming recordings settled (Phase 1):**

- **`vault/` answers as desktop's `serveVaultFile()`**: 200 with `Accept-Ranges`, 206 with `Content-Range` for a
  byte range, 416 for one wholly outside the file, and headers only for HEAD. `parseRange()` is ported with the
  same cases as `vault-files.test.ts`.
- **The sandboxing `Content-Security-Policy` desktop sends with homebase files is sent on iOS too.** Phase 0 left it
  out; a picture or PDF can never run as a page.
- **Files are sent in pieces of 512 KB** from a `FileHandle`, inside one coordinated read, and sending stops as
  soon as WebKit cancels the request (it cancels often while seeking).

**The per-device pane layout (Phase 1)** is as PLAN §2.6 says: `layoutFiles()` in `workspace.ts` gives the file to
save and the files to read in order (`workspace.ipad.json`, then `workspace.json`). `HostBridge.formFactor` came in
with it; the `Platform` flags that follow from it are a separate task. Checked on the iPad simulator: the
desktop's `workspace.json` is read once and left unchanged.

**The iPhone and iPad flags (Phase 1)** follow PLAN §2.5: `applyHostPlatform()` sets `Platform`'s device flags from
the host as the page starts (on iOS also `isMacOS` and `isSafari`), and `layoutMode()` with `body.is-compact` (below
700 CSS pixels) and `body.is-touch` (`pointer: coarse`) are kept current by `layout-mode.ts`. A narrow desktop
window is compact too, since the layout follows the window; no style uses it yet beyond Compare's columns.
Checked on the simulators: the iPhone 17 (402 px) is a phone, compact and touch; the iPad Pro 11-inch in portrait
(834 px) is a tablet, regular and touch.

**Plugins, assets and the audit (Phase 1):**

- **Desktop-only plugins** (`isDesktopOnly: true`) are not loaded on iPhone and iPad (`cannotRunHere()`); the plugin's
  settings say "Only for the desktop app" instead of a failure notice at every start. Both built-in plugins run
  everywhere.
- **Show in folder** opens the Files app at the folder (a note's own folder for a note) through its
  `shareddocuments://` address. It is the one place the app hands a URL to another app; the view controller opens
  only that scheme, and the audit allows only that call. Dictionaries, notices, PDF assets and fonts already came
  from the bundle.
- **The audit's Swift rules are tested**: `scripts/offline-audit-fixtures/ios` is a planted shell that breaks each
  rule once (network APIs, a web address, opening a URL, ATS exceptions, a Swift package, a Podfile), and every
  rule must fire on it; `Quiet.swift` holds allowed code that must not set any off. The audit fails otherwise.

## 6. Leaving the screen is not quitting (Phase 1; the plan was wrong)

PLAN's lifecycle task said `onBeforeQuit` should run when the scene resigns active or goes to the background, and
Phase 0 already sent `app:before-quit` on going to the background. But the page's quit handler does more than save:
it unloads every plugin, because on desktop the window is about to close. On iOS the app usually comes back, and
would then run without AGLC4 or Tasks until it was restarted.

- **`app.onBackground(cb)`**, new and optional on `HostBridge`: the app is leaving the screen but may come back.
  The page saves open notes and closes nothing. iOS sends `app:background` when the scene resigns active (Control
  Centre, the app switcher) and when it enters the background, and waits for the save in a background task.
- **`app:before-quit`** is sent only when the scene disconnects, which iOS seldom announces; the background save
  has already happened by then.
- `app:system-lock` still goes with entering the background (locking, when it is turned on). Desktop is unchanged.

## 7. The smoke checks run in the simulator (Phase 1)

- **The same checks, on the iOS host.** `SmokeTests` (XCTest) opens a `PageViewController` in smoke mode in an
  iPad-sized window (1194 × 834, told it is a tablet) on a throwaway copy of the desktop smoke test's homebase
  ("Obiterism demo") with throwaway settings (`SmokeRun`), so a run never touches the person's homebases, recent
  list or settings. It requires every check to pass, no console errors, no refused navigations, and no note text
  in any log.
- **The split is by what a check needs.** A check that tests a host feature returns `{ skip: reason }` when the host
  lacks it, and is reported as skipped (never a failure). On iOS three are skipped: Export to PDF (no
  `printToPdf` yet), the installed-fonts list (iOS offers only the shipped fonts), and desktop's
  typing-wins rule (iOS guards conflicts). Desktop skips none. The layout check now compares the device flags with
  the host's form factor.
- **What the first runs found and fixed:** table cells dispatched a selection change inside an editor update when
  refocused after a redraw (WebKit runs `focusin` at once: an error on every table edit); AGLC4's history warned
  when a note was deleted while its version was taken (also on desktop); the smoke test deleted a note before its
  tab had closed; it compared saved settings as JSON text, which depends on key order (native keeps settings in an
  unordered map); and a scroll check allowed 1px of rounding, where WebKit needs 2.
- **Console errors in the relay** now carry the error's name and message: WebKit's `stack` has neither.

## 8. The iPhone before the iPad (2026-11-27)

The plan assumed the iPad would be the main study device, with the iPhone as a companion. The owner's devices
are, in order, macOS, then the iPhone, with the iPad a distant third. So:

- **Phase 2 is now the iPhone**, and it is more than a companion: reading, search, capture, tasks and citation
  checks, and comfortable for real writing (the toolbar above the keyboard, footnotes and AGLC4 citing, and
  exports with the share sheet). Tiling, the hotkey editor, vim mode, custom-panel editing and the AGLC4 page
  preview stay hidden on a narrow window.
- **Items the iPad also needs are done with the iPhone**, once: export and Share, Export to PDF, the PDF viewer,
  long-press menus, the settings to hide.
- **Phase 3 is the iPad, later and trimmed**: pointer and keyboard commands (⌘. as Escape among them),
  multitasking, Docket dragging, the AGLC4 page preview and its fidelity tests, waiting until the owner asks.

**Found on the iPhone before Phase 2:** the page scrolled sideways and the first-run hint's × was off the screen
(the hint was one line wider than the screen). Fixed: on a narrow window the hint wraps within the screen and the
status bar scrolls within itself.

## 9. The Docket at the bottom on the iPhone (2026-11-27)

The plan had the Docket pull down from the top. On the iPhone its handle sat just under the Dynamic Island, about
20 px tall: the owner kept missing it and opening the app playing music instead. The owner chose the bottom:

- **A full-width Docket button at the bottom** (48 px, plus the home indicator's height), in reach of a thumb; the
  top handle shows only on wider windows. The Docket rises as a sheet from there, with a grab bar; a swipe down on
  its top, or Escape, closes it. Its keyboard hints, drag-to-resize edge and pin button are hidden.
- **Above the keyboard:** WebKit covers the page with the keyboard rather than resizing it, so `visualViewport`
  sets `--keyboard-inset` and `--visible-height`, and the sheet stands on the keyboard. To try on the device.
- **Safe areas came with it** (a Phase 2 task, brought forward): the button was drawn behind the home indicator,
  because the web view added its own inset, which the page cannot see. The iOS page now declares
  `viewport-fit=cover`, the web view adds no inset (`contentInsetAdjustmentBehavior = .never`), and the page pads
  itself with `env(safe-area-inset-*)`, which is 0 on desktop.

## 10. The toolbar above the keyboard (Phase 2)

- **Each button runs a command**, as the plan says; the missing ones were added and are in the Docket anywhere:
  `editor:toggle-task` (none → open → done → open), `editor:cycle-heading` (none → # → ## → ### → none),
  `editor:undo`, `editor:redo`, `editor:slash-menu` (types a "/", which opens the slash menu). Footnote and cite
  are AGLC4's commands, and their buttons are left out while AGLC4 is turned off.
- **The keyboard is measured once, in `layout-mode.ts`** (moved from the Docket sheet): `--keyboard-inset`,
  `--visible-height` and `body.has-keyboard`. On a touch screen the app shrinks to what the keyboard leaves visible,
  so the editor keeps the cursor in view itself and iOS has no need to slide the page up (a slide it made anyway is
  undone). Smoke checks report a keyboard through the same `applyKeyboard()`, since a test cannot bring one up.
- **The toolbar takes the status bar's place** while a note is edited with the keyboard up, and the Docket button
  goes. Its buttons do not take focus (pointer and mouse down are cancelled), so the keyboard stays.
- To try on the device: the keyboard's real height, the toolbar on it, and the Docket sheet with the keyboard up.

## 11. A touch screen's density is its own (Phase 2)

The plan said a touch screen defaults to "spacious" when no density has been saved. But app settings live in the
homebase (`.quire/app.json`), shared with the Mac through iCloud, and every change writes the whole file, so a
homebase used on a Mac always has a density saved, and the phone would never get its default. A touch screen
(`pointer: coarse`) therefore reads and writes `touchDensity` instead, spacious until chosen; a computer keeps
`density`. The Density setting edits whichever this screen uses (`app.densityKey()`).

Left out of the compact layout as well as tiling (`COMPACT_HIDDEN` in `compact.ts`, through
`app.commands.hidden`, which plugins' commands go through too): arranging and making Docket panels, and AGLC4's
page preview. The Hotkeys page (`SettingTab.shown()`), Vim key bindings, the Docket's peek/pinned mode and, on a
touch phone, hover preview are not shown while compact; the Window section and the developer-tools note are not
shown on iPhone and iPad at all.

## 12. Docketeer becomes Caselore (2026-11-28)

The name Docketeer is already taken by a Docker tool, so the owner chose **Caselore**. Names checked first and
turned down because they were taken: Obiter (an AGLC4 add-in for Word), Ibid (a Mac and iPhone workspace, and a
citation manager), Docketry (legal document software), Casewright (litigation support), Docketbook (an
Australian company with an app of that name), Folio and Marginalia (notes apps).

- **Everything a user sees says Caselore**, as in §1: the window, the installers (`Caselore-<version>-…`, the
  `caselore` package and executable), app id and bundle id `io.github.blursedperf.caselore`, the example
  homebase ("Caselore example"), the iOS project (`packages/ios/Caselore/`, `Caselore.xcodeproj`,
  `CaseloreTests/`) and the docs.
- **The internal names in §1 still say quire**, for the same reasons.
- **Settings and the example come across** from Docketeer (and from Quire), as described under §1.
- **On iOS, the new bundle id makes it a new app**: a build installed before the rename stays on the device as
  Docketeer, with its own list of homebases. The homebases themselves (folders in iCloud Drive or On My
  iPhone) are untouched; choose them again in Caselore.
- **The GitHub repository is `blursedperf/caselore`** and the website is at `blursedperf.github.io/caselore/`
  (renamed by the owner the same day; GitHub redirects the old repository address, but not the old website
  address).
- **Releases up to 0.25.4 are called Docketeer**; the first one called Caselore is the next.

## 13. Caselore becomes Obiterism (2026-11-29)

The name Caselore is already used by a phone case shop, so the owner chose **Obiterism**: an *obiter* remark
(something said in passing), as in "witticism". Names looked at and turned down: Dictum (a medical notes app and
a legal-tech start-up), Headnote (notes software for lawyers), Proviso, Writ and Seriatim (apps of those names),
Orbiters (space apps), Obiterist (sounds like "obituarist"), Docketism, Decidendi and Obiteresque. Obiter itself
was turned down earlier (§12).

- **Everything a user sees says Obiterism**, as in §1: the window, the installers (`Obiterism-<version>-…`, the
  `obiterism` package and executable), app id and bundle id `io.github.blursedperf.obiterism`, the example
  homebase ("Obiterism example"), the iOS project (`packages/ios/Obiterism/`, `Obiterism.xcodeproj`,
  `ObiterismTests/`) and the docs.
- **The internal names in §1 still say quire.**
- **Settings and the example come across** from Caselore (then Docketeer, then Quire), as described under §1.
  No release was ever called Caselore, so this only matters for builds made from source.
- **On iOS the new bundle id makes it a new app**, as in §12.
- **The GitHub repository is `blursedperf/obiterism`** (renamed by the owner on 2026-11-29) and the website is at
  `blursedperf.github.io/obiterism/`. GitHub redirects the old repository addresses, but not the old website's, so
  every link to the website uses the new address.
- **Releases up to 0.25.4 are called Docketeer**; the first one called Obiterism is the next.

## Export compliance (encryption), 2026-11-29

The owner declared in App Store Connect that Obiterism uses **standard encryption algorithms, in addition to Apple's
operating system's**: locked notes use AES-256-GCM and PBKDF2 through Web Crypto (WebKit, Apple's), and the bundled
pdf.js has its own standard RC4 and AES code, used only to open encrypted PDFs. Nothing is proprietary.

`Info.plist` does **not** carry `ITSAppUsesNonExemptEncryption`: declaring YES there makes App Store Connect refuse
an upload without an export compliance code (`ITSEncryptionExportComplianceCode`), which only exists once export
documentation has been uploaded and approved. Until then, App Store Connect asks the encryption question for each
build and the owner answers it there (as for build 1). If a code is issued, add both keys to `Info.plist`.


## The build number changes with every version, 2026-12-01

The iCloud folder (*iCloud Drive › Obiterism*) stayed hidden: in Files and Finder the homebases were only reachable
under `~/Library/Mobile Documents/iCloud~io~github~blursedperf~obiterism`. iCloud reads an app's
`NSUbiquitousContainers` settings (the folder is public, named Obiterism, shown with the app's icon) only when its
build number (`CFBundleVersion`) changes, and the project's had been 1 since Phase 0, before those settings were added.
`scripts/set-version.mjs` now sets `CURRENT_PROJECT_VERSION` for every version, always higher: major × 1,000,000 +
minor × 10,000 + patch × 100, plus 99 for a release or the beta's number for a beta (0.26.9 → 260999,
0.27.0-beta.2 → 270002). It works while minor and patch stay under 100 and betas under 99.
