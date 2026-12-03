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
5. Play at 2× for about 20 seconds. The Overview should gain roughly 20 seconds of watch time and 20 seconds of speed savings. Then open the **Live side panel**, save a timestamp note, and click its time. The player should seek back to that position. Open **Dashboard** and check the video, note, and channel in **Library** and **Channels & Topics**. Use today's date range if older activity makes the totals hard to see.
6. Open a second or third YouTube tab. Verify that **Foreground only** counts the active YouTube tab. Play a Short for two unattended loops, verify tracking pauses, interact with the page, then swipe to another Short. Verify both Short titles appear separately and feed browsing has its own total. Pause tracking and verify the timer stops.
7. In **Learning Studio**, create the Free collection and optionally link a playlist. Play a lesson through that playlist and confirm it appears automatically. In **Library** open a video and change **Learning activity** to check the explicit classification override.
8. In **Budgets & Settings**, enable **Measure ad playback time**, then play a video where YouTube actually delivers an ad. With ad blocking off, check that a confirmed ad adds only to the ads total. Switch between **Refined** and **Classic** and reopen the popup to verify the setting persists. Open **Overview → Reports & Wrapped** to select a report date and compare the recap with Overview.
9. Use **Budgets & Settings → Export Data** to download a JSON backup, then use **Export CSV** to download the activity log. Test restore or confirmed deletion in a spare Chrome profile so you can retain your regular viewing history.

[Chrome's guide to loading and reloading unpacked extensions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world) · [Full manual QA](./DEPLOYMENT_CHECKLIST.md#6-verify-the-production-build-in-a-clean-chrome-profile)

Repeat steps 1–8 in desktop Edge at `edge://extensions` and desktop Brave at `brave://extensions`. In Brave, turn Shields off for the test page only if you need YouTube to deliver an ad. If a browser opens the live companion in a tab, return to the source YouTube tab while using **Foreground only**. Each browser and profile uses its own archive.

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
4. Repeat local QA with the configured production build. Run `npm.cmd run package` to create `release/trackit-1.1.1.zip`. Use the generated ZIP and [trackIT store listing artwork](./store-listing/) when you are satisfied with testing. [Chrome Web Store submission process](https://developer.chrome.com/docs/webstore/publish)

[Deployment checklist and copy-paste Store disclosures](./DEPLOYMENT_CHECKLIST.md)
