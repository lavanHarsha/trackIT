# trackIT — A Local-First YouTube Analytics Extension

trackIT is a local-first Chrome extension for personal viewing analytics, timestamp notes, learning collections, and time allowances.

## Install locally

1. Run `npm ci`, `npm test`, and `npm run build`. In Windows PowerShell, use `npm.cmd` if the execution policy blocks `npm.ps1`. Use Node.js 20.19+, 22.12+, or a newer supported release.
2. Open `chrome://extensions`, enable **Developer mode**, and select **Load unpacked**. Choose the `dist` folder.
3. Open the toolbar popup, choose a playback mode, and select **Agree and start tracking**. Reload YouTube tabs that were open when the extension was installed.
4. Open **Dashboard** for the five main views. Open the live side panel from the popup or use **Alt+Y** when the shortcut is available.

[Windows walkthrough, local smoke test, and first Git push](./LOCAL_TESTING.md)

## What’s in 1.0.2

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

In **Budgets & Settings**, export or replace a full JSON backup, export a CSV activity log, or import Google Takeout’s `watch-history.json`. Takeout adds dated history without measured playback. Free history limits apply to what you can browse in the dashboard. Local JSON and CSV exports include the complete recorded history. Viewing history stays local by default. [Privacy policy](./PRIVACY.md)

## Configure Polar and package the release

Without publisher configuration the extension runs in Free mode. Set the three public values listed in [.env.example](./.env.example) in `.env.production`. Use `.env.polar-sandbox` and `npm run build:sandbox` for a sandbox build. Put your public policy URL and device activation setting in [publisher.config.json](./publisher.config.json). The license is rechecked after seven days and can remain active for up to 14 days from its last successful validation when offline.

Run `npm run package` to rebuild and verify `release/trackit-1.0.2.zip`. See the [deployment checklist](./DEPLOYMENT_CHECKLIST.md) for publisher setup, Store disclosures, and manual QA.
# trackIT
