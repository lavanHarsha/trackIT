# Local testing and first push for trackIT

## 1. Build on Windows

From PowerShell in the project folder, run:

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run build
```

`npm.cmd ci` installs the locked dependencies. The build writes the unpacked Chrome extension to `dist/` and runs the manifest, CSP, permission, and credential checks. Node.js and npm are needed to build. Free mode uses your browser's local database and works with the default configuration.

## 2. Load and exercise the extension

1. In Chrome open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select this project's **dist** folder.
2. If you previously installed an unpacked build from the same directory, use **Reload** on its card. This keeps the same Chrome extension ID and local archive. Refresh any already-open YouTube tabs after every extension reload. A different extension ID or Chrome profile gets separate storage. Use a JSON backup to move the archive.
3. Pin **trackIT** from Chrome's extensions menu. Open the popup, select **Foreground only**, then click **Agree and start tracking**.
4. Watch a regular YouTube video for about 20 seconds. Pause, seek ahead, then resume. The popup should count real playing time. Seeking should move the video position without adding time for the skipped portion.
5. Open the **Live side panel**, save a timestamp note, and click its time. The player should seek back to that position. Open **Dashboard** and check the video, note, and channel in **Library** and **Channels & Topics**. Use today's date range if older activity makes the totals hard to see.
6. Open a second or third YouTube tab. Verify that **Foreground only** counts the active YouTube tab. Play a Short, swipe to another one, and check the separate Shorts metrics. Pause tracking and verify the timer stops.
7. Use **Budgets & Settings → Export Data** to download a JSON backup, then use **Export CSV** to download the activity log. Test restore or confirmed deletion in a spare Chrome profile so you can retain your regular viewing history.

[Chrome's guide to loading and reloading unpacked extensions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world) · [Full manual QA](./DEPLOYMENT_CHECKLIST.md#6-verify-the-production-build-in-a-clean-chrome-profile)

## 3. Push the source to GitHub

If you are starting from this folder and it still has no Git repository, create an empty GitHub repository named `trackit`. In the project folder:

```powershell
git init -b main
git add .
git status --short
git diff --cached --stat
git commit -m "Prepare trackIT for local testing"
git remote add origin https://github.com/YOUR-USERNAME/trackit.git
git push -u origin main
```

Replace `YOUR-USERNAME` with your account or organization. If you already have a Git checkout and an origin, use your existing branch and remote. Review the staged files before committing. The ignore rules cover dependencies, builds, release ZIPs, and real env files. Keep private keys and personal exports out of Git. The checkout template and listing artwork belong in source control. [Adding local code to GitHub](https://docs.github.com/en/migrations/importing-source-code/using-the-command-line-to-import-source-code/adding-locally-hosted-code-to-github)

## 4. Prepare paid Pro and publication after local QA

1. If you want Pro at launch, create the **trackIT Lifetime Pro** sandbox product in Polar and attach a License Keys benefit. Copy [.env.example](./.env.example) to `.env.polar-sandbox` and fill the organization UUID, benefit UUID, and optional public checkout link. Run `npm.cmd run build:sandbox` and load `dist-sandbox/` in a separate Chrome profile. Test a sandbox checkout, key activation, a Pro feature, validation, and device deactivation. [Polar License Keys](https://polar.sh/docs/features/benefits/license-keys)
2. Host the updated [privacy policy](./PRIVACY.md) on a public HTTPS page, add your publisher and support details, and set its URL in [publisher.config.json](./publisher.config.json). Verify the live URL in the extension and reuse it for the Store listing.
3. Set production Polar values in `.env.production` if launching with paid Pro. If launching Free, you can leave that file absent. Customer license keys go in the extension's license form. The publisher env file accepts public values only.
4. Repeat local QA with the configured production build. Run `npm.cmd run package` to create `release/trackit-1.0.2.zip`. Use the generated ZIP and [trackIT store listing artwork](./store-listing/) when you are satisfied with testing. [Chrome Web Store submission process](https://developer.chrome.com/docs/webstore/publish)

[Deployment checklist and copy-paste Store disclosures](./DEPLOYMENT_CHECKLIST.md)
