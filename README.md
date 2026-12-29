# trackIT

trackIT is a local-first Chromium extension that tracks active YouTube playback separately from browsing, saves timestamped notes, and builds personal viewing analytics directly inside your browser without an account or payment setup.

![trackIT v1.2.0 Overview dashboard populated with synthetic sample data](./docs/screenshots/overview-sample.png)

*All screenshots in `docs/screenshots/` use 100% synthetic sample data imported via trackIT's JSON restore flow (no personal browsing history, real account names, or user adoption metrics).*

<details>
<summary>More sample screenshots (Library timestamp notes &amp; live side panel)</summary>

![Library video detail modal showing synthetic timestamp notes and unique completion](./docs/screenshots/library-note-sample.png)

![Live side panel showing synthetic daily totals, budget gauge, and session timeline](./docs/screenshots/sidepanel-sample.png)

</details>

## Try it locally in Free mode (no payment info)

- **Supported browsers:** Targets desktop Chromium Manifest V3 browsers — **Chrome**, **Edge**, and **Brave** (minimum Chromium 116). Firefox and Safari are not currently ported.
- **Browser verified in this pass:** Google Chrome `159.0.8154.33` (unpacked `dist/` Free build). Edge and Brave were checked in earlier `1.2.0` notes in [PROGRESS.md](./PROGRESS.md) and were not re-run in this session.
- **Node.js:** Use Node.js 20.19+, 22.12+, or newer (tested on Node `v24.13.1`). On Windows PowerShell, use `npm.cmd` if execution policy blocks `npm.ps1`.

1. Install dependencies, run tests, and build:
   ```bash
   npm ci
   npm test
   npm run typecheck
   npm run build
   ```
2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`), enable **Developer mode**, click **Load unpacked**, and select `dist/`.
3. Pin **trackIT**, open the toolbar popup, pick **Foreground only**, and click **Agree and start tracking**. Reload any already-open YouTube tabs.
4. Click **Dashboard** to explore the five views (`Overview`, `Library`, `Channels & Topics`, `Learning Studio`, `Budgets & Settings`). Open the live side panel from the popup or press **Alt+Y**.

For a full walkthrough, see [LOCAL_TESTING.md](./LOCAL_TESTING.md).

## 45-second demo sequence

1. **Consent (`0:00–0:10`):** Open a YouTube video before opting in and confirm trackIT records zero history. Open the popup, keep **Foreground only**, and click **Agree and start tracking**.
2. **Playback session (`0:10–0:22`):** Play a video for ~10s, pause for ~5s, and resume. The popup watch timer advances only while the player advances in the focused tab.
3. **Timestamp note (`0:22–0:30`):** Open the live side panel, save a short timestamp note, seek elsewhere, and click the saved timecode to jump back.
4. **Dashboard totals (`0:30–0:38`):** Open **Dashboard → Overview** and **Library** to inspect active watch time, browse time, unique completion, and searchable notes.
5. **Local export (`0:38–0:45`):** Open **Budgets & Settings → Your local data**, click **Export Data** (schema v3 JSON backup) and **Export CSV**, and verify the files download locally offline.

## How data flows

```mermaid
flowchart LR
  YT["YouTube tab (content script)<br/>youtubeObserver.ts + TrackingMachine"] -->|"~5s & transition checkpoints<br/>(chrome.runtime.sendMessage)"| SW["MV3 service worker<br/>serviceWorker.ts"]
  SW -->|"Transactional writes<br/>(saveCheckpoint, AES-GCM/SIV)"| IDB[("Extension IndexedDB<br/>youtube-intelligence")]
  IDB -->|"Dexie liveQuery"| UI["React 19 UI<br/>Popup · Side Panel · Dashboard"]
```

1. **Observe (`src/engine/youtubeObserver.ts`, `stateMachine.ts`):** Samples player state, playback rate, seeks, ads, Shorts loops, and foreground focus (`activeYouTubeTabId` lease). It buffers segments locally and sends idempotent checkpoints about every 5 seconds and on transitions.
2. **Persist (`src/background/serviceWorker.ts`, `src/db/`):** Writes checkpoints to the extension-origin IndexedDB database through the service worker (a content script's IndexedDB would belong to `youtube.com`). Records, notes, license state, queued imports, and lookup indexes are encrypted via Web Crypto + `@noble/ciphers` (`AES-GCM` and `AES-SIV` in `archiveProtection.ts`) using a non-exportable wrapping key.
3. **Display (`src/popup/`, `src/sidepanel/`, `src/dashboard/`):** React 19 surfaces subscribe with `dexie-react-hooks` (`useLiveQuery`) and render charts with Recharts.

## Key semantics & limits

- **Measured playback vs. Google Takeout import:** Measured playback comes from advancing video elements and drives watch time, completion, speed savings, and budgets. Importing Google Takeout's `watch-history.json` only adds dated history entries (`importedHistory`) with **no measured watch duration, completion, or speed savings**.
- **Free-mode limits:** Unconfigured builds run strictly in Free mode with no account, checkout button, or payment requirement. Free provides **30 days** of dashboard history, **25 combined timestamp notes and bookmarks**, **1 learning collection**, and **daily progress budgets** (weekly/channel goals, nudges, overlays, yearly Wrapped/PNG export, and unlimited history/notes/collections belong to optional Pro builds). JSON and CSV exports still include the full recorded local history.
- **If the browser closes or crashes:** Observations are flushed about every 5 seconds and on pause/navigation/visibility transitions. An abrupt crash or forced close can lose only observations since the last checkpoint; stale open segments are finalized on recovery at their last saved timestamp without charging downtime.
- **Optional network features:** The default Free build makes no publisher or analytics requests. Tracking, notes, search, charts, backup, restore, and CSV/JSON export all work offline. Optional BYOK OpenAI/Gemini classification or report summarization sends only the selected titles, channels, or card metrics using a key typed for that request (never stored). When a publisher configures Polar, Polar receives only license and device identifiers (7-day recheck, 14-day offline grace) — never viewing history.
- **Manifest scope:** MV3 with **4 permissions** (`storage`, `unlimitedStorage`, `sidePanel`, `alarms`) and host access limited to `https://*.youtube.com/*`. Strict bundled-code CSP (`script-src 'self'`).

## Verification & release status

| Area | Status |
| --- | --- |
| **Packaged locally (`dist/`, `release/trackit-1.2.0.zip`)** | Free-mode MV3 build verified with `audit-build.mjs`, `check-release.mjs local`, and `package.mjs` (31 verified files, root `manifest.json`, no secrets or `.env` files). |
| **Unit & repository tests** | Vitest suite covers playback accounting, seeks, Shorts loops, foreground lease, encryption migration, idempotent checkpoints, crash recovery, JSON/Takeout import, Free caps, and mocked Polar lifecycle. |
| **100,000-segment benchmark** | **Synthetic benchmark fixture** in `tests/indexedPerformance.test.ts` validating IndexedDB day-key query latency — **not** user adoption or production telemetry. |
| **Polar licensing & checkout** | Tested with **mocked HTTP responses** (`tests/licenseManager.test.ts`, `tests/release.test.ts`) and **fixture-based `polar-sandbox` builds** (`check-release.mjs sandbox`). No real Polar purchase, live merchant product, or production key has been verified in this repo. |
| **Remaining before public Store submission** | Set a hosted public HTTPS `privacyPolicyUrl` in [publisher.config.json](./publisher.config.json) (currently blank), configure production Polar products + complete a real sandbox checkout if launching Pro, and re-verify Edge/Brave before listing support. |

### Release-readiness checks

```bash
npm run package                          # Build, audit, and create release/trackit-1.2.0.zip
npm run check:release -- local           # Allows local Free build; warns on blank policy URL
npm run check:release -- public          # Fails on missing privacyPolicyUrl or sandbox origins
npm run check:release -- paid            # Requires policy URL + production Polar config
npm run check:release -- sandbox         # Verifies fixture/configured dist-sandbox build
```

## Documentation

- [LOCAL_TESTING.md](./LOCAL_TESTING.md) — Windows setup, manual QA, and `1.2` regression checks
- [PROGRESS.md](./PROGRESS.md) — Phase-by-phase build log and verification notes
- [DEPLOYMENT_CHECKLIST.md](./DEPLOYMENT_CHECKLIST.md) — Polar setup, Store disclosures, and pre-submission QA
- [PRIVACY.md](./PRIVACY.md) — Privacy policy text ready to host publicly
- [CHROME_WEB_STORE_SUBMISSION.md](./CHROME_WEB_STORE_SUBMISSION.md) — Draft Store listing copy
- [youtube_intelligence_master_spec.md](./youtube_intelligence_master_spec.md) — Original five-phase specification
- [publisher.config.json](./publisher.config.json) · [.env.example](./.env.example) — Public publisher configuration template
