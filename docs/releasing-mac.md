# Signing and notarising the macOS app

Releases built by `.github/workflows/release.yml` are signed with the **Developer ID Application** certificate and
notarised by Apple when all five secrets below are set, so macOS opens Caselore without a warning and without the
`xattr` command. Until they are set, the Mac build is signed ad hoc, as before.

Team: **XF395R55W7** (the same team as the iPhone app).

## 1. The Developer ID certificate (once; it lasts five years)

1. Xcode → Settings → Accounts → choose the team → **Manage Certificates…** → **+** → **Developer ID Application**.
2. Keychain Access → login → My Certificates → right-click **Developer ID Application: …** → **Export…** → save as
   `developer-id.p12` with a strong password.

## 2. An App Store Connect API key, for notarising (once)

App Store Connect → Users and Access → Integrations → **App Store Connect API** → Team Keys → **+**, name it
"Caselore notarisation", access **Developer**. Download the `.p8` file (it can be downloaded only once) and note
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
spctl -a -vvv -t install Caselore-*-mac-arm64.dmg      # "accepted, source=Notarized Developer ID"
```

Once a signed release is out, remove the `xattr` step from the release notes (`release.yml`), the README and
`site/download.md`.
