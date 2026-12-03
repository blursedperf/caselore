# Homebases and subjects

## Homebases

A **homebase** is a folder of notes: ordinary `.md` files and their attachments, which any other app can open. Keep
one for everything, or one per year or subject. Obiterism keeps its own settings for a homebase in a hidden `.obiterism`
folder inside it, so a homebase can be copied, backed up or synced (iCloud, Syncthing, a USB stick) as one folder.

A folder of Markdown notes you already have opens as a homebase as it is.

| | |
|---|---|
| **⌘⇧O**, or the homebase's name at the bottom left | Switch homebase: your recent ones, *Open a folder*, *Create a new homebase*, *Open the example homebase* |
| *Remove a homebase from this list* | Takes it off the list; the folder is not touched |

### Starting a new homebase

**Create a new homebase** asks which panels it should start with:

- **Legal**: Subjects, Authorities, Outline, Cite, Homebase and Layout, for law notes with AGLC4 citations.
- **Generic**: Files and Folders, Homebase and Layout. The others are hidden, not gone, and can be shown later.
- **Your own templates**: set up a homebase's panels the way you like them, then run **Save this homebase's panels as
  a template…**. Every new homebase can then start the same way, with the folders its panels show already made.

### The example homebase

**Try the example homebase** copies sample law notes into *Obiterism example* in your Documents: a topic summary, a
case brief, a lecture note with a recording and timestamps, a reading with page links and quotes, and an exam
checklist, in Torts and Contracts subjects. Change anything; opening it again opens your copy.

## Your notes on your Mac and iPhone (iCloud Drive)

::: warning Set your homebase folder to Keep Downloaded on every device
When your homebase is saved in iCloud Drive, you **should set the homebase folder to Keep Downloaded on every Mac,
iPhone and iPad** that uses it:

- **macOS (Finder):** right-click your homebase folder → **Keep Downloaded**.
- **iPhone and iPad (Files app):** long-press your homebase folder → **Keep Downloaded**.

Otherwise, macOS and iOS may offload files to the cloud to save space, which can cause slow opening, incomplete search
indexing, or unavailable notes when you are offline (such as in an exam room or on a plane).
:::

To have the same notes on your Mac, iPhone and iPad, keep the homebase in Obiterism's own folder in **iCloud Drive**
(*iCloud Drive › Obiterism*, with the app's icon in Files and Finder). Apple's iCloud does the syncing, as it does for
any file there; Obiterism itself never goes online.

1. **On your iPhone or iPad:** *Create a new homebase*, give it a name, and choose **Create**. It is made in
   *iCloud Drive › Obiterism*. (*Choose Another Folder…* puts it anywhere else instead.)
2. **On your Mac:** it appears in the list on the welcome screen, and in *Switch homebase* (⌘⇧O), by itself:
   open it. A homebase made on the Mac goes in the same folder: *Create a new homebase* opens it first.
3. **Another iPhone or iPad** signed in to the same iCloud lists it in the same way.
4. **On every device:** mark that homebase folder as **Keep Downloaded** in Finder (Mac) and Files (iPhone/iPad).

iCloud Drive must be on (Settings → your name → iCloud → iCloud Drive; on the Mac, System Settings). Notes you
already keep elsewhere in iCloud Drive work too: *Open a folder as a homebase* and choose them (and set that folder to
**Keep Downloaded** on each device as well).

What to expect:

- **Changes arrive by themselves.** A note changed on one device appears on the other once iCloud has carried it
  across, usually within seconds when both are online. Obiterism notices while it is open, and when you come back
  to it.
- **Keep files downloaded locally.** iCloud may otherwise keep some files only in the cloud to save space. Setting the
  homebase folder to **Keep Downloaded** on each device ensures every note, attachment and setting stays ready offline;
  if any file was still offloaded, Obiterism asks iCloud for it when it sees it and indexes it once it arrives.
- **Nothing is lost when a note changes in two places at once.** On iPhone and iPad, if a note changed on another
  device while you were editing it, Obiterism saves yours beside it as *Note (conflict date)*; when iCloud has kept
  two versions of a note, it shows you both and lets you choose which to keep. On the Mac, iCloud itself keeps the
  other version as a separate file beside the note.
- **Locked notes stay locked.** They are encrypted before they are saved, so iCloud only ever stores the encrypted
  file. File and folder names are not encrypted.
- **Settings travel with the homebase**: its panels, templates and themes live in its hidden `.obiterism` folder, which
  syncs with the notes. Each kind of device keeps its own arrangement of panes.

Other sync services that keep a folder in step (Syncthing, Dropbox, OneDrive) work the same way on the Mac.

## Subjects and topics

The **Subjects** panel lists the folders you mark as **subjects** and **topics**, with their notes, so readings
folders, attachments and scratch notes stay out of the way. Mark a folder with **→** on it, here or in Homebase ›
Files. Marks follow a folder that is renamed or moved, and the folders themselves are not changed.

![The Subjects panel: the Torts subject, its Negligence topic and their notes](/screenshots/37-subjects-locked-note.png){.shot}

In the panel:

| Keys | |
|---|---|
| **N** / **T** | New note / new topic in the selected subject |
| **F2** | Rename |
| **Delete** (⌘⌫ on a Mac) | Delete (asks first, and says how many notes a folder holds) |
| **→** | Pin, move, archive, lock and the rest |

Your pinned and recent notes are at the top. The header of each note shows its subject › topic; clicking it opens
Subjects there.

## Homebase › Files

The **Homebase** panel shows every file and folder as a tree, with an icon for each kind (note, PDF, recording,
picture). **N** and **F** make a note or folder where you are; drag a file or folder onto another folder to move it,
and every link to it is updated.
