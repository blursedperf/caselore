# Changelog

## Unreleased

- **Windows: the arrow keys keep their place in the Docket.** With the mouse resting over the Docket, moving down
  a list with the arrow keys could jump the selection back to the row under the mouse, as the list scrolled under
  it. Lists now follow the mouse only when it moves; the same goes for the editor's suggestions, the command
  palette and suggestions in dialogs.
- **Windows: crisper note text.** Notes are now in Segoe UI on Windows, which Windows draws crisply; Inter, the
  default elsewhere, looked thin and uneven there. To keep Inter, choose it in Settings → Appearance → Text font (a
  font you had already chosen is kept).
- **Windows: a bigger icon.** The icon now fills its square on Windows, with a larger seal, so it reads in the
  taskbar and the Start menu.

## v0.30.0

- **Obiterism for Windows.** An installer for Windows 10 and 11, on most PCs (x64) and on ARM, from the
  [download page](https://blursedperf.github.io/obiterism/download) and the release. It installs for your Windows
  account, with no administrator needed, and adds Obiterism to the Start menu. The Docket is **Ctrl+P** on Windows
  (Win+D belongs to Windows), an AGLC4 footnote is **Win+Alt+F**, and other shortcuts use **Ctrl** where a Mac uses
  ⌘. The installer isn't code-signed yet, so the first time Windows may say it protected your PC: choose **More
  info**, then **Run anyway**.
- **iPhone and iPad, in testing.** The iPhone app is on TestFlight for invited testers, and is coming to the App
  Store; it needs iOS 17 or later. It opens the same homebases as your Mac, through *iCloud Drive › Obiterism*, and
  Obiterism itself still never goes online. The README has a new *iPhone and iPad* section: how to get it, choosing a
  homebase, what is made for touch and what stays on the computer.
- **The README uses the app's current names**: `@obiterism/api` and `<homebase>/.obiterism/` for themes, snippets
  and plugins, and it lists the Bluebook Citations plugin. For plugins: `@quire/api` still loads.

## v0.29.2

- **Redesigned wax-seal app icon.** Replaced the glossy red-on-tan seal with a crisp matte-satin vermilion charter seal featuring twin crimson ribbons and a high-contrast warm-gold serif **O** on clean cotton-ivory envelope paper so the icon stays sharp and unmistakable from 24 px to 1024 px across macOS, Linux, iOS, and the website.

## v0.29.1

- **Obsidian-style Live Preview tables & boundary caret fixes.**
  - **Crisp multi-line table headings & inline styles:** Removed the spurious trailing newline after `<br>` in rendered inline Markdown so multi-line headings and cells with `<br>` no longer double-space, tightened `th` line height to match headings, and styled bold, italics, inline code, links, highlights and strikethrough consistently inside Live Preview table cells.
  - **Clean caret interaction above & below tables:** Moving above a table at the very top of a note (via `↑` from the header, `←` from the top-left cell, `Enter`/`↓` from the inline title, or clicking the gap above the table) now keeps a crisp single-line caret above the table instead of trapping focus inside cell 1—pressing **Return** pushes the table down a line, and typing creates a new line above it without corrupting `|` syntax. `Backspace` directly below a table and `Delete` directly above it no longer merge prose into table pipes, `↑`/`↓` into a table preserve column position, and clicking empty padding around a table places the caret cleanly above or below it.
  - **Row & column drag handles and link/paste parity:** Hovering or editing a table reveals quiet Obsidian-style row (`⋮`) and column (`⋯`) grip handles outside the table border—click or right-click to select the whole row or column, or drag to reorder with a live drop indicator. Plain-clicking links in unfocused cells opens them directly (⌘/Ctrl+click for a new tab), pasting a Markdown table fills cells cleanly, and single-line pastes strip stray trailing newlines.
- **Tab-switching & interface polish.** Fixed the dark flash on the breadcrumb header bar when switching tabs, kept the active tab selected when closing a background tab, prevented full-width row/tab buttons from scaling down on press, kept focus rings off checkboxes/sliders, fixed the first-run Docket hint position, layered suggestion/hover popovers cleanly under peek Docket, kept keyboard-focused tab close buttons visible, stopped mouse hover from unexpectedly scrolling Docket results, eliminated drag-over flicker on folder rows, and returned focus cleanly after search result context menus.

## v0.29.0

- **Built-in Bluebook Citations plugin (21st ed.).** Enable **Bluebook Citations** in **Settings → Plugins** for full US legal citation authoring offline:
  - **Whitepages & Bluepages rule sets:** Switch globally or per-note (`bluebook-mode: whitepages | bluepages`) between academic/law review rules (roman full case names in footnotes, italicised short forms, Large & Small Caps) and practitioner court-filing/memorandum rules (italicised or underlined case names and signals, inline citation checking, and court-document citations).
  - **Live checking, auto-fixes & suggestions:** Underlines and one-click fixes for `v.`, `2d`/`3d` ordinals (`T16`), `*Id.*` (replacing `Ibid.` and removing commas), `supra` restrictions (`R 4.2`), reporter/court spacing (`R 6.1(a)`), `§`/`¶` spacing (`R 6.2(c)`), two-digit page spans (`R 3.2(a)`), Table `T6` case-name abbreviations, Table `T12` months, introductory signals, next-element suggestions, footnote tidying with `supra`/`infra` remapping, and automatic US **Table of Authorities**.
  - **Paginated preview & Word / HTML / PDF export:** Live US Letter (8.5 × 11 in, 1 in margins) and A4 paginated preview with Whitepages Small Caps and footnote carry-over, plus Word (`.docx`) export with real Word footnotes, 0.5-inch block quotes, Bluebook `I. / A. / 1. / a.` headings, optional Table of Authorities, overwrite protection, HTML/PDF export, and `.docx` import.

## v0.28.0

- **Table density setting.** Choose **Compact**, **Comfortable**, or **Spacious** under **Settings → Appearance → Type and spacing → Table density** to adjust cell padding, row height, line height and type scale in both Live Preview and Reading View tables.

## v0.27.3

- **Cleaner, simpler Markdown tables.**
  - **Refined table styling:** Rounded 1px outer borders with quiet inner hairlines in both Live Preview and Reading View, removed the dash in empty cells, replaced stacked hover tints and noisy selection borders with subtle single-layer washes, and inset the focused cell's accent ring by 1px so the outer grey border stays crisp.
  - **Removed the floating table toolbar:** Table actions stay cleanly in the right-click menu, command palette, `+` edge buttons and keyboard shortcuts, with no extra chrome above tables.
  - **Fixed trailing spaces while typing in cells:** Pressing Space at the end of a cell no longer redraws the table or strips the space.

## v0.27.2

- **Intuitive, smoother Markdown tables.**
  - **Floating table toolbar:** Editing or selecting a table shows a compact bar above it with one-click controls to align columns, move rows up/down (`Alt+↑/↓`), move columns left/right (`Alt+←/→`), sort a column naturally (`A→Z` / `Z→A`), duplicate a row, or delete rows and columns (also added to the right-click menu and command palette).
  - **Cell editing fixes:** Column alignment now updates visibly in Live Preview immediately; `/table` focuses and selects `Column 1` right inside the table; `⌘B`, `⌘I`, `⌘⇧H`, `⌘⇧X`, ``⌘` `` and mobile toolbar buttons format the selected text inside cells cleanly; `Shift+Enter` inserts `<br>` line breaks rendered in both Live Preview and Reading View; `↑`/`↓` navigate within wrapped/multi-line cells before crossing rows; clicking `+` focuses the new row or column automatically and stays visible on touch screens; pressing `Enter` on an empty trailing row cleans it up and exits below the table; and tables inside fenced code blocks or frontmatter are left untouched.
  - **Custom table sizes:** Type `/table 4x5` or `/table 4 3` in the slash menu to insert any grid size on the fly.
- **Docket panel-tab arrow navigation.** After clicking a panel tab with the mouse, `↑` now jumps up to the search input and `↓` moves down into the active panel or search results while `←`/`→` continue switching panels.

## v0.27.1

- **Polished interface across all 18 palettes.** Floating overlays (Docket in peek mode, menus, suggestions, hover
  previews, notices and the first-run hint) now have layered elevation shadows, softer hairline borders and subtle
  frosted depth; scrollbars are slimmer and theme-tinted; toggle switches, keycaps, buttons, code blocks, tables,
  frontmatter cards, empty states and welcome cards are sharper; and every animation and transition now respects
  *Reduce motion*. Fixed a hover styling bug on red warning buttons.
- **Faster typing, navigation and startup.** Cached table ranges (with an instant fast path on prose lines), skipped
  frontmatter YAML re-parsing when the cursor moves in the body, debounced spellcheck authority scans while typing,
  pre-indexed command hotkeys for O(1) lookup, made Docket row selection O(1), and debounced PDF resize re-layouts.
  Production bundles are minified and no longer load the test harness at startup.
- **Reliability and memory cleanup.** Settings saves are now atomic and serialised; file-watcher timers and stale link
  entries are cleaned up on homebase switch and rename; sibling panes no longer flash on autosave; and `ResizeObserver`
  instances, hover references and off-screen PDF page canvases are released cleanly.
- **Stricter linting and cleaner codebase.** Enabled `noUnusedLocals` and `noUnusedParameters` across all workspaces,
  unified plugin `tsconfig.json` inheritance, removed unused code and dead CSS, and added `npm run lint`.

## v0.27.0

- **PDF Find, dark pages and pinpoint quoting.** Press Ctrl/⌘F in a PDF to search across pages, toggle dark/inverted
  page colours for night reading, and quote selections with paragraph breaks preserved and judgment `[para]` pinpoints
  detected (preferring the note open beside the PDF, plus **Quote with AGLC4 footnote** in the right-click menu).
  Unlocked PDFs and `.vtt` lecture transcripts are indexed in memory for full-text search.
- **Stronger locked-note privacy.** Locked notes stay completely out of Task Docket and `[[` link suggestions, conflict
  comparisons decrypt locked copies cleanly with line-level diff highlighting, folder locking warns about unencrypted
  attachments, PDF export warns before embedding a locked note, and AGLC4 skips version-history snapshots for encrypted
  notes.
- **Keyboard, mouse and accessibility parity throughout the app.** Modals trap Tab focus and use proper dialog/combobox
  ARIA; context menus support arrow/Home/End/Enter navigation and scroll cleanly in short windows; tabs, spines,
  settings sections and icon buttons work from the keyboard. In the Docket, click the prefix pill to pick a mode, filter
  `→` actions by typing, press `Shift+Enter` or `Mod/Alt/Shift+Click` on panel rows to insert links or open in splits,
  press `←` to collapse or jump to parent folders, use `Mod+1..9` while a pinned Docket is visible, and use the Cite
  panel's visible **Insert** / **Back** buttons.
- **Everyday writing, templates and plugin workflows.** `Ctrl/⌘N` now offers built-in law scaffolds (Case brief, Statute
  section, Principle, Lecture note, Exam issue) alongside your templates; added formatting hotkeys (`Mod+Enter` tasks,
  `Mod+Shift+H` highlight, `Alt+1..6` headings), frontmatter essay word-limit budgets (`words: 3000`), `#^block` embeds
  and scroll-to-block, `Tab` completion for `[[` and `/`, `.vtt` captions on audio players, and `Mod+Click` links inside
  live-preview tables. Footnotes and case-brief fields now insert before `## Bibliography`, and AGLC4 exports read from
  open editor buffers. Task Docket adds Subject grouping/filtering and "Active note" capture; Pomodoro Flashcards
  defaults decks from Subject folders and adds Undo rating (`Z`); Whole-Tree Search matches nested heading ancestry and
  inserts `[[Note#Heading]]`.
- **Mobile & touch polish.** The keyboard toolbar keeps its dismiss button pinned on the right edge; Settings and the
  Docket sheet clear safe areas and the on-screen keyboard cleanly; split and Docket resize handles use Pointer Events
  for iPad.
- **Complete Obiterism internal rename & performance.** Internal packages (`@obiterism/*`), protocol (`obiterism://`),
  theme tokens (`--ob-*`), and config folders (`.obiterism/`, `subjects.json`, `obiterism.json`) now use the Obiterism
  name (with automatic migration from legacy config/locks and backwards-compatible `--doom-*` / `@quire/api` shims).
  Live preview comments and AGLC4 analysis are cached across prose cursor moves, and quoted phrases support 1-character
  legal tokens such as `"s 5"`.
- **For plugins:** `@obiterism/api` is the canonical API package (`@quire/api` remains aliased), `apiVersion` is
  `0.27.0`, and `obiterism-note-v2` replaces `quire-note-v1` (legacy v1 locked notes are decrypted on open).

## v0.26.14

- **Nested lists indented with Tab export correctly.** In the AGLC4 page preview, Word and HTML exports, a list item
  nested with a tab lost its bullet and became plain text, a nested number showed as ". text", and a third level
  came out one level too shallow. They now keep their markers and levels, as items nested with spaces did.
- **Menus, dialogs and the Docket move smoothly.** Menus and dialogs fade in rather than appearing in a blink, and the
  Docket lifts away when it closes as it drops in when it opens. Buttons, menu items, Docket rows and status bar items
  ease between colours on hover; a row you move to with ↑/↓ still lights at once. None of this moves with *Reduce
  motion* on.
- **Tidier Docket lists.** A list that scrolls further fades at its foot, so a row cut short reads as "more below". A
  command's keyboard shortcut now follows its name rather than sitting at the far edge of the window. While the
  Docket shows search results or commands, the panel's tab is only outlined, since the list is not that panel.
- **A clearer status bar.** AGLC4's count shows errors and warnings each with its own icon and colour (and a tick when
  there are none), and the Pomodoro timer and cards due are spaced apart instead of joined by a dot.
- **Tabs in other panes match their page.** In a pane you are not working in, the shown tab takes the colour of the band
  under it, so tab and page still read as one sheet.

## v0.26.13

- **Tabs and panes move smoothly.** A closed tab's place closes up instead of the tabs after it jumping across, a new
  tab rises into place, and a tab dragged along its bar sends the others sliding to their new places. The tab being
  dragged dims, and the drop marker and highlighted area glide from place to place and fade in and out instead of
  flickering. The tab bar glides when you switch to a tab out of view or turn a mouse wheel over it, its faded ends
  ease in and out, and looseleaf tabs slide across when you pick a spine. Dragging the divider between panes follows
  the pointer without stutter, stays lit while you drag, and shows the right cursor for panes above and below each
  other; it lights up only when the pointer rests on it. Tabs ease between colours on hover. None of this moves with
  *Reduce motion* on.
- **The shown tab opens into its page.** A thin line ran under the shown tab, cutting it off from the page below; it
  is gone, so tab and page read as one sheet.

## v0.26.12

- **Tables highlight in your accent colour, and more clearly.** The row under the pointer is tinted in the accent with
  an accent edge on its first cell, in reading view and live preview alike, and a block of selected cells (drag
  across, Shift+click, Shift+arrows) is a stronger accent tint with a thin accent outline, instead of the faint
  text-selection blue. The cell being edited keeps its accent ring, the + buttons for a new row or column light up in
  the accent on hover, and highlights fade in briefly (not with *Reduce motion* on). On a touch screen a tapped row no
  longer stays lit.

## v0.26.11

- **More tabs than fit in a pane are easier to reach.** When a pane's tabs overflow its tab bar, the mouse wheel
  scrolls the bar, the tab you switch to always scrolls fully into view, and the ends of the bar fade where tabs are
  hidden. A **tab list** button (the down arrow beside *New tab*) appears then too: it lists every tab in the pane,
  with the shown one ticked, and picking one goes to it.
- For plugins: `WorkspaceTabs` has `revealTab(leaf)`, `updateOverflow()` and `showTabList(anchor)`.

## v0.26.10

- **Delete a whole table.** With every cell of a table selected (⌘A twice in a cell, or *Select the whole table* from its
  right-click menu), Delete or ⌘X takes the table out of the note; it used to empty the cells and leave the header row.
  The table's right-click menu has *Delete table*, and the command palette has *Table: delete this table*.
- **iPhone and iPad: the Obiterism folder shows in iCloud Drive.** It was hidden, so homebases in it could only be
  reached by the folder picker or the Library folder on a Mac; it now appears in Files and Finder as *iCloud Drive ›
  Obiterism*, with the app's icon, once this version has been opened on an iPhone or iPad. (Each version now has its
  own build number, which is when iCloud picks up the folder's settings.)
- For plugins: `TableOp` has `'delete-table'`.

## v0.26.9

- **Fixed: editing a long table no longer jumps the page.** Typing in, or clearing, a cell of a table that ran past the
  top of the window could scroll the note down by the table's height.

## v0.26.8

- **Select several table cells at once.** In a table in live preview, drag across cells, Shift+click, or hold Shift
  and use the arrow keys from the edge of a cell (⌘A twice selects the whole table). Delete clears the cells; copying
  gives them as tab-separated text, which spreadsheets and other tables paste as cells; pasting cells from a
  spreadsheet fills the selection from its top left corner, adding rows and columns when it runs past the table.
  Typing replaces the first cell, and Escape goes back to editing it.
- **A right-click menu for tables.** Right-click a cell, or a selection of cells, in live preview to cut, copy, paste or
  clear them; add rows and columns around them or delete theirs; align their columns left, centre or right; or select
  the whole table.
- For plugins: `tableCellsAt(view, element)` gives the cells a right-click in a table acts on.

## v0.26.7

- **Start a new note from a template.** The New note dialog (⌘N) has a *Template* menu when your templates folder has
  any: choose one and the note starts from it, its title, date and cursor filled in. *New note from template…* opens
  the same dialog with its template chosen.

## v0.26.6

- **Obiterism's own folder in iCloud Drive.** On iPhone and iPad, *Create a new homebase* asks for a name and makes it
  in *iCloud Drive › Obiterism*, with the app's icon in Files and Finder, so it is on your Mac and your other devices
  without choosing a folder (*Choose Another Folder…* is still there). Homebases in that folder are listed on every
  iPhone, iPad and Mac signed in to the same iCloud, and the Mac offers it first for a new homebase. iCloud does the
  syncing; Obiterism itself still never goes online. The welcome screen and the website say how it works.
- **iPhone: the welcome screen fits the screen.** Its three buttons ran off both sides of a phone; they now stand one
  above the other, full width, and the screen scrolls when there is more than fits. It says notes are kept on your
  device, not your computer.

## v0.26.5

- **Fixed: a tab moved to another pane is highlighted at once.** Tiling the active tab into a new pane (from the
  keyboard, its menu or a drag) left the highlight on the old pane until another tab was chosen.
- For contributors: run from source, Obiterism keeps its settings in a separate *Obiterism Dev* folder, never the
  installed app's. `docs/DEVELOPING.md` sets out how to try changes without publishing them: from source, test
  installers of a branch, and betas (a tag such as `v0.27.0-beta.1` makes a GitHub pre-release and leaves the website
  alone). `scripts/set-version.mjs` sets the version everywhere it is written.

## v0.26.4

- **The Mac app opens without a warning.** It is now signed with a Developer ID and notarised by Apple, so there is
  no "could not verify" message and no need for Open Anyway or Terminal. The download page says so.
- **Ways to support Obiterism**, which stays free: a Support page on the website, a link on the home page and in the
  README, and a Sponsor button on GitHub, through Buy Me a Coffee and Patreon. The app itself has no such links and
  still never goes online.

## v0.26.3

- **The wax seal in the icon is orange-red**, the same colour as the app's accent, on the Mac, Linux, the iPhone and
  the website.

## v0.26.2

- **Tidier colours with the orange-red accent.** Property names, the edge of the properties and of raw YAML, the
  settings sidebar's group titles, the homebase's name over the file tree, the welcome screen, quotations and
  embedded notes now take the accent instead of pink or violet. Hovering a link or a main button deepens its colour
  instead of turning it cyan. In the default palettes, plugins' blue is blue again: AGLC4's info notes and the
  flashcards' Easy rating and long break are no longer orange-red beside the warnings, errors and other ratings.
- For plugins and themes: a palette can set `color-blue` (and `color-blue-rgb`) apart from its accent.

## v0.26.1

- **Orange-red by default.** The default palettes, Crisp Light and Crisp Dark, use an orange-red accent instead of
  blue: links, the first heading, the active tab, selections, buttons and the status bar. The other palettes keep
  their colours, and an accent colour you have chosen still wins. Checkboxes now take the accent too.
- **Warm heading colours in the default palettes**: orange-red, amber, rose, orchid, sage and stone, each level its
  own. **Coloured headings** (Settings → Appearance) turns them off, for headings in the colour of the text.
- **The website in the same colours**, on a warm paper tint.
- For plugins and themes: a palette can set its own heading colours (`h1-color` … `h6-color`); the body has the class
  `plain-headings` when coloured headings are off.

## v0.26.0

- **A new app icon**: a red wax seal stamped with an O, on an envelope, on the Mac, Linux, the iPhone and the website.
- **Upgrading by hand is now safe and tells you what changed.** Download the new version and replace the old
  one, as before. The first time the new version opens, it keeps a copy of your settings from before (the newest
  five, in a *Backups* folder beside the settings) and shows *What's new* since the version you last used. Opening
  an older copy after a newer one says so and leaves the newer version's settings as they are. *What's new* is
  also under Settings → About, with a note on how to upgrade. All of it works offline: the changelog is part of
  the app.
- **Docketeer is now called Obiterism**, because other products already use the name Docketeer (and Caselore,
  the name chosen first). An obiterism is a remark made in passing, like an *obiter dictum*. The first time
  Obiterism starts it brings across your settings (recent homebases, the last one open, app-wide hotkeys) and keeps
  using your "Docketeer example" folder. Your homebases and notes are untouched, and notes locked in Docketeer
  open as before. Installers are now named `Obiterism-…`; on Linux the package and command are `obiterism`, and
  installing it replaces the old package. On macOS, Obiterism is a new app: drag Docketeer from Applications to
  the Bin once Obiterism has opened.
  For plugins: nothing changes; the API is still `@quire/api`.

## v0.25.4

- **Stacked tabs are now called looseleaf tabs**: *Toggle looseleaf tabs* in the commands, and *Looseleaf tabs* in a
  tab's menu. Searching for "stack" still finds them, and panes set up before keep their tabs as they were.

## v0.25.3

- **AGLC4: the next element is suggested after every element, space or not.** The suggestions now open as soon as an
  element is finished, and again after the space you type next: after the case name, the year, the report series
  (`AC `), a court (`HCA `) and the comma before a pinpoint. Before, they only appeared before the space, and never
  after a series or a court.
- **AGLC4: the right elements after the year.** After a year in square brackets (`[2020]`), the suggestions offer a
  court identifier for a medium neutral citation as well as a report series and a volume; after a year in round
  brackets (`(1992)`), the volume and the report series.

## v0.25.2

- **A new app icon**: a white pen nib flying like a rocket, on a bright blue square, on the Mac, Linux, the iPhone and
  the website.

## v0.25.1

- **Pomodoro Flashcards follows your density setting.** The study view and the New card dialog now use the app's
  sizes, so Compact, Comfortable and Spacious (Settings → Appearance) tighten or open up their padding, buttons and
  line spacing like the rest of the app, and they match its corners and type. On iPhone and iPad they now use the
  phone layout as intended: the view scrolls as one page, and New card fills the screen with a Cancel / Save bar.

## v0.25.0

- **Pomodoro Flashcards, a fourth built-in plugin: flashcards from your notes, studied beside a focus timer.** Write
  cards in any note (`Question :: Answer`, `Term ::: Definition` both ways, `Q:`/`A:` blocks, `{{c1::cloze}}`
  deletions) and review them with spaced repetition: Again, Hard, Good or Easy after each card, each showing when you
  will see it next. **Your case briefs become cards too**: the text under a brief's *Facts*, *Issues*, *Held* and
  *Ratio* asks "What is the ratio of *Donoghue v Stevenson*?" and so on (and which case established a ratio). The new
  **Study panel** in the Docket starts and pauses the focus timer, lists every deck with how many cards are due
  (Enter studies it; → to cram every card), and keeps your streak; the status bar shows the timer and what is due.
  Cards in a locked note are never read: they go when it locks and come back when you unlock. In
  homebases made before this version it is turned on once.
- **Fixed: closing and deleting a note at once no longer logs an error.** AGLC4 tidies a note's footnotes as you
  leave it, and tried to read one that had just been deleted.
- For plugins: the DOM helpers `el.doc`, `el.win`, `createSvg`, `activeDocument` and `activeWindow`; the
  declarative settings types `SettingDefinition`, `SettingDefinitionGroup` and `SettingDefinitionControl`
  (`SettingDefinitionItem` is now generic over the settings key); `editorCallback` may take `view: MarkdownView`. The
  icon names `layers`, `party-popper` and `plus-with-circle` draw in Phosphor.

## v0.24.2

- **A settings gear in the status bar**, just after the homebase's name at the bottom left: click it (or press Enter
  on it) to open settings, as ⌘, does.
- **Whole-Tree Search shows its outlines in full**: each `~` result grows to fit its heading, parents, the line found
  and what is nested under it (they were cut to one row). Lines wrap instead of being cut short, and a long line is
  trimmed around the word found so there is text either side of it.

## v0.24.1

- **The Docket's empty search suggests `~`**: its hint reads “Search, or type > # / @ + ~ ?”, listing the prefixes
  plugins add (Whole-Tree Search's `~`) as well as the Docket's own.

## v0.24.0

- **Whole-Tree Search, a third built-in plugin: type `~` in the Docket to search your outlines.** Each match shows the
  heading above it, its parent item and everything nested under it, with the words marked; Enter opens the note at
  that line (Ctrl+Enter to the right, Shift+Enter inserts a link). Words can be spread down one branch: `~causation
  breach` finds "breach" under a heading or item that says "causation". Only notes containing every word are read,
  so it stays quick in a big homebase, and locked notes are never searched. *Whole-tree search…* in the commands
  opens it; *Settings → Whole-Tree Search* sets how many parent and nested levels show, excluded folders and more. In
  homebases made before this version it is turned on once.
- **Search: `-word` leaves notes out, and `"quoted words"` must appear as written.** A word with a minus in front was
  treated as one that must appear, the opposite of what it means, and quotes stopped the whole phrase being found.
  Now `negligence -contract` leaves out notes mentioning contracts, and `"duty of care"` finds only those words in
  that order. `-"some words"` leaves out a phrase.
- For plugins: a search provider can answer its own prefix (one character such as `~`; it is listed in the cheat
  sheet), say what to show when nothing matches (`empty`), and give results an outline of lines under the title
  (`SearchResult.tree`). `app.docket.search(text)` opens the Docket with text typed. `parseTextQuery` reads a
  full-text query.

## v0.23.0

- **Save a homebase's panels as a template, and start new homebases from it**: *Save this homebase's panels as a
  template…* (in the Docket's commands, or at the end of *Arrange the Docket's panels*) keeps your own panels, their
  order and which are hidden, under a name. *Create a new homebase…* and the welcome screen then offer it after Legal
  and Generic, and the new homebase also gets the folders its panels show (a *Torts* file tree makes a *Torts*
  folder). Saving under a name already used asks before replacing it; *Remove a homebase template…* takes one off the
  list, and homebases made from it keep their panels. Templates are kept with the app's settings, not in a homebase.
  For plugins: `host.app.chooseVault(true, layout)` also takes `{ panels, folders }` (`NewHomebaseLayout`).
- **The status bar says “docketeer”, not “quire”**, at the bottom left when no note is open (the app's old name).

## v0.22.1

- **A new app icon**, on the Mac and the iPhone: a copper pen nib taking off like a rocket, on deep navy, drawn
  large so it stays clear at small sizes in the Dock and Finder.

## v0.22.0

- **A narrow window, such as an iPhone, shows one pane at a time**: the note fills the screen, its tabs are behind
  *Open tabs* (the stacked-layers button at the top right: go to a tab, close one, or open a new one), and a swipe
  in from the left edge goes back. Splitting, moving between panes and layouts are not offered there; whatever
  would open beside the note (a PDF, a recording) opens as a new tab. Panes already open stay, and show again
  when the window is wider. For plugins: `workspace.singlePane`.
- **On a narrow window the Docket opens from a button at the bottom**, in reach of your thumb and away from the
  iPhone's Dynamic Island, and rises as a sheet: above the keyboard while you type, its panel tabs scrolling within
  it. Swipe down on its top, or press Escape, to close it. The small handle at the top shows on wider windows.
- **A row of buttons above the on-screen keyboard** while you write a note on the iPhone or iPad: a link, bold, a
  task (tap again to tick it off), the heading level, a footnote and an AGLC4 citation, the slash menu, undo, and a
  button to put the keyboard away. They take the place of the status bar, and the note keeps the keyboard. The app
  fits the part of the screen the keyboard leaves, so the line you are writing stays in view.
- **New commands**, in the Docket anywhere: *Make a task, or tick it off*, *Heading level: none, 1, 2, 3*, *Undo*,
  *Redo* and *Open the slash menu*.
- **iPhone and iPad: touch and hold for a menu**, the one a right-click opens on a computer: on a tab, a view's
  header, a Docket result or panel row, a PDF, and in a note on a link, a picture or a misspelt word. Elsewhere in
  a note, holding still moves the cursor and selects words as usual. On the iPhone a menu is a sheet along the
  bottom of the screen, every item in reach and scrolling if it is long; rows are a finger tall on a touch screen.
  Holding no longer selects the text under the menu, and lifting your finger no longer closes it.
- **iPhone and iPad: Export to PDF**, from a note's menus or the Docket, as on a computer: A4 pages, numbered,
  with the note's pictures, and AGLC4's footnoted PDF too.
- **iPhone and iPad: Share… after an export**: the notice that says a Word, HTML, PDF or Markdown export is done
  has a Share… button, which opens the system's share sheet (Mail, Messages, AirDrop, Save to Files). Every file's
  menu has Share… too. For plugins: `exportedNotice(app, path, message)` shows an export's notice with the
  button where the system can share; `canShare(app)` and `shareFile(app, path)`; `host.app.shareFile?`.
- **iPhone and iPad: pinch to zoom a PDF**: the pages follow your fingers, and are drawn sharp again at the new
  size when you let go.
- **iPhone and iPad: roomier by default.** A touch screen has a Density of its own, Spacious until you choose
  another in Settings → Appearance; a computer opening the same homebase keeps its own.
- **On the iPhone, what needs a computer is put away**: splitting panes, arranging and making Docket panels,
  AGLC4's page preview, the Hotkeys page, Vim key bindings, the Docket's peek/pinned mode and hover preview. The
  title bar setting is gone from iPhone and iPad. For plugins: `app.commands.hidden`, `SettingTab.shown()`.
- **iPhone and iPad: leaving Docketeer locks it** (Settings → Security, "When you leave Docketeer or the screen
  locks", on unless you turn it off), and while locked notes are open the app switcher shows a plain screen
  instead of the note.
- **iPhone: the note's title opens its tab's menu** (hold it, or right-click): close, Share…, the exports and
  version history, now the tab bar is put away. It no longer offers splitting panes.
- **iPhone: Settings fill the screen**, with the pages as tabs along the top and each menu or field below its
  description, full width. The Subjects panel's keyboard keys are left out on a phone.
- **iPhone and iPad: several versions of one note from other devices can each be settled.** Leaving more than one
  unsettled made the older ones impossible to keep or discard.
- **A long note name wraps** in the title above the note, as a heading does, instead of running off the side. It
  still renames the note when you edit it and press Enter.
- **iPhone: the Docket button opens the Docket without the keyboard**, so its panels have the whole sheet and
  scroll; tap the search field to type. A long name in *Open tabs* is cut short instead of scrolling sideways.
- **iPhone and iPad: Docketeer has its icon**, the gold pen-rocket of the desktop app, on the Home Screen.
- **iPhone and iPad: the app keeps clear of the home indicator and the screen's rounded corners** itself.
- **iPhone and iPad: tapping a field no longer zooms the page in** (the Docket's search, a note's title), which
  left it panning sideways. Text size is set in Settings.

## v0.21.0

- **Quire is now Docketeer**, because another app already uses the name Quire. It has a new icon. The first time
  Docketeer starts, it brings across Quire's recent homebases and app-wide settings, and an example homebase
  already in "Quire example" in your Documents keeps opening. Homebases are unchanged: their settings stay in
  `.quire/`, and locked notes, themes and plugins work as before. On Arch and Debian/Ubuntu the `docketeer`
  package replaces `quire`; on macOS, delete the old Quire.app.
- **On a narrow window, such as an iPhone, the page no longer scrolls sideways**: the first-run hint wraps to fit
  and its × can be tapped, and the status bar scrolls within itself.
- **Editing a table cell no longer logs an error** after the table is redrawn in some browsers (it showed in WebKit,
  which the iPhone and iPad app uses): the cell keeps its place in the note as before.
- **AGLC4 version history no longer warns that it could not save** when a note is closed and deleted at once:
  a note deleted while its version was being taken has nothing to keep.
- **Nothing is lost when a note changes on two devices at once** (in the iPhone and iPad app, which is in progress):
  if a note changed on another device while you were editing it, both versions are kept. Yours is saved beside it
  as "Note (conflict 2026-11-27 09.05).md", the editor shows the other device's version, and a notice says so.
  The desktop app works as before. For plugins: a host can set `HostFs.guardsConflicts`; its writes may then
  reject with an error that `isConflict()` recognises, and `vault.saveConflictCopy(file, text)` keeps a version
  beside the note.
- **Notes iCloud has not downloaded yet** (in the iPhone and iPad app) are listed by name and downloaded at once;
  search and links take them in as they arrive. Opening one waits for it. Pictures, PDFs and recordings download
  when you open them, so a homebase of recordings does not fill the device. For plugins: such a file has
  `TFile.pending` set (and `HostStat.pending` from the host) until it arrives, which counts as a change.
- **Versions from other devices** (in the iPhone and iPad app): when iCloud or Syncthing keeps two versions of a
  note, a notice says so and *Versions from other devices* at the top of Homebase in the Docket lists them. Compare
  shows both side by side; keep this device's, the other one, or both (the other saved beside the note as a
  conflict copy). Nothing is removed until you choose. For plugins: a host can list them with
  `HostFs.conflicts()`, `readConflict()` and `resolveConflict()`.
- **Each kind of device keeps its own pane layout** (in the iPhone and iPad app): an iPad saves its panes in
  `.quire/workspace.ipad.json` and an iPhone in `workspace.iphone.json`, starting from the desktop's layout the first
  time, so opening a homebase on the iPad no longer rearranges your panes on the laptop. Settings, units, hotkeys
  and panels stay shared. For plugins: `HostBridge.formFactor`, and `layoutFiles()` says where the layout is kept.
- **For plugins: `Platform` knows iPhone and iPad.** Its device flags (`isMobile`, `isPhone`, `isTablet`,
  `isIosApp`…) now come from the host; on iOS `isMacOS` stays true, so Mod is ⌘. The page has `body.is-compact`
  when the window is narrower than 700 pixels (an iPhone, an iPad in Slide Over, or a narrow desktop window;
  `layoutMode()`) and `body.is-touch` on a touch screen. Nothing looks different yet. A plugin whose manifest says
  `isDesktopOnly: true` is not loaded on iPhone and iPad; its settings say why. A host can call
  `app.onBackground()` when the app leaves the screen but may come back: open notes are saved and nothing closes.

## v0.20.0

- **Export to PDF**: a note on white A4 pages as it reads in reading view (its properties, headings, lists and tasks,
  tables, pictures, embedded notes and footnotes), numbered at the foot, saved beside the note as "Note.pdf"; if one
  is there already, Quire asks whether to replace it or save a new one. Offered in a tab's right-click menu, the
  editor's, a note's actions and right-click menu in the Docket, and as the command *Export to PDF*. An open note is
  exported as it is now; a locked one only after a warning that the PDF is not encrypted. The page is printed by a
  hidden window that runs no scripts and loads nothing from outside Quire.
- **AGLC4: Export to PDF with AGLC4 footnotes**, beside the Word and HTML exports (in the same menus, and a command):
  the HTML export's page, with its footnotes and bibliography, printed to PDF and kept in the version history like
  the others.

## v0.19.1

- **Tasks are checked off in the Tasks panel**: click a task's box, or press Space on its row; the Docket stays open
  and the next task is selected, so a list can be worked through from the keyboard. Space or a click again (in
  *Done* or *All*) reopens one.
- **Opening a task puts the caret at the end of its line**, ready to add to it, instead of at its start. (For
  plugins: a note's ephemeral state takes `ch` with `line`.)

## v0.19.0

- **A calculator in the / menu**: type arithmetic after the slash (`/12*3.5+4`, `/(1200-300)/3`, `/15% of 80`,
  `/2^10`, `/sqrt(2)`) and the menu offers the answer first (`= 46`, which inserts 46), then the working with its
  answer (`12 × 3.5 + 4 = 46`). It knows + − × ÷ (and * / x), powers, brackets, percentages, thousands separators,
  sqrt, abs, round, floor, ceil, ln, log, pi and e. Worked out by Quire's own parser: nothing typed is run as code.
- **Right-click in the Docket**: a row or a search result has a menu of what → offers for it: a note's Open, Open to
  the right, Open below, rename, move, copy a link …; an authority's next place, cite or merge; a task's check off,
  due dates and priorities. The Docket stays open while the menu is.
- **Fuller tab menus**: right-clicking a tab now also offers *Close the other tabs*, *Close tabs to the right*
  (pinned tabs stay), *Pin*, *Duplicate tab*, *Split left* and *Split up*, and *Move to the pane right / below /
  left / above*, as well as its note's actions. Right-clicking the empty part of a tab bar offers a new tab,
  reopening a closed one, splitting, stacking, and the pane's own: zoom, same sizes, turn the split, every tab in one
  pane, close the other panes, close this pane.
- **Stacked tabs fill the pane**: when closing tabs leaves fewer than fill the pane, the ones left grow to share its
  width, so a single stacked tab takes the whole pane, instead of keeping their reading width with empty space beside.
- **More tiling commands**, each of which can be given a hotkey in Settings → Hotkeys: *Split left*, *Split up*,
  *Swap this pane with the one left/right/above/below*, *Go to the next/previous pane*, *Go to pane 1–9*, *Turn the
  split* (side by side ↔ one above the other), *Close this pane*, *Close the other panes*, *Close the other tabs in
  this pane* and *Put every tab in one pane*. Each saved layout is now a command too (*Layout: name (saved)*), so a
  layout can have a key of its own.

## v0.18.0

- **Renaming any file updates the links to it**: renaming a recording, picture or PDF (from the Docket, the Outline's
  links, a tab or the title) now rewrites `![[clip.mp4]]`, `![[media/clip.mp4|400]]` and `![](media/My%20clip.mp4)`
  in every note, as it already did for notes. Moving a file or a folder updates links written as paths, relative
  ones included, and each link keeps the form it was written in (name or path, ".md" or not, alias, size, heading).
- **Enter finishes a link**: with the cursor just before a link's `]]` (or between the two brackets), Enter steps out
  of the link instead of breaking the line, also after an alias (`[[Note|text]]`) where no suggestions are shown.
- **Selected text has one highlight**: the browser's own selection was painted over the editor's, so selected text
  showed two overlapping highlights.
- **Live preview keeps the cursor's line formatted**: only what the cursor touches shows its Markdown (one **bold**
  word, one link, one highlight, a list marker), and the rest of the line stays formatted. A heading's `#` and a
  quote's `>` still show on the cursor's line.
- **Lists in live preview look as they do in reading view**: each level indented the same amount, bullets by level
  (•, ◦, ▪), numbers and task boxes in the space before the text, and wrapped lines starting under the text rather than
  under the marker. A marker shows as written while the cursor is on it, in the same place, so the text does not move.
  Reading view's markers take the accent colour.
- **A hidden embed is easy to get back to**: a picture or player has a button (on hover) that shows its `![[…]]` with
  the cursor in it, and a right-click menu: open, open in a new tab or to the right, rename the file, copy, show the
  text, remove the embed.
- **A fuller right-click menu in the editor**: on a link, Open link (or Create note), Open in new tab, Open to the right,
  Rename, Copy link; on a selection, Bold, Italics, Highlight, Strikethrough, Inline code and Make a link; Insert link
  with nothing selected; and Undo and Redo. Menus no longer end in a separator.
- **Properties are edited in place** (live preview): each property is a row with its name and a field for its value,
  chosen by the value: chips for a list, a checkbox, a number, a date picker, or text. Names and values are suggested
  from the homebase's other notes as you type (tags include the ones written in notes), ↑↓ and Enter choose one, and
  a new property gets the kind of field its name has elsewhere. "+ Add property" (or **Mod+;**, *Add a property*,
  which also starts a note's first property) adds a row; × removes one; editing a name renames it. Changes go straight
  into the YAML with its comments and order kept, and "Edit as YAML" shows it as written.
- **Hover preview**: resting the mouse on a link to a note, in the editor or in reading view, shows the note (or the
  section or block the link points to) in a popup beside it. Holding Ctrl (⌘) shows it at once. The popup can be
  scrolled and its links followed; it goes when the mouse leaves it, on Escape or on a click elsewhere. *Settings →
  Editor → Hover preview*: on a pause, only with Ctrl/⌘, or off. Plugins hear of it through the "hover-link" event.
- **Quick templates**: every note in the templates folder (*Settings → Editor → Templates folder*, "Templates" by
  default) is a template, offered in the / menu and by *Insert template…*; *New note from template…* makes a note
  from one, and *Save as template…* turns the selection (or the note) into one. `{{title}}`, `{{date}}`, `{{time}}`
  (or a format: `{{date:D MMMM YYYY}}`) are filled in, `{{cursor}}` is where the cursor goes, and a template's
  properties join the note's own.
- **Task Docket, a second built-in plugin**: every checkbox task in the homebase in a **Tasks** panel in the Docket,
  grouped by when it is due (overdue, today, tomorrow, the next 7 days, later) and sorted by urgency; or by
  priority, note or tag. Enter opens a task in its note; → checks it off, makes it due today, tomorrow or in a
  week, sets a date or a priority. Due dates and priorities are read in the Tasks plugin's emoji and Dataview's
  fields; typing @ on a task line suggests them (@tomorrow, @fri 9am, @high). The status bar counts what is overdue
  and due today. In homebases made before this version it is turned on once; *Settings → Plugins* turns it off.
- For plugins: a Docket panel's `render` gets `ui` (rows, sections and action lists like the Docket's own),
  `app.docket.showPanel(id)` and `refreshPanel(id)`; the metadata cache has `listItems` (tasks among them) and
  `getPropertyKeys()` / `getPropertyValues(key)`; `InputSuggest` puts suggestions under any text field.

## v0.17.3

- **Stacked tabs can be closed one by one**: stacking hides the tab strip, and its close buttons went with it. Each
  tab's spine now has its own ×, shown on hover and on the current tab, and a middle-click on a spine closes it too,
  as on a tab. Renaming a note no longer clears its spine.

## v0.17.2

- **The "+" rows say only what they make**: *New note*, *New topic* and *New folder*, not "New note in Constitutional
  Law and Human Rights Week 3", which crowded the list when folders have long names. Their indent shows the
  folder they belong to, and screen readers and the row's tooltip still say it in full.

## v0.17.1

- **Panels start at the top**: opening the Docket on a panel, choosing a panel or clearing the search shows it from
  its first row, and ↓ goes to that row. Before, a panel could open scrolled to where another one was left.
- **Moving through short sections is smooth**: the selected row keeps a margin of one row above and below it, so it
  stays at the same place on screen while the list moves under it, by exactly what lies between two rows (a title
  and its gap included). Before, the room kept below it depended on whether the next row was in the same section,
  so the list lurched at sections of a title and one or two rows.
- The mouse's row only lightens, and a panel's "current" row (the active pane in Layout, the authority at the
  cursor) is marked by its name in the accent colour, so neither looks like the keyboard's row.
- A panel drawn again after a change (a folder opened, a note renamed) keeps its scroll and its row, without the
  browser scrolling the row to an edge.

## v0.17.0

- **Tables stay tables while you type in them** (live preview). Click a cell, or arrow into the table from the line
  above or below, and edit it in place: the cell shows its Markdown while it has the cursor, and every keystroke goes
  into the note with the columns lined up. Tab / Shift+Tab and the arrow keys move between cells, Enter goes down a
  row (adding one at the foot), Escape leaves the table, and undo works from a cell. The table commands (Alt+Enter …)
  act on the cell you are in. Source mode still shows the Markdown.
- **Empty table cells keep their shape**: every cell is at least 5em wide and a row tall, and an empty one shows a
  faint dash, so new rows and columns read as a grid instead of a squashed line. Short words no longer break inside
  a narrow cell.
- **Moving through the Docket is even** (see docs/research/docket-rows.md): every row is one height, with its
  detail on the same line; full-text matches keep their matching line, every row of that group the same two-line
  height. Group and section titles stay at the top of the list while their rows scroll, so you can always see which
  group you are in. The list keeps a row of context above and below the selection and never scrolls the rest of
  the window. Moving onto a group's first row brings its title into view, rather than lurching past it.
- **Fixed**: the focus ring of a full-width text box in a dialog (Rename, New note, Unlock …) was cut off at the left
  and right, so only its top and bottom showed. The dialog now leaves room for it; nothing moves.

## v0.16.2

- **Units is now called Subjects**: the Docket panel, its help, the "Mark as subject" and "Remove from Subjects"
  actions, *Pin to Subjects*, *Show this note in Subjects*, the cheat sheet and the docs. Nothing to redo: the same
  folders stay marked (they are still kept in `.quire/units.json`), and searching "Units" still finds the commands.
- **"+ New topic" under each opened subject**, after "+ New note": Enter asks for the name, then makes the folder
  and marks it as a topic (T on any row still does the same).

## v0.16.1

- **The Docket key is now Super+D** (⌘D on macOS), and switching it between peek and pinned is Super+Shift+D.
  Windows keeps Ctrl+P and Ctrl+Shift+P, because Windows uses Win+D to show the desktop and never passes it to apps.
  A key you chose under *Settings › Hotkeys* stays as it is.
- **Insert footnote (AGLC4) has a key: Super+Alt+F** (⌘⌥F on macOS).
- Shortcuts call the Super key *Super* on Linux and *Win* on Windows, and list modifiers in the usual order
  (Super+Alt+F, Ctrl+Alt+Shift+K). The empty-tab links, the Docket mode setting, the README, the example homebase and
  the AGLC4 guide show the keys as they are.
- The empty Docket search shows `+` (create a note) among the prefixes.
- **More kinds of source in the Cite panel** (Docket › Cite), each formatted to AGLC4, with Ibid and "(n X)" worked
  out as before:
  - **Government report**: a department, inquiry or royal commission (*Final Report, vol 1*, and the date).
  - **Productivity Commission report**: inquiry and draft reports.
  - **Law reform commission report or paper**, with paragraph pinpoints ([5.12]).
  - **Web page**: the page's title, the site, the date and the URL.
  - **Treaty**: opened for signature, the treaty series, entry into force, and article pinpoints.

## v0.16.0

- **Quire ships its own fonts**, so it looks the same on every computer: **Inter** for the interface and notes,
  **JetBrains Mono** for code and the chrome (tabs, file tree, status bar), and **Source Serif 4** as a serif for note
  text (*Appearance › Text font*). Latin and Latin Extended (accents, macrons), regular to bold and italic: 588 KB in
  all, loaded from the app, offline. The system's own fonts remain a choice in each font dropdown.
- **Chambers Dark and Chambers Light**: muted, formal palettes. Warm charcoal or ivory paper, ink blue, oxblood, brass
  and sage, every pairing meeting WCAG AA.
- **Title bar hidden by default**: the window buttons sit in Quire's top bar (the Docket bar), which moves the
  window. *Appearance › Window › Title bar* switches back to the system's, with a Restart button.
- **Dropdowns draw their own arrow**, in the theme's colour and set in from the right edge (the system arrow sat
  against it).

## v0.15.2

Buttons, spacing and settings (see docs/research/ui-review.md):

- **Fonts are chosen from a list.** Interface, text and monospace font are dropdowns of the fonts installed on this
  computer (read from the font folders, offline), monospaced fonts first for the monospace font, with a line of sample
  text in the chosen font. *Other…* still lets you type a name.
- **Dialog buttons** are laid out one way everywhere: at the right, spaced, the main action last. Delete and Export
  had them touching at the left.
- **Deleting asks with a red *Move to trash*** rather than a blue *Continue*; removing a lock says *Remove lock*.
- *After idle time* (Security) is a styled number box with "minutes" after it, and the passphrase boxes in the
  lock dialogs match the other fields.
- Settings controls end at the same place on every page, whether it scrolls or not.
- Shorter *Default location for new notes* options, so none are cut off.
- Ordinary settings buttons are no longer in the accent colour; the snippets buttons sit in a named row at the right.
- Text-box rows (*Your dictionary*, AGLC4 *Folders*) put their name at the top beside the box.
- The PDF toolbar stays on one line in a narrow pane.

## v0.15.1

0.15.0 was tagged but not published (its release build failed a test); 0.15.1 is everything listed under 0.15.0,
and:

- **Fixed**: *Every note citing this* (Authorities) missed a note whose citation was typed but not yet saved (notes
  save half a second after typing stops). Notes open in an editor are now searched as they are on screen.

## v0.15.0

- **Back and Forward.** Each pane remembers what it showed: when a note is replaced by another (a link followed, a
  note chosen), **Back** brings it back, with the cursor where it was, and **Forward** returns. ← and → at the left
  of the header band, **Alt+←** and **Alt+→** (**⌘[** and **⌘]** on a Mac, where ⌥← moves by word), and the mouse's
  back and forward buttons. Notes deleted since are skipped.
- **The Docket opens notes in a new tab.** A note chosen in the Docket no longer replaces the one you are in: it opens
  in a new tab, or goes to the tab already showing it (an empty tab is reused). Settings → Files and links → *Open
  notes from the Docket in a new tab* turns this off.
- **Stacked tabs.** *Toggle stacked tabs* (a command, and *Stack tabs* in a tab's right-click menu) lays a pane's
  tabs side by side at a reading width, scrolling sideways; each has a spine with its title, and tabs fold into
  spines at the edges as you scroll. Click a spine to bring its tab into view. Kept with the layout.
- **Tables while you write.** In live preview a table is drawn as a table (with its bold, italics and links) until you
  click into it; clicking a cell puts the cursor in that cell of the Markdown. Hover it for **+** at the right edge (a
  column) and the foot (a row). Editing a table, **Tab** and **Shift+Tab** go to the next and previous cell and line
  the columns up; Tab in the last cell adds a row. **Alt+Enter** adds a row below, **Alt+Shift+Enter** a column to
  the right; *Table:* commands add rows above and columns to the left, delete rows and columns, and line the columns
  up, and they are in the right-click menu in a table. Tab outside a table indents as before.
- **"+" in the Docket makes a note.** Type `+` and a name (`+Smith v Jones brief`), Enter: the note is made in the
  usual place and opened; → chooses another place. If a note of that name exists, it is offered first.
- **AGLC4's page preview and version history open beside the note**, in the pane to the right or a new one, as PDFs
  and recordings do, instead of over it. (Plugins' "right sidebar" views all open this way now.)
- **Fixed**: after splitting right and closing the new pane, the pane left filled only half the window. Panes now
  always share the whole window; a tab dragged onto a pane's edge takes half that pane, as splitting does.

## v0.14.0

- **Drag and drop in the Docket.** Drag a file or folder in Homebase › Files, Units, or a panel's file tree onto a
  folder (or onto a folder's *+ New* rows, or the top's) to move it there; links to it follow. A folder will not go
  inside itself. Drag a note, PDF or recording from the Docket into a note to link or embed it. Drag a Docket tab
  onto another tab to reorder the panels, and in panel editing, drag a panel onto another in *Arrange the Docket's
  panels*, or an element onto another in a panel's list of what it shows.
- **Legal or Generic, for a new homebase.** Creating a homebase now asks which panels it starts with: **Legal**, as
  Quire comes, or **Generic**: *Files and Folders* (the whole homebase as a tree), Homebase and Layout, with the law
  panels hidden (they can be shown again). On the welcome screen, and in *Switch homebase* › *Create a new homebase*.
- **Plugin API**: a search result can be dragged into another order (`reorder` on `SearchResult`).

## v0.13.0

- **Your own Docket panels.** Build panels from **commands** (any command, a plugin's too, with its key), **file
  trees** (any folder, or the whole homebase), **note lists** (in a folder, with a tag, recent, pinned, or matching
  words) and **built-in sections** (Units, Outline, Authorities, Layout …), in any order, each under its own heading.
  *New Docket panel…* asks for a name and shows what it holds, with ways to add each kind; *Customise this panel…* at
  the end of one changes it. All from lists in the Docket, so from the keyboard.
- **Arrange the panels.** *Arrange the Docket's panels* (a command, and in Homebase) lists every panel, yours and the
  built-in ones: hide one (Authorities and Cite, say, for notes that are not legal), or move it earlier or later; the
  Mod+number keys follow. *Show every panel in its usual order* undoes it.
- Panels and their arrangement are kept in `.quire/panels.json`, which can also be edited by hand
  ([docs/docket/panels.md](docs/docket/panels.md)).
- **Plugin API**: `app.docket.allPanels()`, `setArrangement()` and `arrangePanels()`; `orderedPanels()` leaves out hidden
  panels.

## v0.12.1

- **New notes and folders from Homebase › Files.** Each opened folder, and the top of the homebase, ends with
  *+ New note* and *+ New folder*; on any row, **N** makes a new note and **F** a new folder there (in a folder's
  row, that folder; on a file, beside it). Both are also in a folder's actions (→). The note gets the usual name
  dialog with the place already chosen, and opens; a new folder shows, opened, in the tree. Folders made here are
  not marked as units: mark them with → when they should be.

## v0.12.0

- **Units shows what you mark.** Only folders marked as a **subject (unit)** or **topic** appear in Units, with
  their notes; attachments, readings folders and scratch folders no longer crowd it. Mark a folder with → on it
  (*Mark as subject (unit)*, *Mark as topic*, *Remove from Units*), in Units or in Homebase › Files. New subjects
  and topics made in Units are marked as they are made, and marks follow a folder that is renamed or moved. For a
  homebase with nothing marked yet, Units offers to mark the folders as it showed them before (top folders as
  subjects, the folders inside them as topics) in one go. Marks are kept in `.quire/units.json`; the folders are
  not changed. The example homebase comes marked.
- **Homebase › Files: the whole homebase as a tree.** Every folder and file, folders first, with an icon for each
  kind (note, PDF, recording, picture) and each folder's mark and file count. Enter opens a file (Ctrl+Enter to the
  right) or opens and closes a folder; → for its actions, F2 renames and Delete deletes. It opens the way to the
  note you are in.
- **Version history from the keyboard.** In the AGLC4 plugin's version history, ↑ and ↓ (and Home, End, Page Up,
  Page Down) choose a version and show its changes at once; Enter goes to its actions (Restore, Restore as a copy,
  Name, Show full text) and Esc comes back. The list has the keyboard as soon as the tab opens, and choosing a
  version no longer reloads the whole list.

## v0.11.0

- **Slash commands.** Type `/` at the start of a line or after a space for a menu of things to insert: headings,
  bulleted and numbered lists, tasks, quotes, tables, code blocks, dividers, links and embeds, footnotes (through the
  AGLC4 plugin when it is on), highlights, comments, today's date, a timestamp in the recording, and two law
  scaffolds: a case brief (Facts, Issues, Held, Ratio, Obiter) and an IRAC answer. Type to filter (`/tab`, `/h2`,
  `/brief`). Headings, lists and quotes turn the current line into one, keeping its text; a table or scaffold goes on
  lines of its own, and a new table has "Column 1" selected so you can type its name. The menu stays out of prose
  (`and/or`, `this / that`) and code.

## v0.10.0

- **Properties as a table while you write.** A note's properties (the YAML at the top) show as the same small
  table as in reading view, instead of `---` and raw YAML. Click the table, or move into it from the text below,
  to edit the YAML; move away and the table is back. YAML with a mistake in it stays as written so it can be fixed.
- **The header says where the note is.** Since the note's name is the title above its text, the band above it
  now shows its subject and topic (*Torts › Negligence*); click one to see it in Units. A note at the top of the
  homebase shows the homebase's name. With *Note name as title* off, the band shows the name as before.
- **Writing and reading look alike.** Bold and italics inside lists now have the same colours as elsewhere (they
  were plain in the editor), and top-level headings have the same rule under them in both views.
- **Citations no longer look like links.** In the editor, `[1932]`, pinpoints such as `[78]` and `[2002] HCA 14`
  were drawn as links, because Markdown can read any `[text]` as one. Only links with an address, or with a
  reference defined in the note, look like links now.
- **A full stop stays with its link.** A full stop or comma straight after a link or bold text could wrap onto
  a line of its own.
- **Recordings and pictures sit right under the text.** A line holding only `![[…]]` no longer leaves an empty
  line above the player or picture; it comes back when you move onto it to edit it. An embed of a file that is
  not in the homebase now stays visible as written, so it can be fixed, instead of disappearing.
- **"café", "naïve", "rôle" are not marked as misspelt** when the dictionary has the plain spelling.
- **Names are not marked as misspelt.** Words in your notes' names ("Donoghue v Stevenson" teaches Donoghue and
  Stevenson) and in the authorities you cite in a note (*Wyong Shire Council v Shirt*) are accepted, with their
  possessives (Donoghue's). And a new setting, **Skip names** (Settings → Editor → Spelling, on by default), leaves
  capitalised words in the middle of a sentence alone: judges, parties, places. Words that start a sentence are
  still checked.

## v0.9.0

- **Change the Docket key.** Settings → Hotkeys starts with *Docket key*: click *Change…* and press the keys. It is
  the same in every homebase (it is kept with Quire's own settings, not in the homebase), and the handle at the top
  and the first-run hint show the new key at once. Keys that would type text, or that the system keeps for itself,
  are refused; a key another command uses is shown as a clash. The arrow puts back Ctrl+P (⌘P). The Docket command
  *Change the Docket key* opens the setting.
- **Switch homebases quickly.** *Switch homebase…* (Mod+Shift+O), or the homebase's name now at the left of the
  status bar, lists your recent homebases in the Docket, then *Open a folder*, *Create a new homebase* and *Open
  the example homebase*. A homebase whose folder has gone is marked *Not found*; opening it says so and takes it off
  the list. *Remove a homebase from this list* takes entries off without touching their folders. The welcome screen
  does the same, with × on each recent homebase.
- **An example homebase.** *Try the example homebase* (on the welcome screen, or in the switcher) copies a set of
  sample law notes into "Quire example" in your Documents and opens it: a topic summary, a case brief, a lecture
  note with a recording and timestamps, a reading with page links and quotes, and an exam checklist. Opening it
  again opens the same folder, with your changes. Its recording and reading are samples made for it.
- **Fixed**: recording a hotkey with ⌥ on macOS stored the symbol ⌥ types (˚ for ⌥K) instead of the key.
- Spellcheck no longer marks "homebase" or key names such as "Ctrl".
- **Plugin API**: `commands.setAppHotkeys` and `isAppCustomised` (hotkeys for every homebase), the
  `hotkeys-changed` event, and `physicalKey(event)`.

## v0.8.0

- **PDFs open in Quire.** Judgments, readings and slides open in a tab: pages appear as you scroll, with text you
  can select and copy, zoom and *Fit the width*, and a page box that takes the printed page (`iv`, `112`) as well
  as the page number. The tab remembers the page and zoom.
  - **Page links**: `[[Smith v Jones.pdf#page=12]]` opens the PDF beside the note at that page, or turns an open
    one to it.
  - **Quote with the page**: select text in a PDF and press Alt+Q (or right-click → *Quote in note*). It goes into
    the note you were writing as a quotation with a link back to its page, named by the printed page, for
    example `> The duty of care is owed … ([[Smith v Jones.pdf#page=12|p 112]])`. Words broken across lines
    are joined.
  - **Offline like the rest**: the PDF is read from the homebase and handed to the viewer as bytes; fonts come
    with the app; PDF scripts and forms do not run, and links inside a PDF are not followed. The viewer loads
    only when a PDF is first opened. The offline audit checks that it stays set up this way.
  - Not yet: PDFs protected by a password, search inside a PDF, and following links inside a PDF.
- **Lecture recordings in your notes.** Embed a recording with `![[Week 3.mp4]]` (or drop the file in) and it
  plays below the line, in the editor and in reading view, and keeps playing while you type. Video, and audio
  such as M4A, MP3 and WAV, are supported. Add `#t=12:34` to start there, or `|480` for a width.
  - **Timestamps.** Alt+T inserts a link to the moment you are at, like `[[Week 3.mp4#t=12:34|12:34]]`.
    Clicking it jumps the player there. If the recording is not on screen it opens in a tab beside the note,
    so the note stays in view.
  - **Keys that work while you type**: Alt+K play or pause, Alt+J / Alt+L back or forward 5 seconds,
    Alt+, / Alt+. slower or faster. They act on the recording you last played or clicked.
  - **Captions**: a `.vtt` file with the same name beside a video is shown as its captions.
  - Opening a recording on its own shows it in a tab, which remembers where you were.
  - Links to a recording that is not in the homebase say so instead of making an empty note.
- **Fixed**: on macOS, shortcuts with ⌥ and a letter never matched, because ⌥ types a symbol (⌥K is ˚).
- Leaving reading view stops what it was playing; closing a note releases its editor.
- **Recordings stream from disk.** Video and audio in the homebase are read as they are needed rather
  than all at once, so a long lecture recording opens at once and can be skipped through. Notes, HTML and
  scripts are never served as files.
- **Plugin API**: `app.media` (the players on screen and the one in use), `MediaView`, `createPlayer`,
  `timestampLink` and the timestamp helpers; `workspace.openBeside` opens a source beside the note.

## v0.7.1

- **The note's name is its title.** Each note shows its name as a title above its text. Click it (or press ↑
  on the first line), type a new name and press Enter, ↓ or click away: the note is renamed and links to it
  follow. Esc puts the old name back. Names with / \ or : and names already used in the folder are refused.
  The title is not part of the note's text, so your own headings stay as they are. Reading view shows it
  too; Settings → Editor → "Note name as title" turns it off.

## v0.7.0

- **Arrow keys in the Docket**: ↑ from the first result or panel row goes back to the search; with nothing
  typed, ← and → move to the previous or next panel.
- **Delete and rename from the Docket**: in Units, Delete (⌘⌫ on macOS) deletes the selected note or folder,
  and F2 renames it. Deleting a folder says how many notes it holds and asks first; the keyboard then goes to
  the next row. Locked notes are only deleted with the homebase unlocked.
- **The Docket keeps up**: notes and folders you create, rename, move or delete while it is open show at once.
- The `?` cheat sheet lists the new keys, and the keys for Units.

## v0.6.0

- **Locking.** Lock a note, or a folder (a subject or topic), and it is encrypted on disk: other apps see
  only "This note is encrypted by Quire". Set it up once (Settings → Security, or "Set up locking"): a
  passphrase, and a recovery key shown once to keep somewhere safe. One passphrase unlocks every locked note.
  - **Lock now** with Ctrl+L (⌘L) or the lock in the status bar. Open locked notes are saved and closed and
    nothing of them stays in memory. Quire also locks after 15 idle minutes and when the computer sleeps or
    the screen locks (both can be turned off), and always starts locked.
  - While locked, locked notes show only as names with a lock in Units; search, Authorities, links, embeds
    and previews show nothing of them. Opening one asks for the passphrase.
  - Forgot the passphrase? "Use the recovery key…" lets you set a new one.
  - New notes in a locked folder are encrypted too. Remove a lock from a note's or folder's actions.
  - File and folder names, and attachments, are not encrypted. Exporting a locked note warns first.
  - The AGLC4 plugin keeps no version history of locked notes.
- **Drag tabs**: along the tab bar to reorder, onto another pane to move (its edges split it), or to an edge
  of the window for a pane along that whole side. A preview shows where it will land.
- **Search finds subjects and topics** by name; Enter shows them in Units.
- A note found by its name is not listed again under "In notes".
- Typing **>** alone lists recently used commands first, then commands by section.
- Authorities and note text come before commands in search.
- Plugin buttons no longer duplicate the plugin's own commands.
- Clearer labels: "in <note>" for headings, "Torts / Negligence" for places.

## v0.5.1

- **New notes: the name first, and where it goes.** Ctrl+N (⌘N), or "New note" in Units, asks for the name
  and the subject or topic in one dialog (the open note's folder unless you choose another). No more
  "Untitled" notes to rename.
- **Units is easier to follow.** A line at the top explains subjects (your top folders) and topics (folders
  inside them), with the keys. On any row, **N** makes a new note there and **T** a new topic; each opened
  folder ends with "+ New note in …", and "+ New subject" closes the list. Folders show an arrow (open or
  closed) and a note count instead of a label on every row. The attachments folder is no longer listed.
- **Sorting** is still A–Z, now ignoring capitals and with numbers in order ("Week 2" before "Week 10").
- **Create a note from search, where you want it**: "Create note “…”" says which folder it goes in, and →
  lists every other subject and topic. It comes after the other results, so Enter opens the best match.
- **Fixed**: clicking a panel tab, or a row that redraws the panel, closed the Docket in peek mode. Clicking
  outside it still closes it, now also on the status bar.
- **Fixed**: saving the same file twice at the same moment (two settings changed together) could fail and
  lose one of the changes.

## v0.5.0

**The Docket replaces the sidebars.** Everything is now reached from the keyboard through one tray that drops
from the top of the window: **Ctrl+P** (⌘P on macOS). The first time Quire opens, a hint says so.

- **Search everything** from the Docket: notes by name (ranked by what you use and where you are), the text
  inside notes (from three letters, with the matching line and words marked), headings in every note,
  commands, settings and authorities. Each group shows its best few, with "Show all". If no note has the name
  you typed, "Create note" makes it. Prefixes: `>` commands, `#` folders and tags, `/` headings in this note,
  `@` authorities in this note, `?` the cheat sheet of every shortcut.
- **Keys in the Docket**: ↑↓ to move, Enter to open, Ctrl+Enter to the right, Alt+Enter below, Shift+Enter to
  insert a link at the cursor, → (or Ctrl+.) for more actions, Esc to step back. Peek (over the note) or
  pinned (above it): Ctrl+Shift+P. Resize with Ctrl+Alt+↑/↓.
- **Panels**, Ctrl+1 to Ctrl+6:
  - **Authorities**: the cases (with their citations), legislation (with sections) and secondary sources in
    the note, how often each appears, a jurisdiction filter; Enter goes to the next place; → finds every note
    citing it, cites it again, or confirms or merges an unsure find. Opening the Docket with the cursor on a
    case name goes straight to it.
  - **Outline**: jump to a heading; Alt+↑/↓ moves a section, Alt+←/→ changes its level; case briefs list
    Facts, Issues, Held, Ratio and Obiter and add a missing one.
  - **Units**: pinned and recent notes, then subjects and topics (your folders); create, rename, move, pin,
    archive and delete from the keyboard.
  - **Cite**: build an AGLC4 citation (cases, legislation, articles, books) and insert it as a footnote; it
    works out the full citation, Ibid or "(n X)" from the footnotes already there.
  - **Homebase**: what is in it, and export a note to Markdown or HTML after a confirmation, with comments,
    properties or names you list removed or blacked out.
  - **Layout**: presets (Single, Brief + Source, Revision, Exam), saved layouts and the open panes.
- **Actions on any note** (→): open beside, links to and from it, mentions not yet linked (→ turns one into
  a link), pin, rename, move, copy, archive, delete, and every action plugins add (Export to Word …).
- **Tiling from the keyboard**: Ctrl+\ split right, Ctrl+Shift+\ split down, Ctrl+Alt+arrows move between
  panes, Ctrl+Alt+Shift+arrows move the tab, Ctrl+Alt+[ ] - = resize (⌘⌃arrows on macOS), Ctrl+Shift+=
  even sizes, Ctrl+Shift+Enter zoom, Ctrl+Shift+T reopen a closed tab. The same note in two panes stays in
  step as you type.
- **Gone**: the sidebars (Files, Search, Tags, Backlinks, Outgoing links, Outline), the icon strip, the command
  palette and quick switcher. Their shortcuts open the Docket where each feature now lives. The AGLC4 page
  preview and version history open as normal tabs.
- **Faster with big homebases**: opening a note took seconds with thousands of notes (links were resolved
  by scanning every file); now milliseconds. Searching 10,000 notes takes a few milliseconds a keystroke.
- **Fixed**: a wide empty band between side-by-side panes; shortcuts with Shift and punctuation (Ctrl+Shift+\)
  never matched.
- **Privacy**: logs never contain note text, note paths or searches (checked on every build). The search
  index is kept in memory only.
- **Plugin API**: `registerCommand`, `registerDocketPanel`, `registerSearchProvider`, `registerResultAction`;
  commands gain `when`, `run(ctx, args)`, `section`, `aliases`, `keywords`, `context`, `confirm`,
  `requiresUnlocked`. Plugins written for sidebars still load: their views open as tabs and ribbon buttons
  become commands.

## v0.4.0

- **Search.** A search pane (Ctrl/Cmd+Shift+F, or the search tab in the left sidebar) finds text in every
  note: all the words, `"exact phrases"`, `-excluded` words, `path:` and `tag:` filters, match case. Results
  show each matching line; click to go there.
- **Backlinks and outgoing links.** The right sidebar shows which notes link to the open note, with the
  line each link is on, and notes that mention it without a link (one click makes it a link); and where the
  open note links to, including links to notes not written yet.
- **Tags and outline.** Every tag with its count, nested by `/` (click to search for it); the open note's
  headings, with the one the cursor is under marked.
- **Link completion.** Type `[[` for notes and files by name, then `#` for headings.
- Suggestions open when you type, not when a plugin or a command changes the text.
- **Hotkeys.** Settings → Hotkeys lists every command: add a hotkey by pressing it, remove one, or go back
  to the default. Clashes are flagged. Saved per homebase in `.quire/hotkeys.json`.
- **Vim mode.** Settings → Editor → Vim key bindings (codemirror-vim, MIT): modes, motions, operators,
  `:w` to save, `:q` to close the tab, `:wq`. The modeline badge shows NORMAL, INSERT, VISUAL.
- Auto-pair brackets now applies to open notes straight away.
- **Attachments.** Paste a picture (a screenshot, say) or drop files into a note: they are saved in the
  attachments folder (Settings → Files and links; the homebase's `attachments/` by default, or beside the
  note) and embedded (`![[picture.png]]`) or linked. A note dragged from the file tree becomes a link.
- **Embeds.** Pictures show under their `![[…]]` (or `![](…)`) line in the editor, at a width with
  `![[picture.png|300]]`. In the reading view `![[Note]]` and `![[Note#Heading]]` show the note or section
  in a framed box; other files show as a card. API: `fileManager.getAvailablePathForAttachment`.
- **Live preview**, on by default: Markdown is shown formatted while you write — headings without `#`,
  bold and italics without their marks, links as their text (click to open), bullets, task boxes you can
  tick, quotes and rules. The lines holding the cursor or a selection, and `%% comments %%`, show the
  Markdown as written. Footnotes are left as written. Turn it off in Settings → Editor, or with "Toggle
  live preview / source mode".
- **Spellcheck, offline.** Misspelled words are marked as you write; right-click for suggestions, "Add to
  dictionary" (saved in `.quire/dictionary.txt`) or "Ignore". English (Australia) by default, or British or
  US English (Settings → Editor → Spelling). Code, links, web addresses, frontmatter and — unless turned on
  — footnotes are not checked. The dictionaries ship with Quire; the browser's own spellchecker, which
  downloads dictionaries, stays off. **Legal terms** (on by default) accepts Latin legal terms, AGLC
  abbreviations (eg, ie, cf, ibid, sch, reg) and legal words general dictionaries lack (extinguishment,
  justiciable, estoppel …).
- **Editor menu.** Right-click in a note for spelling, cut, copy, paste and select all; plugins can add
  items through the `editor-menu` event.
- **Licences.** Settings → About → Licences shows the licences of every library, icon set and dictionary
  Quire includes.

## v0.3.0

- **Settings search.** A search box above the settings pages finds settings on every page, plugins'
  included; the results are the settings themselves, ready to change.
- **Contrast guard.** Every text colour is checked against the surface it is shown on (WCAG AA) whatever
  the palette or accent, and adjusted only where it falls short (modeline badge and key labels in some
  light palettes).
- **Ribbon.** App actions and plugin actions are separate groups.
- **Screenshot checks.** `npm run shots` is repeatable, `npm run shots:diff` compares with reference
  images, and a CI workflow runs tests, the smoke test and the comparison on every push.

## v0.2.0

- **Homebase.** The folder of notes is now called a homebase everywhere in the app (welcome screen,
  commands, settings, dialogs). `--homebase=<folder>` opens one directly. The plugin API keeps
  `app.vault`, with `app.homebase` as an alias.
- **Theming.** Settings → Appearance: 16 palettes for dark and light mode (from DoomEsque), accent colour,
  interface/text/monospace fonts, text size, density (compact, comfortable, spacious), icon set and
  weight, installed CSS themes (`.quire/themes/`) with a starter template, and CSS snippets
  (`.quire/snippets/`). Themes and snippets that would load anything from outside the app are refused.
  Plugin API: `app.customCss`, `Plugin.registerPalette`, `ColorComponent` / `Setting.addColorPicker`.
- **Icons.** Phosphor (MIT) replaces Lucide as the default icon set, in four weights; Lucide stays as an
  option and as the fallback. Plugins still use Lucide names. See docs/design/icons.md.
- **Design.** A polish plan for spacing and alignment (docs/design/polish-plan.md), and `npm run shots`
  to capture every surface for review.
- **Polish.** The stylesheet is rebuilt on design tokens (4px spacing grid, four UI text sizes, fixed row,
  control and band heights), enforced by a lint in `npm test`. Tab strips and header lines line up across
  all three columns; file and folder names share a column; one row style for menus, palette and
  switcher; settings controls in one column with a title bar; a focus ring everywhere; notices at the
  bottom right; the modeline badge shows the mode. An empty tab is reused instead of left behind.

## v0.1.0

First release of Quire: Markdown notes in plain files, entirely offline, extensible with plugins.

- **Offline by construction.** Every network request from the app or a plugin is cancelled by the app
  itself; the page's security policy blocks connections and `eval`; no updates, telemetry or crash
  reports. An offline audit runs on every build.
- **Notes.** Vaults are ordinary folders. File explorer, tabs and splits, Markdown editor with
  `[[links]]`, footnotes and frontmatter, reading view, command palette, quick switcher, link updates on
  rename.
- **Plugins.** A plugin API (`@quire/api`) for commands, views, settings and editor extensions. Vault plugins go in `<vault>/.quire/plugins/`.
- **AGLC4 Citations** built in (1.16.0): live checking with fixes, next-element
  suggestions, footnote pane, Word and HTML export with real footnotes, page preview, Word import,
  version history and paragraph guides.
- **DoomEsque look**: doom-crisp dark and light palettes, modeline, Treemacs file tree, Org-style headings.

Known limitations: spellcheck is off (Electron's dictionaries are downloaded from the web); the macOS
build is not notarised (see the release notes to open it).
