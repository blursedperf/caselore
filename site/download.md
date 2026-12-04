# Download and install

Obiterism is free, for macOS, Windows and Linux. It needs no account and never connects to the internet, so it works the
same on a plane, in an exam room or at home.

::: info Obiterism is in beta
It is stable enough to use every day, and new features and fixes arrive often. Your notes are ordinary files in your
own folder, so nothing is locked in, but keep a backup of them, as you would with any app. If something goes wrong,
please [report it on GitHub](https://github.com/blursedperf/obiterism/issues).
:::

::: warning Using iCloud Drive for your homebase?
Set your homebase folder to **Keep Downloaded** on **every device** (Finder on macOS: right-click → **Keep
Downloaded**; Files on iPhone/iPad: long-press → **Keep Downloaded**) so iCloud never offloads your notes or settings
to the cloud. See the [iCloud Drive guide](./guide/homebases#your-notes-on-your-mac-and-iphone-icloud-drive).
:::

<DownloadButtons />

## macOS

1. Download the `.dmg` for your Mac: **Apple Silicon** for a Mac with an M1 chip or later, **Intel** for older Macs.
   (Not sure? Apple menu → About This Mac: it says *Chip* for Apple Silicon and *Processor* for Intel.)
2. Open the `.dmg` and drag **Obiterism** into **Applications**.
3. Open Obiterism from Applications. It is signed and notarised by Apple, so it opens like any other app.

   ::: details An older version (0.26.3 or earlier) will not open?
   Versions before 0.26.4 were not notarised, so macOS refuses them the first time. Download the latest version
   instead, or click **Done** on the warning, then **Open Anyway** in System Settings → Privacy & Security.
   :::

## Windows

1. Download the installer for your PC: **Windows** for most PCs (x64), **Windows on ARM** for an ARM PC such as one
   with a Snapdragon chip. (Not sure? Settings → System → About: *System type* says *x64-based* or *ARM-based*.)
2. Open the `.exe`. Obiterism installs for your Windows account, with no administrator needed, and opens. It is in
   the Start menu and on the desktop from then on.

   ::: details Windows says it "protected your PC"?
   Obiterism isn't code-signed for Windows yet, so SmartScreen warns about it the first time. Choose **More info**,
   then **Run anyway**. You can check the download first: see [Checking a download](#checking-a-download).
   :::

Obiterism works on Windows 10 and 11. To remove it: Settings → Apps → Installed apps → Obiterism → Uninstall. Your
notes stay in your homebases, and your settings stay in `%APPDATA%\Obiterism`.

## Linux

Pick the package for your system. Each comes for ordinary PCs (x86-64) and for ARM (arm64). Releases up to 0.25.4
came out under the app's earlier name, so their files start `Docketeer-` instead of `Obiterism-`.

| System | Download | Install |
|---|---|---|
| Any distribution | AppImage | `chmod +x Obiterism-*.AppImage`, then run it |
| Debian, Ubuntu, Mint | `.deb` | `sudo apt install ./Obiterism-*.deb` |
| Arch, Omarchy | `.pacman` | `sudo pacman -U Obiterism-*.pacman` |

## Not yet available

- **iPhone and iPad**: coming to the App Store. It opens the same homebases as your Mac, kept in sync by
  [iCloud Drive](./guide/homebases#your-notes-on-your-mac-and-iphone-icloud-drive).

## Checking a download

Every release lists SHA-256 checksums in `SHA256SUMS.txt` (under *Other downloads* above), and the installers are
built by GitHub Actions straight from the source, with build attestations. To check a file on macOS or Linux:

```bash
shasum -a 256 Obiterism-*.dmg      # macOS; on Linux: sha256sum Obiterism-*.AppImage
# then compare with the line for that file in SHA256SUMS.txt
```

On Windows, in PowerShell:

```powershell
Get-FileHash .\Obiterism-*-win-x64.exe   # compare the Hash with the line for that file in SHA256SUMS.txt
```

## Updating

Download the new version and install it over the old one. Your notes are in your own folder and your settings are
kept: nothing is lost. Obiterism does not check for updates by itself (that would mean going online), so watch the
[releases page](https://github.com/blursedperf/obiterism/releases) or this site for new versions.
