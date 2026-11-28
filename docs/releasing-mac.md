# Signing and notarising the macOS app

Releases built by `.github/workflows/release.yml` are signed with the **Developer ID Application** certificate and
notarised by Apple when all five secrets below are set, so macOS opens Obiterism without a warning and without the
`xattr` command. Until they are set, the Mac build is signed ad hoc, as before.

Team: **XF395R55W7** (the same team as the iPhone app).

## 1. The Developer ID certificate (once; it lasts five years)

1. Xcode → Settings → Accounts → choose the team → **Manage Certificates…** → **+** → **Developer ID Application**.
2. Keychain Access → login → My Certificates → right-click **Developer ID Application: …** → **Export…** → save as
   `developer-id.p12` with a strong password.

## 2. An App Store Connect API key, for notarising (once)

App Store Connect → Users and Access → Integrations → **App Store Connect API** → Team Keys → **+**, name it
"Obiterism notarisation", access **Developer**. Download the `.p8` file (it can be downloaded only once) and note
its **Key ID** and the **Issuer ID** at the top of the page.

## 3. The secrets on GitHub

From the repository folder, with the files from steps 1 and 2:

```bash
base64 -i developer-id.p12 | gh secret set MAC_CERT_P12_BASE64
gh secret set MAC_CERT_PASSWORD            # the .p12 password, typed at the prompt
gh secret set APPLE_API_KEY_P8 < AuthKey_XXXXXXXXXX.p8
gh secret set APPLE_API_KEY_ID             # the Key ID
gh secret set APPLE_API_ISSUER             # the Issuer ID
```

Then delete the `.p12` and `.p8` files from the disk, or keep them in a password manager.

## 4. Check it

Run the release workflow on a branch (Actions → Release → Run workflow), download the macOS `.dmg` from the run's
artifacts, and on a Mac:

```bash
spctl -a -vvv -t install Obiterism-*-mac-arm64.dmg      # "accepted, source=Notarized Developer ID"
```

Once a signed release is out, remove the `xattr` step from the release notes (`release.yml`), the README and
`site/download.md`.

# The Mac App Store build (in progress)

The App Store build is Electron's `mas` build, in Apple's sandbox (`build/entitlements.mas.plist`: only the folders
the user chooses, and bookmarks to reach them again; no network). `src/main/sandbox.ts` keeps a security-scoped
bookmark for each homebase chosen in the Open dialog and uses it before the homebase is opened; outside the App Store
build it does nothing. The example homebase goes into the app's own container there.

**Not yet tested in the sandbox**: a sandboxed build signed for development only launches with a development
provisioning profile embedded (without one, macOS refuses it: "Launchd job spawn failed", error 163).

## What it needs from the developer account

1. **The app's identifier** registered (Certificates, Identifiers & Profiles → Identifiers), with the **App Groups**
   capability, group `XF395R55W7.io.github.blursedperf.obiterism`. The identifier is permanent once an app is
   uploaded: settle the name and identifier first.
2. **A Mac development provisioning profile** for it and this Mac, saved as
   `packages/app/build/embedded.provisionprofile.dev` (not committed). Then, to try the sandboxed app locally:

   ```bash
   cd packages/app
   npx electron-builder --config electron-builder.json --publish never --mac mas-dev --arm64 \
     -c.masDev.provisioningProfile=build/embedded.provisionprofile.dev
   release/mas-dev-arm64/Obiterism.app/Contents/MacOS/Obiterism --smoke
   ```

3. For the store: **Apple Distribution** and **Mac Installer Distribution** certificates, a **Mac App Store
   provisioning profile**, and the app's record in App Store Connect. The release workflow will build the `mas`
   target with them (`-c.mas.provisioningProfile=…`) and upload it with the API key from step 2 above.
