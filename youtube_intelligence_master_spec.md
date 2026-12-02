# trackIT — Master Product & Engineering Specification (v1.0)

> **Purpose of This Document:** This is the single source of truth for building **trackIT**, a local-first Chrome Manifest V3 extension that turns passive YouTube consumption into honest playback telemetry, a searchable personal knowledge archive, and asymmetric focus budgets. Save this file as `PROJECT_MASTER_SPEC.md` in your project root and execute **Phases 1 through 5** sequentially.

---

## 1. Product Vision, Differentiation & Monetization

### 1.1 Core Identity & Problem Statement
* **What It Is:** A viewer-side personal analytics engine, active learning companion, and searchable viewing archive for YouTube.
* **What It Is NOT:** Not a YouTube Studio tool for creators, not a cloud-spyware extension that uploads browsing history to a server, and not a blunt site blocker that breaks study workflows.
* **Questions This Product Answers:**
  * Exactly what did I watch today, and how much time was actual video playback vs. passive feed scrolling?
  * Which channels and topics consume most of my time, and how are my habits shifting over 7 days, 30 days, 90 days, or a year?
  * Which tutorials did I start and leave unfinished—and where exactly did I stop?
  * How much time am I losing to Shorts playback vs. Shorts feed swiping?
  * Am I actually spending time on educational/programming content I intended to learn from, or drifting into entertainment?

### 1.2 The Three Core Pillars
1. **Honest Playback vs. Passive Browsing Accounting:** Separates genuine video watch time (adjusted for playback speed, pauses, seeking, background tabs, and auto-looping Shorts) from passive scrolling across Home, Search, Subscriptions, and the Shorts feed.
2. **Active Learning & Knowledge Archive:** Uses Chrome’s persistent **Side Panel** alongside YouTube so users can capture timestamped Markdown notes (`18:32 — backpropagation chain rule`), organize tutorials into Learning Collections, resume unfinished videos at the exact second they left off, and search their entire post-install history.
3. **Asymmetric Category Budgets:** Lets users enforce daily time budgets on low-intent categories (e.g., *Max 25 min/day of Shorts + Entertainment*) while keeping high-intent categories (*Programming, AI, Math, Science*) unrestricted.

### 1.3 Pricing & Zero-Server Monetization Model
Because all core telemetry and analytics run 100% locally in IndexedDB with **$0/month** infrastructure overhead, the product uses a freemium + one-time lifetime license model via **Polar.sh** (Merchant of Record handling US sales tax, EU VAT, and direct payouts to India):

* **Free Tier (Acquisition & Daily Habit Hook):**
  * Full real-time tracking engine (Regular videos, Shorts, Live streams, Browse time).
  * Toolbar Popup + Chrome Side Panel live stopwatch & basic timestamp notes (up to 25 notes).
  * Rolling **30-day** analytics history, basic channel & Shorts stats, and full JSON/CSV data export.
* **Pro Lifetime Unlock — $24 One-Time (or $15/Year):**
  * Unlimited historical archive & full-text search across all videos, channels, and notes.
  * **Learning Studio:** Unlimited timestamped notes, Markdown export, custom Course/Learning Collections, and "Continue Watching" exact-second resume queue.
  * **Asymmetric Category Budgets:** Custom daily allowances per category with soft nudges or hard Shorts/feed overlays.
  * **Custom Topic Rules & BYOK AI Tagger:** User-defined regex/channel rules plus optional Bring-Your-Own-API-Key (OpenAI/Gemini) batch topic classification.
  * **Weekly/Monthly Wrapped Cards:** Shareable, privacy-customizable visual recap cards.
* **License Verification Architecture (No Custom Backend Required):**
  * Use Polar.sh’s unauthenticated public client endpoints (`POST https://api.polar.sh/v1/customer-portal/license-keys/activate` and `POST https://api.polar.sh/v1/customer-portal/license-keys/validate`) passing `key` and `organization_id` (never embed private `polar_oat_` tokens in extension code).
  * Store the returned `activation.id`, `status`, and `lastValidatedAt` in `chrome.storage.local`, re-validating silently once every 7 days with a 14-day offline grace period.

---

## 2. Technical Architecture & Stack

### 2.1 Tech Stack
* **Extension Platform:** Chrome Manifest V3 (`manifest_version: 3`).
* **Build System:** Vite + `@crxjs/vite-plugin` + TypeScript (strict mode) + `chrome-types`.
* **UI Framework:** React 19 + Tailwind CSS + Lucide Icons + Recharts (for charts and heatmaps).
* **Design System:** Clean, high-density editorial minimalism (inspired by Linear, Raycast, and Arc). Crisp light and dark themes, tabular numbers (`font-variant-numeric: tabular-nums`) for live timers, zero neon/cyberpunk gradients, and zero emoji clutter.
* **Storage Layers:**
  * **Dexie.js v4 (IndexedDB):** Primary local database for high-volume `viewingSegments`, `videos`, `channels`, `sessions`, `notes`, `collections`, and `dailyRollups`.
  * **`chrome.storage.local`:** Durable FSM crash-recovery checkpoints, active tab focus lease, user settings, category budgets, and Polar license state.
  * **`chrome.storage.sync`:** Lightweight settings and custom keyword classification rules (strictly under the 100 KB quota).

### 2.2 Manifest V3 Permissions (Minimal Scope for Fast Store Approval)
Request only narrow, essential permissions to pass Chrome Web Store review without delays:
```json
{
  "manifest_version": 3,
  "name": "trackIT",
  "version": "1.0.0",
  "permissions": [
    "storage",
    "unlimitedStorage",
    "sidePanel",
    "alarms",
    "tabs"
  ],
  "host_permissions": [
    "*://*.youtube.com/*"
  ]
}
```
* **Data Collection Compliance:** Collect data exclusively from standard HTML5 `<video>` events, `navigator.mediaSession`, and user-visible YouTube DOM elements. Never call undocumented private YouTube internal endpoints, and include explicit one-click **Pause Tracking**, **Export Data**, and **Delete All Data** controls.

### 2.3 Target Repository Structure
```text
trackit/
├── manifest.json
├── package.json
├── tsconfig.json
├── vite.config.ts
├── src/
│   ├── types/
│   │   ├── telemetry.ts        # Core domain models, FSM states, message contracts
│   │   └── analytics.ts        # Aggregated stats, rollups, budget & license types
│   ├── db/
│   │   ├── schema.ts           # Dexie v4 database definition & indexed tables
│   │   ├── repositories.ts     # Idempotent upserts, segment finalization, queries
│   │   └── rollups.ts          # Daily/channel/category aggregation helpers
│   ├── engine/
│   │   ├── stateMachine.ts     # Pure deterministic Playback & Browse FSM (unit-tested)
│   │   ├── youtubeObserver.ts  # SPA navigation, Shorts container, seek & loop detector
│   │   ├── classifier.ts       # Deterministic keyword/channel topic classifier + BYOK hook
│   │   └── budgetEnforcer.ts   # Daily category allowance evaluator
│   ├── background/
│   │   ├── serviceWorker.ts    # Event-driven tab focus lease, alarms, sidePanel triggers
│   │   └── licenseManager.ts   # Polar.sh activate/validate + offline cache
│   ├── popup/
│   │   ├── index.html
│   │   └── PopupApp.tsx        # Compact 360x480 live overview & quick toggles
│   ├── sidepanel/
│   │   ├── index.html
│   │   └── SidePanelApp.tsx    # Persistent live timer, budget bar & timestamp notes
│   ├── dashboard/
│   │   ├── index.html
│   │   ├── DashboardApp.tsx    # Full-tab application shell (5 core views)
│   │   └── views/
│   │       ├── OverviewView.tsx
│   │       ├── LibraryView.tsx
│   │       ├── ChannelsTopicsView.tsx
│   │       ├── LearningStudioView.tsx
│   │       └── SettingsBudgetsView.tsx
│   └── shared/
│       ├── formatters.ts       # Duration, percentage, relative date formatters
│       └── components/         # Shared cards, badges, charts, heatmaps
└── tests/
    └── stateMachine.test.ts    # Vitest suite for seeking, speed, loops, SPA, crashes
```

---

## 3. Core Data Model (Dexie IndexedDB & TypeScript)

```typescript
export type VideoType = 'regular' | 'short' | 'live';
export type PageContext = 'watch' | 'shorts' | 'home' | 'search' | 'subscriptions' | 'channel' | 'other';
export type PlaybackContext = 'foreground' | 'background' | 'pip';
export type TrackingMode = 'foreground_only' | 'playback_inclusive' | 'custom';

export interface ViewingSegment {
  segmentId: string;              // Deterministic UUID; idempotent key for WAL flushes
  sessionId: string;              // Groups activity separated by <= idleGapMin (default 20m)
  kind: 'playback' | 'browse';    // Mutually exclusive: never both at once
  videoId: string | null;         // Null when kind === 'browse'
  videoType: VideoType | null;
  pageContext: PageContext;
  playbackContext: PlaybackContext;
  startTs: number;                // Epoch ms when segment started
  endTs: number;                  // Epoch ms of latest checkpoint or finalization
  activeWatchMs: number;          // True wall-clock ms spent actively playing or browsing
  startVideoTimeSec: number;      // Player currentTime at segment start
  endVideoTimeSec: number;        // Player currentTime at segment end
  videoDurationSec: number;       // Total duration (0 for live streams)
  playbackRate: number;           // e.g., 1.0, 1.5, 2.0
  isFullscreen: boolean;
  isPip: boolean;
  loopCount: number;              // Tracks Short auto-loops
  finalized: boolean;             // False while active/checkpointing; true on close
}

export interface VideoRecord {
  videoId: string;                // Primary key
  title: string;
  channelId: string;
  channelTitle: string;
  videoType: VideoType;
  durationSec: number;
  category: string;               // e.g., 'Programming', 'AI', 'Entertainment', 'Music'
  categorySource: 'rule' | 'user' | 'ai';
  totalWatchMs: number;
  maxPositionSec: number;         // Furthest timestamp reached (powers "Continue Watching")
  completionPct: number;          // 0–100 based on unique watched coverage / duration
  watchCount: number;
  firstWatchedTs: number;
  lastWatchedTs: number;
  isFavorite: boolean;
  inLearningLibrary: boolean;
}

export interface ChannelRecord {
  channelId: string;              // Primary key (handle or UC... ID)
  channelTitle: string;
  tag: 'neutral' | 'favorite' | 'educational' | 'entertainment' | 'watch_more' | 'watch_less' | 'avoid';
  totalWatchMs: number;
  regularWatchMs: number;
  shortsWatchMs: number;
  videosWatchedCount: number;
  shortsWatchedCount: number;
  distinctDays: string[];         // ISO 'YYYY-MM-DD' strings
  firstWatchedTs: number;
  lastWatchedTs: number;
}

export interface ViewingSession {
  sessionId: string;              // Primary key
  dateKey: string;                // Local 'YYYY-MM-DD'
  startTs: number;
  endTs: number;
  totalElapsedMs: number;
  activeWatchMs: number;
  browseMs: number;
  shortsWatchMs: number;
  shortsBrowseMs: number;
  videoIds: string[];
  channelIds: string[];
}

export interface TimestampNote {
  noteId: string;                 // Primary key
  videoId: string;
  timestampSec: number;
  content: string;
  tags: string[];
  createdTs: number;
  updatedTs: number;
}

export interface LearningCollection {
  collectionId: string;           // Primary key
  title: string;
  description: string;
  videoIds: string[];
  createdTs: number;
}

export interface CategoryBudget {
  category: string;               // Primary key (e.g., 'Shorts', 'Entertainment', 'Gaming')
  dailyLimitMin: number;
  enforcement: 'soft_nudge' | 'hard_overlay';
  enabled: boolean;
}
```

### Dexie v4 Schema & Compound Indexes (`src/db/schema.ts`)
Define indexed tables to keep queries fast even past 100,000 viewing segments:
* `viewingSegments`: `'&segmentId, sessionId, kind, videoId, videoType, startTs, finalized, [kind+startTs], [videoType+startTs]'`
* `videos`: `'&videoId, channelId, videoType, category, lastWatchedTs, completionPct, isFavorite, inLearningLibrary'`
* `channels`: `'&channelId, tag, totalWatchMs, lastWatchedTs'`
* `sessions`: `'&sessionId, dateKey, startTs'`
* `notes`: `'&noteId, videoId, createdTs, *tags'`
* `collections`: `'&collectionId, createdTs'`
* `categoryRules`: `'&pattern, category'`

---

## 4. Live Tracking Engine: State Machine & Edge-Case Rules

To ensure zero data corruption and interview-grade systems reliability, the tracking engine must enforce five architectural invariants:

### 4.1 Monotonic Time & Seek Accounting
* Never compute `activeWatchMs` by subtracting `endTs - startTs` at video end.
* On each tick (`~1000ms` via visibility-aware timer in the content script), measure monotonic elapsed time via `performance.now()` (`deltaWallMs`).
* Compute expected content advancement: `expectedContentSec = (deltaWallMs / 1000) * video.playbackRate`.
* Compare against actual `video.currentTime - lastVideoTimeSec`. If `Math.abs(actualDeltaSec - expectedContentSec) > 2.5` (or `seeking` event fired), treat the jump as a **seek**: update `lastVideoTimeSec` without crediting skipped seconds to `activeWatchMs`.
* **Speed Example:** Watching a 30-minute video at `1.5x` speed accumulates `20m 00s` of `activeWatchMs` and `100%` completion.

### 4.2 Five Critical Edge-Case Defenses
1. **SPA Navigation Race Conditions (`yt-navigate-start` / `yt-navigate-finish`):**
   * YouTube updates the `<video>` element before mutating DOM title/channel nodes.
   * Key every segment strictly by the `videoId` parsed from `location.href` (`?v=` or `/shorts/<id>`).
   * Immediately finalize the active segment when `yt-navigate-start` fires or the URL `videoId` changes. Resolve metadata asynchronously via `navigator.mediaSession.metadata` and DOM selectors scoped to the active player container, then patch `VideoRecord` once verified.
2. **Multi-Tab Focus Arbitration (Global `ACTIVE_LEASE`):**
   * `background/serviceWorker.ts` listens to `chrome.tabs.onActivated`, `chrome.tabs.onRemoved`, and `chrome.windows.onFocusChanged` to maintain a single `activeYouTubeTabId` lease.
   * Only the tab holding the active lease may accumulate `kind: 'browse'` time or `foreground` playback time. Background YouTube tabs accumulate `background` playback **only** if `TrackingMode` allows background audio; otherwise they transition to `PAUSED`.
3. **Shorts Preloaded `<video>` Nodes & Auto-Loop Cap:**
   * YouTube Shorts keeps adjacent reels mounted in the DOM. Attach listeners strictly to `ytd-reel-video-renderer[is-active] video` (re-binding on `MutationObserver` attribute change for `is-active`).
   * Distinguish **Shorts Playback** (`kind: 'playback'`, `videoType: 'short'`) from **Shorts Feed Scrolling** (`kind: 'browse'`, `pageContext: 'shorts'` while transitioning or paused between reels).
   * When a Short wraps back to `currentTime < 1.0`, increment `loopCount`. If `loopCount >= 2` with no user interaction (`wheel`, `keydown`, `pointerdown`, `mousemove`) in the last 30 seconds, pause `activeWatchMs` until user activity resumes.
4. **MV3 Service Worker Ephemerality & Write-Ahead Checkpointing (WAL):**
   * Chrome terminates MV3 service workers after ~30 seconds of inactivity, wiping in-memory state. Keep zero stateful `setInterval` timers in `serviceWorker.ts`.
   * Flush checkpoints every **5 seconds** from the content script directly into Dexie IndexedDB (updating `endTs`, `endVideoTimeSec`, and `activeWatchMs` in place by `segmentId`).
   * On extension startup or next YouTube page load, run `recoverUnfinalizedSegments()`: any segment with `finalized === false` and `endTs < Date.now() - 15000` is closed cleanly at its last `endTs`.
5. **User-Gesture-Safe Side Panel Invocation:**
   * Keep `action.default_popup` set to `src/popup/index.html` for instant 1-click stats.
   * Inside `PopupApp.tsx`, clicking **"Open Live Side Panel"** calls `chrome.sidePanel.open({ windowId })` **synchronously** inside the click handler (before any `await`) so Chrome’s transient user gesture token does not expire. Also register keyboard shortcut `Alt+Y` via `chrome.commands`.

---

## 5. Three-Surface UI Specification

### 5.1 Toolbar Popup (`360px × 480px`)
* **Header:** `trackIT` + live green pulse dot + **Pause/Resume Tracking** toggle button.
* **Primary Metric Card:** Today's Active Watch Time (`2h 48m 32s`) alongside Today's Passive Browse Time (`41m`).
* **3-Column Mini Strip:** `Videos Watched` | `Channels` | `Shorts Watched`.
* **Currently Watching Card:** Active video title, channel name, `Regular / Short / Live` badge, playback speed pill (`1.5x`), and elapsed session timer.
* **Footer Actions:** `[ Open Live Side Panel ]` (primary) and `[ Full Dashboard ↗ ]` (secondary).

### 5.2 Persistent Chrome Side Panel (`sidepanel.html`)
* **Live Command Header:** Real-time ticking stopwatch (`activeWatchMs`), current video title/channel, speed badge, and completion bar.
* **Today's Category Budget Gauge:** Progress bar for active daily budgets (e.g., `Shorts: 14m / 25m` and `Entertainment: 32m / 45m`).
* **Quick Timestamp Note & Bookmark Composer:**
  * Displays current player timestamp (`[ 18:32 ]`) synced live from the active tab.
  * Text input + tag chips (`#key-concept`, `#code`, `#revisit`) + `Save Note (Enter)` button.
  * Lists all saved notes for the current video; clicking any timestamp seeks the YouTube player directly to `timestampSec`.
* **Current Session Timeline:** Chronological feed of videos and Shorts watched in the active session with watch duration and completion percentage.

### 5.3 Full Analytics & Learning Dashboard (`dashboard.html` — 5 Consolidated Views)
Consolidates all functional areas into 5 high-signal screens without navigation bloat:

1. **Overview & Pulse (`OverviewView`):**
   * Global date filter (`Today`, `Yesterday`, `7D`, `30D`, `90D`, `YTD`, `All Time`, `Custom`).
   * KPI Row: Total Active Watch Time (with % delta vs. prior period), Active Watch vs. Browse Ratio, Videos & Shorts Count, Daily Average, Average Completion Rate.
   * Charts: Stacked Daily Bar Chart (`Regular` vs. `Shorts` vs. `Live` vs. `Browse`), `7 × 24` Hourly Activity Heatmap, Shorts-specific session insights, and **Weekly / Monthly Wrapped** card previewer with PNG export and privacy toggles (hide specific channels/categories before sharing).
2. **Library & Searchable History (`LibraryView`):**
   * Instant faceted search across title, channel, category, and timestamp note contents.
   * Quick filter pills: `All`, `Continue Watching (10%–85%)`, `Completed (85%+)`, `Rewatched (2+)`, `Shorts Only`, `Has Notes`.
   * Clicking any row opens a **Video Detail Drawer** showing watch history log, speeds used, personal notes, and a direct `Resume at MM:SS ↗` link (`https://www.youtube.com/watch?v=ID&t=Xs`).
3. **Channels & Topics (`ChannelsTopicsView`):**
   * **Channels Tab:** Ranked table + Channel Detail Drawer (total watch time, Regular vs. Shorts split, distinct days watched, top videos, consumption trend, and user relationship tag: `Educational`, `Favorite`, `Watch Less`, `Avoid`).
   * **Topics Tab:** Category breakdown (`Programming`, `AI`, `Mathematics`, `Science`, `Technology`, `Finance`, `Gaming`, `Music`, `Education`, `Fitness`, `Entertainment`, `News`, `Lifestyle`, `Other`) with 1-click reassignment that updates `categoryRules` automatically.
4. **Learning Studio (`LearningStudioView` — Pro Flagship):**
   * Dedicated **Learning Mode** metrics (weekly learning hours, learning streak, top studied topics).
   * **Custom Learning Collections:** Group videos into structured roadmaps (e.g., *"Distributed Systems"*), track completion % across the collection, and export all collection notes as clean Markdown.
5. **Budgets, Privacy & Settings (`SettingsBudgetsView`):**
   * **Asymmetric Category Budgets:** Set daily minute limits per category (`Shorts`, `Entertainment`, `Gaming`, etc.) with choice of `Soft Banner Nudge` or `Hard Focus Overlay`.
   * **Tracking Rules:** `Foreground Only` vs. `Playback Inclusive (Background Audio)` vs. `Custom (PiP toggle)`, plus Session Inactivity Gap slider (`10m`–`60m`, default `20m`).
   * **Data Ownership:** Export Full Backup (JSON), Export Watch Log (CSV), Import JSON Backup, and Wipe All Local Data.
   * **Pro License Activation:** Polar.sh License Key input, activation status badge, and device deactivation button.

---

## 6. Five-Phase Execution Plan (For ChatGPT Plus)

Attach `PROJECT_MASTER_SPEC.md` in ChatGPT Plus, then prompt **one phase at a time**. Verify each phase builds cleanly with zero TypeScript errors before starting the next phase.

### Phase 1: Project Scaffold, Dexie Schema & Headless Tracking Engine
* **Goal:** Build the Manifest V3 Vite + CRXJS + TypeScript scaffold, Dexie v4 database, dual Playback/Browse FSM, SPA/Shorts/Seek/Multi-tab defenses, WAL crash recovery, and automated Vitest unit tests.
* **Copy-Paste Prompt for ChatGPT:**
  > Using `PROJECT_MASTER_SPEC.md`, implement **Phase 1** completely.
  > 1. Initialize the Manifest V3 Chrome extension using Vite, `@crxjs/vite-plugin`, TypeScript (strict), Tailwind CSS, Dexie v4, and Vitest.
  > 2. Create `manifest.json` with minimal permissions (`storage`, `unlimitedStorage`, `sidePanel`, `alarms`, `tabs`) and host permissions (`*://*.youtube.com/*`).
  > 3. Implement `src/types/telemetry.ts`, `src/types/analytics.ts`, `src/db/schema.ts`, and `src/db/repositories.ts` with idempotent segment upserts, rollup updates, and `recoverUnfinalizedSegments()`.
  > 4. Implement `src/engine/stateMachine.ts` (pure deterministic Playback + Browse FSM with monotonic `performance.now()` accounting, `2.5s` seek filtering, playback-rate adjustment, and 2-loop Short idle cap) and `src/engine/youtubeObserver.ts` (`yt-navigate-start`/`finish` race protection, `ytd-reel-video-renderer[is-active] video` binding, and 5-second WAL checkpoints).
  > 5. Implement `src/background/serviceWorker.ts` with multi-tab `ACTIVE_LEASE` focus arbitration and zero persistent in-memory state.
  > 6. Write comprehensive unit tests in `tests/stateMachine.test.ts` covering 1.5x speed, forward/backward seeks, Short auto-loops, SPA video switches, multi-tab focus changes, and crash recovery. Output all files in full with exact paths.

### Phase 2: Toolbar Popup & Persistent Chrome Side Panel
* **Goal:** Build the two real-time companion UIs (`PopupApp` and `SidePanelApp`) powered by Dexie `liveQuery` and cross-context messaging.
* **Copy-Paste Prompt for ChatGPT:**
  > Phase 1 is complete. Now implement **Phase 2** from `PROJECT_MASTER_SPEC.md`:
  > 1. Build `src/popup/PopupApp.tsx` (`360px × 480px`) displaying live tracking status, Pause/Resume toggle, Today's Active Watch Time vs. Browse Time, Videos/Channels/Shorts counters, Currently Watching card, synchronous `chrome.sidePanel.open({ windowId })` trigger (no `await` before `open()`), and Full Dashboard launcher.
  > 2. Build `src/sidepanel/SidePanelApp.tsx` using Dexie `useLiveQuery` for real-time ticking watch timers, active category budget progress bar, current session timeline, and the **Timestamp Note & Bookmark Composer** (fetching live `currentTime` from the active YouTube tab, saving notes/tags to Dexie, and seeking the YouTube video when a saved timestamp chip is clicked).
  > 3. Use a clean, minimal Linear/Raycast-inspired light/dark UI with tabular numerals. Output all new and modified files in full.

### Phase 3: Full Analytics Dashboard (Overview, Channels, Topics & Shorts)
* **Goal:** Build the full-tab React dashboard (`dashboard.html`) with date-range rollups, Recharts visualizations, Channel intelligence profiles, and the deterministic + user-editable Topic Classifier.
* **Copy-Paste Prompt for ChatGPT:**
  > Phase 2 is complete. Now implement **Phase 3** from `PROJECT_MASTER_SPEC.md`:
  > 1. Create the full-tab dashboard shell (`src/dashboard/DashboardApp.tsx`) with clean sidebar navigation across the 5 views (`Overview`, `Library`, `Channels & Topics`, `Learning Studio`, `Budgets & Settings`) and a global date-range filter (`Today`, `Yesterday`, `7D`, `30D`, `90D`, `YTD`, `All`, `Custom`).
  > 2. Implement `src/engine/classifier.ts` with deterministic keyword/channel rules across all 14 categories, persistent user-override learning, and an optional BYOK LLM classification adapter.
  > 3. Build `OverviewView.tsx` (KPI cards with period-over-period deltas, Active Watch vs. Browse breakdown, Regular/Shorts/Live stacked daily Recharts bar chart, Shorts session metrics, and a `7 × 24` hourly viewing heatmap) and `ChannelsTopicsView.tsx` (ranked channels, Channel Detail Drawer, channel tagging, and editable topic distribution). Output all files in full.

### Phase 4: Searchable Knowledge Archive, Learning Studio & Asymmetric Budgets
* **Goal:** Build the high-retention differentiators: faceted Library search with exact-timestamp resume, Learning Collections with Markdown export, Asymmetric Category Budgets with on-page YouTube nudges, and Weekly/Monthly Wrapped card export.
* **Copy-Paste Prompt for ChatGPT:**
  > Phase 3 is complete. Now implement **Phase 4** from `PROJECT_MASTER_SPEC.md`:
  > 1. Build `LibraryView.tsx` with instant Dexie search and faceted filters (`Continue Watching`, `Completed`, `Rewatched`, `Shorts`, `Has Notes`), a Video Detail Drawer, and 1-click `Resume at MM:SS` deep links (`?v=ID&t=Xs`).
  > 2. Build `LearningStudioView.tsx` featuring Learning Mode stats, custom Learning Collections/Roadmaps, progress tracking, and 1-click Markdown export of all notes in a collection or video.
  > 3. Implement `src/engine/budgetEnforcer.ts` and a lightweight, non-intrusive Shadow DOM overlay in `youtubeObserver.ts` that triggers either a dismissible soft banner or a hard overlay when a user exceeds a daily category budget (e.g., Shorts > 25m/day).
  > 4. Add the **Weekly & Monthly Wrapped** modal in `OverviewView.tsx` with privacy checkboxes (hide specific channels/topics) and client-side HTML5 Canvas PNG card download. Output all files in full.

### Phase 5: Polar.sh Licensing, Onboarding, Performance & Web Store Packaging
* **Goal:** Wire up the $24 Pro lifetime license verification, Free vs. Pro feature gates, JSON/CSV backup/restore, 100k-record query performance hardening, and Chrome Web Store submission assets.
* **Copy-Paste Prompt for ChatGPT:**
  > Phase 4 is complete. Now implement **Phase 5** from `PROJECT_MASTER_SPEC.md`:
  > 1. Implement `src/background/licenseManager.ts` integrating Polar.sh’s unauthenticated public license endpoints (`POST https://api.polar.sh/v1/customer-portal/license-keys/activate` and `/validate` with `key` and `organization_id`), caching activation state in `chrome.storage.local` with a 7-day validation cadence and 14-day offline grace period.
  > 2. Wire clean `Free` vs. `Pro ($24 Lifetime)` upgrade prompts onto Pro features (history > 30 days, unlimited notes, Learning Collections, Asymmetric Budgets, Wrapped PNG export) without crippling core free tracking.
  > 3. Build `SettingsBudgetsView.tsx` with budget controls, Tracking Mode rules, Session idle gap configuration, full JSON backup/restore, CSV export, Wipe Data confirmation, and License Key activation UI.
  > 4. Add a first-run privacy & tracking-mode onboarding modal, verify indexed Dexie compound queries for 100k+ segments, and generate a `CHROME_WEB_STORE_SUBMISSION.md` checklist with exact permission justifications. Output all files in full.