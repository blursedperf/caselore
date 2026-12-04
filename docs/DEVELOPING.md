# Working on Obiterism without publishing

Changes are made on a branch and tried at three levels, quickest first. Nothing reaches the public downloads or the
website until a version tag (`v0.27.0`) is pushed: a branch, a test build or a beta never changes them.

| Level | What you get | Time | Public? |
|---|---|---|---|
| 1. From source | The app, running your branch on this Mac | Seconds | No |
| 2. Test installers | Signed, notarised installers of your branch, as a release would make them | 20–40 min | No |
| 3. A beta | A GitHub pre-release others can download | 20–40 min | Only by its link |
| 4. A release | The public downloads and the website | 20–40 min | Yes |

## 1. From source, on your Mac

```bash
cd ~/directory-containing-git-clone
git checkout master && git pull
git checkout -b my-change          # one branch per feature or fix

npm start                          # build and open Obiterism from source
npm start -- --homebase="$HOME/Obiterism test"   # or open a homebase kept for testing
```

- **Settings of its own.** Run from source, Obiterism keeps its settings in a separate *Obiterism Dev* folder, so
  your installed copy's recent homebases, hotkeys and What's new are never touched.
- **Your notes are real files.** A change being tried can edit any homebase it opens, so try risky changes in a
  test homebase: *Try the example homebase*, or a copy of a real one.
- **Checks**, before calling a change done (the same ones a release needs):

  ```bash
  npm test        # types, style rules, unit tests, build, offline audit
  npm run smoke   # the app driven end to end
  ```

Change, `npm start` again, repeat. Commit on the branch as you go.

## 2. Test installers of a branch (nothing published)

When you want the real thing (an installed app, the Mac build signed and notarised, Linux packages):

```bash
git push -u origin my-change
gh workflow run ci.yml --ref my-change        # tests and screenshots on GitHub
gh workflow run release.yml --ref my-change   # installers; without a tag nothing is published
gh run list --workflow release.yml --limit 1  # its id; watch it with: gh run watch <id>
gh run download <id> -n quire-macos -D ~/Downloads/obiterism-test   # Linux: quire-linux-x64 or quire-linux-arm64
```

Open the `.dmg` from `~/Downloads/obiterism-test` and drag Obiterism to Applications as usual. It replaces the
installed copy and uses your normal settings (Obiterism keeps a backup of them whenever the version changes); your
notes are untouched. To go back, install the latest release from the website.

If CI's screenshots job fails because screens changed on purpose, update the references as `CLAUDE.md` describes.

## 3. A beta, for others to try (optional)

A tag with a hyphen is a beta: GitHub makes it a **pre-release**, the website and the *Latest* download stay on the
last real release, and its notes are the changelog's *Unreleased* section. Share its link with the people trying it.

```bash
node scripts/set-version.mjs 0.27.0-beta.1   # every place the version is written (iOS gets 0.27.0)
git commit -am "Beta 0.27.0-beta.1"
git push
git tag -a v0.27.0-beta.1 -m "Obiterism 0.27.0 beta 1"
git push origin v0.27.0-beta.1
```

The next beta is `0.27.0-beta.2`; when it is ready, release `0.27.0`.

## 4. A release

When the branch is ready: merge it into `master` and release, as `CLAUDE.md` (Releasing) sets out. The version is set
with `node scripts/set-version.mjs 0.27.0`; turn *Unreleased* in `CHANGELOG.md` into `## v0.27.0`, then tag. The tag
publishes the installers and updates the website.

## iPhone

Builds go to TestFlight, which only the testers you add can install (the steps only the owner can do are in
`docs/mobile/PLAN.md` §4). The App Store version changes only when a build is submitted and passes review.
