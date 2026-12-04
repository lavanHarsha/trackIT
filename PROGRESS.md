# Development progress

| Phase | Baseline audit | Status |
| --- | --- | --- |
| 1. Tracking engine and persistence | Manifest V3, playback/browse state machine, local checkpoints, focus lease, and recovery are present. | Complete. Baseline suite passed. |
| 2. Popup and live side panel | Live timers, session timeline, budget gauges, timestamp notes, pause, and data controls are present. | Complete. Baseline suite passed. |
| 3. Analytics dashboard | Starter dashboard shows today only. Historical analytics, channel profiles, and editable topics are missing. | Complete. Production build, 15 tests, and Chrome fixture passed. |
| 4. Library, learning, budgets, and Wrapped | Storage and note capture exist. The archive, collections, overlays, and recap tools are missing. | Complete. Production build, 19 tests, and Chrome fixture passed. |
| 5. Licensing, onboarding, restore, and release | Consent and exports exist. Licensing, restore, load testing, and submission assets are missing. | Complete. TypeScript, 26 tests, Chrome workflow, native scale check, and ZIP verification passed. |

Baseline verification ran 10 tests across the tracking engine and IndexedDB repositories.

## Phase 3 verification

- Production TypeScript and Manifest V3 build passed.
- Added five tests for date windows, midnight clipping, v1 migration, rule precedence, and BYOK payload validation. All 15 tests passed.
- Disposable Chrome profile verified opt-in, the Recharts timeline, channel profile and tag, topic analytics, live playback, Shorts, notes, and data controls. AI requests were verified with a mock provider.

## Phase 4 verification

- Production TypeScript and Manifest V3 build passed. All 19 tests passed.
- Disposable Chrome profile verified archive search by note content, video details and favorites, creating a collection and adding a lesson, Markdown export, privacy exclusion from a recap, valid PNG generation, and the hard focus overlay pausing playback and clearing when the rule was removed.

## Phase 5 verification

- Final production build and all 26 tests passed across six test files. Added coverage for license activation, validation and deactivation, grace-period boundaries, Free history and note limits, transactional JSON restore, Takeout deduplication, and indexed queries with 100,000 records.
- The application repository test returned the expected 250 records from a 100,000-record fixture. The test run reported 36.5 ms for the day lookup and 43.1 ms for one-day analytics.
- A native IndexedDB run on Chrome 159 inserted 100,000 synthetic records into a disposable profile. Independent date-key and compound-index lookups both returned the expected 250 records in a combined 135 ms on this machine.
- The Chrome workflow verified first-run mode selection, live regular and Shorts playback, popup and side panel, note creation and seek, charts, topics and channel tags, archive search, collections, focus enforcement, Markdown and PNG downloads, Free history gating, mocked Polar activation and deactivation, JSON/CSV export, backup restore, Takeout import, and deletion.
- Built and verified the 30-file Manifest V3 ZIP. Inspected three 1280 × 800 screenshots of the packaged extension and a 440 × 280 promotional tile. Listing assets use synthetic viewing history.
- The default package runs in Free mode. The Polar integration was exercised with mocked responses in a separately configured test build. Publisher Polar identifiers, a real sandbox key, privacy-policy hosting, and store submission depend on the publisher account. No live API key or publisher authorization was available in the workspace.
- The Takeout import accepts Google’s JSON watch history. Imported events remain separate from measured playback and do not alter watch-time or completion totals.

## Release artifacts

- `release/youtube-intelligence-1.0.0.zip`
- `release/store-listing/`
- `CHROME_WEB_STORE_SUBMISSION.md`
- `PRIVACY.md`

## Release 1.0.1 hardening

The post-phase hardening pass added strict MV3 build verification, a five-permission manifest, prominent privacy disclosure, telemetry handoff and recovery fixes, and scoped Polar licensing with rate-limit handling. Final verification passed 37 tests and the Chrome fixture workflow. See [the audit report](./PRODUCTION_HARDENING_REPORT.md) and [deployment checklist](./DEPLOYMENT_CHECKLIST.md).

## trackIT 1.0.2 rename

Renamed the extension, toolbar and page titles, reports, exports, package, docs, and Store artwork to trackIT. Kept the original IndexedDB identifier for existing installations. Production packaging and all 37 unit tests passed. A disposable Chrome profile verified the renamed dashboard, popup, and side panel and captured the Store screenshots using synthetic activity. See [local testing and first push](./LOCAL_TESTING.md).

## trackIT 1.1.0

- Fixed Shorts binding for active and unmarked hydrated YouTube reels and kept the two-loop and separate browsing rules. Added opt-in anonymous ad playback time and estimated speed savings.
- Fixed Learning Studio on dates outside Free history, added one Free collection, and made playback from a linked YouTube playlist populate its lessons locally. Added per-video learning overrides and a current learning streak independent of the selected reporting dates.
- Added calendar date selection and Pro Wrapped rankings for channels, videos, and Music videos, with return-visit share and ad-adjusted speed savings. Added the Refined and Classic appearance setting, local storage estimates, and a live companion tab fallback.
- Passed all 44 Vitest tests, TypeScript, the production Manifest V3 audit, and package verification for the 30-file ZIP. A public regular video and a public Short both produced local playback checkpoints in Chrome. The Short also saved its title and channel from the hydrated feed.
- The final unpacked build passed isolated Chrome, Edge, and Brave checks for ad opt-in, Short switching and loop limits, faster playback, playlist lessons, Wrapped, appearance, and the live companion fallback. Verified the narrow dark dashboard in Chrome. A separate Chrome sandbox build passed mocked Polar activation, Pro music rankings, a yearly recap, and PNG download.
- The publisher still needs a real profile smoke test, including an ad served by YouTube, a hosted privacy policy, and an actual Polar checkout test if launching with Pro. See [local testing](./LOCAL_TESTING.md) and [deployment checklist](./DEPLOYMENT_CHECKLIST.md).

## trackIT 1.1.1 appearance update

- Redesigned Refined with a navy navigation rail, warm paper surfaces, a larger watch-time card, and matching popup, side panel, charts, and Wrapped colors. Classic retains the original green styling.
- Passed all 44 Vitest tests, production packaging, and Chrome verification for light and narrow dark layouts, popup and side panel styling, and switching to Classic across open surfaces.

## trackIT 1.2.0

- Fixed panel-independent browse checkpoints and focus recovery. Existing foreground-only mode still attributes one focused tab. Overview, Wrapped and today statistics now surface background playback explicitly. The overview also displays Picture-in-Picture separately.
- Added opt-in Agency Score with source overrides and unknown playback shown separately, average time per Short visit, foreground Shorts streaks, Pro completion by video length and channel habits, topic share bars and weekly, monthly and yearly Wrapped cards. Individual category changes remain in the searchable Library.
- Migrated the archive to authenticated local encryption, encrypted budget details, trimmed unused database indexes and removed video identifiers from swipe records. Store scope is HTTPS YouTube with four permissions and a bundled-code CSP.
- Added Free and Pro plan controls, Polar hosted checkout and portal links, and public support contact. Proposed USD base prices are $2.99 monthly and $19 yearly. Configured local prices, fallback, cancellation and key recovery are covered in the deployment checklist.
- All 48 Vitest tests, TypeScript, strict manifest and script audits, and packaging passed. A 100,000-segment query test is included. Disposable Chrome, Edge and Brave checks passed closed-panel browsing, background playback, source capture, Shorts transitions, Learning Studio, dashboard controls and the live companion fallback. Chrome verified a public Short and its metadata, native legacy archive migration, JSON and CSV downloads, deletion and restore.
- Chrome verified the hosted checkout and portal destinations with fixture configuration. Mocked Polar activation, validation, Pro rankings, yearly PNG export and deactivation passed. Production and sandbox Polar validation endpoints accepted an unauthenticated browser CORS preflight. The released ZIP uses Free mode. Real billing requires publisher products and a real sandbox purchase, and publication requires a public privacy policy URL.
