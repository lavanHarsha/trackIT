# trackIT

A local-first Chromium extension for YouTube watch time analytics, timestamped notes, learning collections, and viewing budgets.

![trackIT Overview dashboard](./docs/screenshots/overview-sample.png)

<details>
<summary>More screenshots</summary>

![trackIT Library video detail with timestamp notes](./docs/screenshots/library-note-sample.png)

![trackIT live side panel](./docs/screenshots/sidepanel-sample.png)

</details>

*Screenshots show sample viewing data.*

## Features

- **Playback vs. browsing:** Tracks active video playback separately from browsing time, adjusts speed savings against `1×`, excludes seeks and paused time, and attributes time to one focused tab in Foreground-only mode (with optional background and Picture-in-Picture modes).
- **Shorts & ads:** Follows active Shorts reels, keeps feed browsing separate, stops counting after two unattended auto-loops, and offers opt-in anonymous ad duration tracking.
- **Agency Score:** Opt-in start-source tracking groups playback into *Sought*, *Offered*, and *Served* categories while discarding search terms and referring URLs.
- **Timestamp notes & side panel:** Save Markdown notes and bookmarks directly beside the player, click any timecode to seek back, and search notes in the Library.
- **Learning Studio:** Counts educational topics, tagged channels, and per-video overrides, with ordered collections linked to YouTube playlists.
- **Reports & Wrapped:** Activity charts, weekday/hour heatmaps, session comparisons, and rolling weekly, monthly, and yearly Wrapped summaries with channel and topic filters.
- **Encrypted local archive:** Stores history, notes, imports, and lookup indexes in extension-origin IndexedDB using Web Crypto + `@noble/ciphers` (`AES-GCM` and `AES-SIV`) with a non-exportable wrapping key.
- **Portable data:** Export full JSON backups or CSV logs offline, restore backups transactionally, import Google Takeout `watch-history.json` (stored separately as dated history without measured duration), or wipe all local data anytime.
- **Free & Pro:** Runs locally in Free mode with 30 days of dashboard history, 25 combined notes and bookmarks, 1 learning collection, and daily progress budgets. Full exports include all recorded history. When Polar licensing is configured, Pro unlocks full history, completion curves, channel habits, unlimited notes and collections, advanced goals with nudges/overlays, and yearly Wrapped PNG export.

## Supported browsers

Desktop **Chrome**, **Edge**, and **Brave** (Chromium 116+, Manifest V3). Firefox and Safari are not currently supported.

## Install

Requires Node.js 20.19+, 22.12+, or newer. On Windows PowerShell, use `npm.cmd` if execution policy blocks `npm.ps1`.

```bash
npm ci
npm run build
```

1. Open `chrome://extensions`, `edge://extensions`, or `brave://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the `dist/` folder.
3. Pin **trackIT**, open the toolbar popup, choose a playback mode, and click **Agree and start tracking**. Reload any already-open YouTube tabs.
4. Click **Dashboard** to open the analytics app, or press **Alt+Y** to open the live side panel.

## Architecture

```mermaid
flowchart LR
  YT["YouTube tab (content script)<br/>youtubeObserver.ts + TrackingMachine"] -->|"~5s & transition checkpoints<br/>(chrome.runtime.sendMessage)"| SW["MV3 service worker<br/>serviceWorker.ts"]
  SW -->|"Transactional writes<br/>(AES-GCM / AES-SIV)"| IDB[("IndexedDB<br/>youtube-intelligence")]
  IDB -->|"Dexie liveQuery"| UI["React 19 UI<br/>Popup · Side Panel · Dashboard"]
```

- **Observe (`src/engine/`):** `youtubeObserver.ts` and `TrackingMachine` sample player state, playback rate, seeks, Shorts loops, and the active tab lease (`activeYouTubeTabId`), flushing idempotent checkpoints about every 5 seconds and on pause, navigation, or visibility changes.
- **Persist (`src/background/`, `src/db/`):** The MV3 service worker writes checkpoints into extension-origin IndexedDB via Dexie. `archiveProtection.ts` encrypts record contents, notes, license state, queued imports, and lookup indexes. Stale open segments are finalized on recovery without charging downtime.
- **Display (`src/popup/`, `src/sidepanel/`, `src/dashboard/`):** React 19 views subscribe via `dexie-react-hooks` and render charts with Recharts.

## Privacy & permissions

- **Permissions:** `storage`, `unlimitedStorage`, `sidePanel`, `alarms`
- **Host access:** `https://*.youtube.com/*`
- **CSP:** Bundled scripts only (`script-src 'self'`)
- **No history server:** Viewing history, notes, search, charts, backups, and exports stay local and work offline.
- **Optional external requests:** BYOK OpenAI or Gemini requests send only the titles, channels, or report metrics you explicitly select using a key typed for that request (never saved). Optional Polar requests only run when configured in the build and send license and device identifiers only—never viewing history.

See [PRIVACY.md](./PRIVACY.md) for the full policy text.

## Development & packaging

```bash
npm test                               # Run Vitest unit, repository, and UI tests
npm run typecheck                      # Run TypeScript checks
npm run build                          # Typecheck, build dist/, and run audit-build.mjs
npm run package                        # Build, audit, and create release/trackit-1.2.0.zip
npm run check:release -- local         # Check local Free build readiness
npm run check:release -- public        # Verify public Store listing requirements
npm run check:release -- paid          # Verify configured production Polar build
npm run check:release -- sandbox       # Verify dist-sandbox Polar sandbox build
```

Without Polar environment variables or a configured `privacyPolicyUrl`, builds default cleanly to **Free mode**. To configure Polar or publish a release, copy [.env.example](./.env.example) and update [publisher.config.json](./publisher.config.json) following [DEPLOYMENT_CHECKLIST.md](./DEPLOYMENT_CHECKLIST.md).

## Documentation

- [LOCAL_TESTING.md](./LOCAL_TESTING.md) — Windows setup and regression checks
- [DEPLOYMENT_CHECKLIST.md](./DEPLOYMENT_CHECKLIST.md) — Polar configuration, disclosures, and Store packaging
- [PRIVACY.md](./PRIVACY.md) — Privacy policy
- [PROGRESS.md](./PROGRESS.md) — Release history and verification log
- [CHROME_WEB_STORE_SUBMISSION.md](./CHROME_WEB_STORE_SUBMISSION.md) — Store listing copy
- [youtube_intelligence_master_spec.md](./youtube_intelligence_master_spec.md) — Product specification
