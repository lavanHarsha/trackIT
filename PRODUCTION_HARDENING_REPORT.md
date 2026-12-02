# Production hardening report

Audited December 2, 2026. The audited build was 1.0.1, before the trackIT rename.

## Findings and fixes

| Finding | Fix |
| --- | --- |
| The build declared extra optional notification and API host permissions. | The manifest now declares the five requested permissions and the narrower HTTPS YouTube scope. Focus notifications use the existing in-page nudge and overlay. Polar, OpenAI, and Gemini use standard CORS from extension pages or the worker. |
| The old publisher variables were broad Vite exposure points and checkout accepted customer-specific URLs. | Vite disables automatic client env export and injects only validated public publisher configuration. Merchant identifiers must be UUIDs. The checkout setting accepts a reusable Polar link and rejects query parameters, customer checkout sessions, and non-HTTPS links. |
| The built manifest relied partly on Chrome defaults and lacked a regression check for CRXJS resource URLs. | The build emits explicit self-only scripts, no objects, and a short HTTPS connection allowlist. It explicitly sets every web-accessible resource to a stable URL and checks the emitted manifest. Zod runs in jitless mode to avoid the dynamic-code probe. |
| First-run consent omitted the optional provider and Polar paths. | The disclosure identifies IndexedDB and what each provider receives before agreement. It links the configured public policy and provides direct Export Data and Delete All Data entry points. Deletion requires a confirmation. |
| A short clip could exceed two unattended loops. SPA player events could race a route change. | The tracker stops at two unattended wraps even on short native loops. It verifies the route and active player before sampling or binding, matches labeled active Shorts reels by ID, and handles trusted interaction and seeks separately. |
| Lease propagation and stale checkpoints could overcount at transitions. | A foreground lease carries a handoff timestamp, revocation clips the old owner's sample, and timeupdate can checkpoint when timers are delayed. Pause and consent changes rotate the telemetry generation. Unresponsive tabs can no longer block a privacy pause indefinitely. |
| Polar requests could block playback persistence, reuse an incorrect cached entitlement, or repeatedly retry after a rate limit. | Licensing has a separate network queue. A cache is scoped to the endpoint, organization, and configured benefit. Checkouts with device limits reserve one slot and retry validation on that slot. HTTP 429s honor Retry-After when exposed and otherwise impose a 15-minute cooldown. Retrying never extends the offline entitlement. A local wipe invalidates pending license commits. |
| Strict TypeScript checks were missing unused symbol enforcement. | TypeScript checks unused locals and parameters. Application diagnostic logs are dev-only, and the build audit rejects production console.log calls. |

The app renders titles, channels, summaries, and notes as React text, Canvas text, or Shadow DOM textContent. The source scan found no raw HTML insertion in application code. The source and production asset scans found no recognizable Polar server token, provider key, or bundled fixture credential patterns. npm's advisory service reported zero known vulnerabilities for the installed lockfile during verification.

## Verification

- Strict TypeScript, the production build, and the generated-artifact audit passed. The independently configured sandbox-mode build also passed the artifact audit.
- All 37 Vitest tests passed across eight files. Coverage includes 1.5× and 2× wall-clock accounting, seeks, pauses, navigation, both Shorts-loop paths, lease transfer, checkpoint crash recovery and replay, rolling limits, rule and override persistence, focus thresholds, backup and Takeout, expiry and benefit verification, offline grace, and 429 retry behavior.
- The 100,000-record fake IndexedDB fixture returned 250 records in both the date and compound-index queries and produced the correct aggregate.
- A disposable profile on Chrome 159 loaded the built extension. Browser fixtures verified onboarding consent and data controls, a synchronous side-panel API call, three foreground tabs with no overlapping playback segments, service-worker stop/restart with saved playback still present, Shorts preload isolation, Free/Pro flows, notes and seeking, dashboard views, collections, hard focus, exports, backup restore, Takeout import, and deletion.
- Credential-free CORS preflights succeeded for the Polar production and sandbox endpoints, OpenAI, and Gemini. The configured Chrome fixture also received readable HTTP 422 from Polar Sandbox, 401 from OpenAI, and 403 from Gemini without special host permissions. License transactions used mocked responses.

## Publisher verification remaining

The default release has no merchant configuration or hosted policy URL. A real sandbox checkout, live customer license, real YouTube session, and Chrome Web Store review require the publisher-side steps in [DEPLOYMENT_CHECKLIST.md](./DEPLOYMENT_CHECKLIST.md). No charge, deployment, or publication was performed.

Policy references are the [Chrome Web Store 2026 update](https://developer.chrome.com/blog/cws-policy-updates-2026), the [User Data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), and the [Polar public validation contract](https://polar.sh/docs/api-reference/customer-portal/license-keys/validate).
