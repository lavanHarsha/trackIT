# trackIT — A Local-First YouTube Analytics Extension

trackIT is a local-first Chromium extension for personal viewing analytics, timestamp notes, learning collections, and time allowances.

## Install locally

1. Run `npm ci`, `npm test`, and `npm run build`. In Windows PowerShell, use `npm.cmd` if the execution policy blocks `npm.ps1`. Use Node.js 20.19+, 22.12+, or a newer supported release.
2. Open `chrome://extensions`, `edge://extensions`, or `brave://extensions`, enable **Developer mode**, and select **Load unpacked**. Choose the `dist` folder.
3. Open the toolbar popup, choose a playback mode, and select **Agree and start tracking**. Reload YouTube tabs that were open when the extension was installed.
4. Open **Dashboard** for the five main views. Open the live side panel from the popup or use **Alt+Y** when the shortcut is available.

[Windows walkthrough, local smoke test, and first Git push](./LOCAL_TESTING.md)

## What’s new in 1.2

- Agency Score is opt-in. It groups known video start sources into Sought, Offered and Served, shows unidentified time separately, and lets you reassign sources in Settings.
- Background playback and Picture-in-Picture have separate totals. Average seconds per Short visit and the longest foreground Shorts playback streak describe observed viewing behaviour. Pro adds unique completion by video length, newly discovered channel share, channel concentration and faded favourites.
- Topics have labelled share bars. Edit individual categories from a video’s Library detail. Wrapped has weekly, monthly and yearly cards.
- Local archives use authenticated encryption. Indexed media and channel identifiers are encrypted for equality lookup. Timestamps and opaque technical keys remain available to the database for range queries. No cloud account is required.

## Features introduced in 1.1

- Shorts playback follows the active reel or shared player, keeps feed browsing separate, and pauses watch-time accounting after two unattended loops.
- Learning Studio counts explicitly marked videos, collection lessons, educational channels, and educational topics. One ordered collection is included in Free. Linking a YouTube playlist adds lessons previously observed from that playlist and appends new lessons as you watch them through the playlist.
- Overview shows time saved at faster speeds. Enable optional ad measurement in **Budgets & Settings** to see a separate ad timer. Savings measure the observed portion at the current rate against the same portion at 1×. Watching a one-hour video fully at 2× takes 30 minutes and saves about 30 minutes.
- Wrapped uses local viewing sessions to build rolling weekly, calendar monthly, and Pro yearly reports. Pro adds top-10 rankings by measured time and playback visits, Music video rankings, return-visit share, and speed savings after measured ads.
- **Appearance → Refined (ink and sand)** uses navy and warm paper with a larger watch-time card. **Classic (green)** restores the green appearance. The live companion can open in a tab if a Chromium browser cannot open the native side panel.

The Chromium build targets desktop Chrome, Edge, and Brave. Firefox uses a different background and sidebar API, and Safari needs its own packaging and browser verification. [Edge sidebar API](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/sidebar) · [Brave extension help](https://support.brave.app/hc/en-us/articles/360017909112-How-can-I-add-extensions-to-Brave) · [Firefox background support](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background) · [Safari packaging](https://developer.apple.com/documentation/safariservices/packaging-a-web-extension-for-safari)

## Five original development phases

| Phase | Delivered |
| --- | --- |
| 1. Tracking | Wall-clock playback, speed and seek handling, foreground/background/PiP modes, separate browsing and Shorts activity, YouTube SPA navigation, crash recovery, and local storage. |
| 2. Live companion | Toolbar statistics, side-panel session timeline, pause and resume, budget progress, timestamp notes and bookmarks, seek-to-note, export, and deletion. |
| 3. Analytics | Date presets and custom comparisons, watch-versus-browse charts, day and hour patterns, an activity calendar, Shorts and viewing sessions, channel profiles and comparisons, topic trends, editable classification, and opt-in BYOK classification. |
| 4. Archive and focus | Faceted history and note search, exact-position resume, video comparison, favorites, watch later, personal tags, learning statistics, ordered collections, Markdown export, daily/weekly goals, channel and category caps, nudges and playback pause, reports, and privacy-filtered Wrapped PNG cards. |
| 5. Release | First-run consent, a 30-day Free history window and 25 Free timestamp slots, Polar license lifecycle, full JSON backup and restore, CSV export, Takeout JSON import, optional BYOK report summaries, a 100,000-segment test, and a verified Web Store ZIP. |

[Development progress](./PROGRESS.md) records implementation and verification. The [master specification](./youtube_intelligence_master_spec.md) defines the five phases.

## Timing and privacy

The observer samples the player locally and sends checkpoints about every five seconds and at transitions. It writes to the extension’s IndexedDB through the worker because a content script’s IndexedDB belongs to its host page. A browser crash can lose observations since the last checkpoint. Browsing requires a focused YouTube tab and expires after one minute without interaction. Playback-inclusive mode can accumulate simultaneous playback from multiple players. [Chrome extension storage documentation](https://developer.chrome.com/docs/extensions/develop/concepts/storage-and-cookies)

The first measured playback, active browsing, or opted-in ad time opens a viewing session. Activity continues the same session if it arrives within the configured inactivity gap, which defaults to 20 minutes. The session ends at its last recorded activity. Elapsed session time includes breaks between records. The Shorts feed also has a separate activity grouping with a five-minute gap.

Storage is local to the browser profile and extension ID. **Budgets & Settings → Your local data** shows the browser’s storage estimate, its IndexedDB breakdown when available, and the number of recorded segments. The estimate varies with activity, notes, imports, browser indexes, and storage accounting. Polar receives license data if used. Optional AI sends the titles, channels, or report metrics you explicitly select to the chosen provider.

In **Budgets & Settings**, export or replace a full JSON backup, export a CSV activity log, or import Google Takeout’s `watch-history.json`. Takeout adds dated history without measured playback. Free history limits apply to what you can browse in the dashboard. Local JSON and CSV exports include the complete recorded history. Viewing history stays local by default. [Privacy policy](./PRIVACY.md)

## Configure Polar and package the release

Without publisher configuration the extension runs in Free mode. Set the public values listed in [.env.example](./.env.example) in `.env.production`. Use `.env.polar-sandbox` and `npm run build:sandbox` for a sandbox build. Put your public policy URL and device activation setting in [publisher.config.json](./publisher.config.json). The license is rechecked after seven days and can remain active for up to 14 days from its last successful validation when offline.

Run `npm run package` to rebuild and verify `release/trackit-1.2.0.zip`. See the [deployment checklist](./DEPLOYMENT_CHECKLIST.md) for publisher setup, Store disclosures, and manual QA.
