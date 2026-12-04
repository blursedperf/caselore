# Obiterism

**[Website and guide](https://blursedperf.github.io/obiterism/)** ·
**[Download](https://blursedperf.github.io/obiterism/download)** ·
[Getting started](https://blursedperf.github.io/obiterism/guide/getting-started) ·
[Privacy](https://blursedperf.github.io/obiterism/privacy) ·
[Support](https://blursedperf.github.io/obiterism/support)

> **Beta**: stable enough for daily use, with new features and fixes arriving often. Keep a backup of your notes, as
> with any app, and please [report problems](../../issues).

> [!IMPORTANT]
> **Using iCloud Drive for your homebase?** Set your homebase folder to **Keep Downloaded** on **every device** so
> iCloud never offloads your notes or settings to the cloud:
> - **macOS (Finder):** right-click your homebase folder → **Keep Downloaded**
> - **iPhone & iPad (Files app):** long-press your homebase folder → **Keep Downloaded**
>
> See the [iCloud Drive guide](https://blursedperf.github.io/obiterism/guide/homebases#your-notes-on-your-mac-and-iphone-icloud-drive) for details.

Obiterism is free and open source. If it helps you, you can [buy me a coffee](https://buymeacoffee.com/lawfair) or
support it on [Patreon](https://patreon.com/Blursedperf).

A Markdown notes app for law students that runs **entirely offline**: notes are plain
`.md` files in a folder of your own (a **homebase**), and the app cannot reach the network. Every request is blocked
by the app itself, whatever a plugin tries. Free for macOS, Windows and Linux.

![Obiterism: an essay with AGLC4 footnotes, and its printed pages beside it](test/visual/linux/01-main-crisp-light.png)

I'm always on my laptop, where sidebars take up too much room, and I wanted a keyboard-first notes app
that lets me barely take my hands off the keyboard while creating and placing notes, editing and searching.
Everything is reached through **the Docket**, a tray that drops from the top of the window (**⌘D** on macOS,
**Ctrl+P** on Windows, **Super+D** on Linux): search across notes, commands, and panels for authorities, the outline, subjects and topics,
citations, the homebase and the layout. Panels can be hidden, reordered and built from commands, file trees, note
lists and sections. Notes tile into panes from the keyboard.

## What is in it

- **The Docket**: search, commands and panels in one tray, with prefixes (`>` commands, `+` new note, `@`
  authorities, `~` outlines, `?` every shortcut). [Guide](https://blursedperf.github.io/obiterism/guide/docket)
- **Writing**: live preview, a `/` menu with case brief and IRAC scaffolds, properties, templates, offline spelling
  with legal terms, PDFs with page quotes, lecture recordings with timestamps, export to PDF.
- **Locking**: lock a note or a whole subject and it is encrypted on disk.
  [Guide](https://blursedperf.github.io/obiterism/guide/locking)
- **Homebases**: a *Legal* or *Generic* starting layout, or a template saved from one of your own.

Five plugins ship built in:

| Plugin | What it does |
|---|---|
| **AGLC4 Citations** (`plugins/aglc4`) | Footnotes to the *Australian Guide to Legal Citation*, checked as you write; Word, HTML and PDF export with a bibliography; version history |
| **Bluebook Citations** (`plugins/bluebook`) | US *Bluebook* (21st ed.) citations, Whitepages and Bluepages: checks and fixes as you write, a Table of Authorities, a paginated US Letter preview, and Word, HTML and PDF export. Off until you turn it on in Settings → Plugins |
| **Task Docket** (`plugins/task-docket`) | Every task in the homebase in a Tasks panel in the Docket, by when it is due |
| **Whole-Tree Search** (`plugins/whole-tree-search`) | `~` in the Docket finds words in your outlines, each match with the heading above it, its parents and what is nested under it |
| **Pomodoro Flashcards** (`plugins/pomodoro-flashcards`) | Flashcards written in your notes and case briefs, studied with spaced repetition beside a focus timer, with a Study panel in the Docket |

To look around first, choose *Try the example homebase* on the welcome screen (or *Switch homebase* → *Open the
example homebase*): sample law notes with a case brief, a lecture recording and a reading, copied into "Obiterism
example" in your Documents. Its source is in [packages/app/example](packages/app/example).

The [website](https://blursedperf.github.io/obiterism/) has the full user guide. For the design: [PLAN.md](PLAN.md)
(the architecture, the plugin API and the roadmap) and [docs/docket](docs/docket) (the Docket's design, its panels
and every shortcut).

## Install

[Download](https://blursedperf.github.io/obiterism/download) from the website, or from the [releases](../../releases):
a `.dmg` for macOS (Apple Silicon or Intel), an installer (`.exe`) for Windows 10 and 11 (x64 or ARM), an AppImage for any Linux, a `.pacman` package for Arch/Omarchy or a
`.deb` for Debian/Ubuntu. The macOS app is signed and notarised by Apple
(from 0.26.4), so it opens without a warning. The Windows installer isn't code-signed yet: if SmartScreen
warns, choose **More info**, then **Run anyway**. iPhone and iPad are in testing (see below).

## iPhone and iPad

The iPhone app is in testing on **TestFlight**, which only invited testers can install. It is coming to the App
Store. It needs iOS 17 or later. The iPhone and iPad run the same app as the Mac, so a homebase opens the same way on
each.

- **Your homebase:** *Create a new homebase* on the welcome screen makes it in **iCloud Drive › Obiterism**. Every
  iPhone, iPad and Mac signed in to the same iCloud lists it there. *Choose Another Folder…* opens any folder in
  Files instead. iCloud does the syncing; Obiterism itself still never goes online. Set the homebase folder to
  **Keep Downloaded** (above) on every device.
- **Made for touch:** the Docket rises from the bottom of the screen; a row of buttons sits above the keyboard; touch
  and hold opens the menus a right-click opens on a computer; exports (Word, HTML, PDF, Markdown) can be passed on
  with *Share…*; PDFs zoom with a pinch. A touch screen keeps its own Density (*Spacious* to start).
- **Left on the computer:** splitting panes, arranging and making Docket panels, AGLC4's page preview, the Hotkeys
  page and Vim key bindings.
- **Locking:** leaving the app locks it, when locking is on (Settings → Security).
- **iPad:** it runs with the same features as the iPhone. Pointer, hardware keyboard and Split View support comes
  later.

The app is a Swift shell around the same page as the desktop app, in [packages/ios](packages/ios). Building it needs
macOS with Xcode; `npm run test:xcode -w @obiterism/ios` runs its checks in the simulator. The plan and its state are
in [docs/mobile/PLAN.md](docs/mobile/PLAN.md).

## Run from source

```bash
npm install
npm start            # build and open Obiterism (choose a folder as a homebase)
```

Pass `--homebase=/path/to/folder` after `npm start --` to open a folder directly.

## Develop

To work on a change and try it without publishing anything (from source, test installers of a branch, betas), see
[docs/DEVELOPING.md](docs/DEVELOPING.md).

```bash
npm run build        # plugins, then the app (packages/app/dist)
npm test             # typecheck, CSS token lint, unit tests (API, app, every plugin), build, offline audit
npm run smoke        # boot the app offscreen on a throwaway homebase and drive it end to end
npm run shots        # screenshots of every surface in several palettes, densities and icon sets
npm run shots:diff -- <dir>   # compare them with test/visual/<platform>/ (--update to accept)
npm run audit        # offline audit only
npm run dist         # installers for this OS in packages/app/release
```

Releases are built by `.github/workflows/release.yml` when a `v*` tag is pushed: tests and the smoke
test first, then packages on Linux x64, Linux arm64, macOS and Windows, then a GitHub release with checksums and
build attestations.

`npm run smoke` prints a JSON report of its end-to-end checks (editing, links, the Docket and its panels, tiling,
locking, every built-in plugin, export, settings, and that requests from both the page and the main process are
refused) and saves a screenshot. Set `OBITERISM_SMOKE_OUT` to choose where.

The website is in `site/` (VitePress, with its own `package.json`): `cd site && npm install && npm run dev`. The Site
workflow publishes it to GitHub Pages on every release tag, so its download links and screenshots match the release.

| Path | What |
|---|---|
| `packages/api` | `@obiterism/api`: the plugin API (vault, metadata, workspace, editor, UI) — the app's renderer runtime |
| `packages/app` | Electron shell: `src/main` (main process, preload), `src/renderer` (core UI, theme, smoke test) |
| `plugins/aglc4` | AGLC4 Citations |
| `plugins/bluebook` | Bluebook Citations |
| `plugins/task-docket` | Task Docket: the Tasks panel |
| `plugins/whole-tree-search` | Whole-Tree Search: `~` in the Docket searches outlines |
| `plugins/pomodoro-flashcards` | Pomodoro Flashcards: flashcards, spaced repetition, a focus timer and the Study panel |
| `packages/ios` | the iPhone and iPad app (a Swift shell around the same page), in testing |
| `site` | the website: user guide and downloads |
| `scripts/offline-audit.mjs` | fails the build if anything shipped could reach the network or run generated code |

## Themes

Settings → Appearance has 16 palettes (from DoomEsque), an accent colour, fonts, density and the icon
set (Phosphor by default). Themes and CSS snippets are files in `<homebase>/.obiterism/`; see
[docs/theming.md](docs/theming.md) and the [Appearance guide](https://blursedperf.github.io/obiterism/guide/appearance). Design notes: [icon sets](docs/design/icons.md),
[polish plan](docs/design/polish-plan.md).

## Writing a plugin

A plugin is a folder in `<homebase>/.obiterism/plugins/<id>/` with `manifest.json`, `main.js` and optionally
`styles.css`. `main.js` is an **ES module** whose default export extends `Plugin`:

```ts
import { Notice, Plugin } from '@obiterism/api';

export default class Hello extends Plugin {
	async onload() {
		this.addCommand({ id: 'hello', name: 'Say hello', callback: () => new Notice('Hello') });
	}
}
```

Bundle with esbuild (`format: 'esm'`), marking `@obiterism/api`, `@codemirror/*` and `@lezer/*` external
(plugins built against the old name, `@quire/api`, still load):
the app supplies its own instances at run time through an import map. `plugins/aglc4/esbuild.config.mjs`
is a working example. Obiterism calls the folder of notes a *homebase*; in the API it is `app.vault`, with
`app.homebase` as an alias. More on the
website: [Writing plugins](https://blursedperf.github.io/obiterism/plugins).
