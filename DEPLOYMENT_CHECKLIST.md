# trackIT deployment checklist

Follow these steps in order. This is for the production build of trackIT 1.2.0. The default workspace build has no merchant IDs, checkout URL, or hosted policy URL.

## 1. Set up the publisher and test merchant

1. Use blondeddev@gmail.com as the public support and privacy contact.
2. In [Polar Sandbox](https://sandbox.polar.sh/), create an organization for testing. Set its public name, support contact, and website. Keep sandbox products and keys separate from production.
3. Set the default payment currency to USD. Create separate recurring fixed-price products **trackIT Pro Monthly** at **USD $2.99/month** and **trackIT Pro Annual** at **USD $19/year**. On both products, add a fixed price in each currency you intend to support. Convert the USD price using the exchange rate when setting the price, round it for that market, and review it periodically. Polar selects a configured currency from buyer location and falls back to USD. A translated checkout alone does not convert prices. Complete verification and payout setup only in the production organization when Polar requests it. [Polar sandbox](https://polar.sh/docs/features/sandbox) · [Polar products](https://polar.sh/docs/features/products)
4. Create a **License Keys** benefit and attach the **same benefit** to both recurring products. Let Polar revoke the benefit when subscription access ends. If you already sold lifetime licenses, reuse the original benefit for the new plans and keep it on the original product so those keys remain eligible. Enable device activations with a maximum of **2 devices**. Keep `polarDeviceActivations` set to `true` in `publisher.config.json`. If you deliberately configure unlimited devices in Polar, set it to `false` and rebuild. The extension will use validation only in that configuration. [Polar License Keys benefit](https://polar.sh/docs/features/benefits/license-keys) · [Activation API](https://polar.sh/docs/api-reference/customer-portal/license-keys/activate)
5. Create a reusable **Checkout Link** containing both products (annual first) under **Checkout → Checkout Links** or the product's checkout links section. Use the shareable link itself, excluding any per-customer parameters. If you add a post-purchase destination, send buyers to your public setup/support page and tell them to copy the license from their Customer Portal. Verify the two billing periods and renewal disclosures at checkout. [Polar Checkout Links](https://polar.sh/docs/features/checkout/links)
6. Open the organization's **Customer Portal** settings and preview the customer-facing portal. Verify email sign-in, the attached License Keys benefit, the license key copy action, and activation management. The hosted portal is available at `https://polar.sh/<organization-slug>/portal` in production and `https://sandbox.polar.sh/<organization-slug>/portal` in sandbox. Do a test checkout and capture the generated customer license key privately for QA. [Polar Customer Portal](https://polar.sh/docs/features/customer-portal/introduction) · [Portal settings](https://polar.sh/docs/features/customer-portal/settings)

The suggested annual plan costs about 47% less than 12 monthly renewals. On Polar Starter, the $2.99 and $19 USD prices leave about $2.34 and $17.55 after the base processing fee, before tax effects, international card surcharges or payouts. [Polar pricing](https://polar.sh/resources/pricing)

## 2. Prepare public configuration and test the sandbox license

Create `.env.polar-sandbox` from the template below using sandbox values. Later, create `.env.production` using the same names with production values. Set the portal slug for each environment. It forms the hosted billing and key-recovery link. Keep the generic `.env` empty of deployment-specific values so an inherited sandbox ID cannot reach production.

```dotenv
VITE_POLAR_ORG_ID=
VITE_POLAR_PRO_BENEFIT_ID=
VITE_POLAR_CHECKOUT_URL=
TRACKIT_POLAR_ORGANIZATION_SLUG=
```

| Variable | Value to copy from Polar |
| --- | --- |
| `VITE_POLAR_ORG_ID` | Organization UUID from **Settings → General** or the organization's **Copy ID** action. The portal slug and display name are separate values. |
| `VITE_POLAR_PRO_BENEFIT_ID` | UUID from the **License Keys** benefit's **Copy ID** action or benefit details URL, under the same organization. Use the benefit ID even if the Product screen also shows a UUID. |
| `TRACKIT_POLAR_ORGANIZATION_SLUG` | The public slug in your Polar Customer Portal URL. The build uses the slug in `publisher.config.json` when the env variable is omitted. |
| `VITE_POLAR_CHECKOUT_URL` | Public reusable checkout URL from the checkout link's **Copy link** action. Leave empty if you want to support key entry without a purchase button. |

A Polar organization access token, customer license key, checkout session credential, or BYOK API key must never go in either env file. Enter a customer key only in the extension's license form.

Run `npm.cmd ci` and `npm.cmd run build:sandbox`. Load `dist-sandbox/` in a disposable Chrome profile. Open **Budgets & Settings**, follow the sandbox checkout or use your test buyer's portal, activate the key, unlock a Pro feature, validate the key, then deactivate the device and check that the slot is released. In the sandbox, test both cadences, a currency you configured and the USD fallback. Complete checkout with a test buyer email, recover the key from the emailed portal link, activate two devices and check the third is rejected. Cancel at period end in the portal and verify access through the paid period. Revoke the benefit and validate now to confirm Free access and retained history. Test a declined key and a key for another benefit in the same organization. Keep a working sandbox entitlement and review instructions available to share privately if Chrome Web Store review requests them.

## 3. Publish the privacy policy

1. Copy [PRIVACY.md](./PRIVACY.md) to your public GitHub Pages or Vercel static site. Add the actual publisher identity, contact information, and effective date. Make the privacy policy accessible from your product homepage.
2. Open the public HTTPS policy URL in an incognito window and verify it loads without an account. Confirm the policy and store listing both disclose the local activity data, the optional AI transfers, and the Polar checks.
3. Put the full HTTPS URL in `publisher.config.json` as `privacyPolicyUrl`. After rebuilding, verify the link appears in onboarding and Budgets & Settings. Enter that same URL in the Store listing's Privacy Policy field. [2026 privacy policy changes](https://developer.chrome.com/blog/cws-policy-updates-2026) · [Chrome Web Store privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy)

## 4. Configure production and prepare the Store account

1. Create or finish verifying the production Polar organization. Complete its merchant profile, payout setup, and customer-facing support details. Recreate both recurring products, local currency prices, the shared License Keys benefit, device limit and multi-product checkout link. Verify the configured production portal slug. Set the production variables in `.env.production`. Verify the displayed price, renewal language, post-purchase instructions, and benefit attachment in production. Keep real funds and production keys out of test fixtures.
2. Sign in to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole/) with the publisher account. Accept the developer agreements, provide the required publisher/identity information, and pay the one-time registration fee. Budget **US $5** and confirm the amount and currency shown in the registration checkout. [Chrome Web Store registration](https://developer.chrome.com/docs/webstore/register)
3. Prepare/upload these assets. The included sample screenshots use synthetic activity. Replace them if a final build materially changes these screens. [Store asset requirements](https://developer.chrome.com/docs/webstore/images)

| Asset | Exact dimensions | Included file |
| --- | --- | --- |
| Extension/store icon | 128 × 128 PNG | `icons/128.png` |
| Small promotional tile | 440 × 280 PNG or JPEG | `store-listing/promo-440x280.png` |
| Screenshots | 1280 × 800 PNG or JPEG, full bleed. Include at least one and up to five. | Overview, Library, and Channels screenshots under `store-listing/` |

## 5. Prepare the permission and data disclosures

Paste the following values into **Privacy practices** where the dashboard asks for them. Review the final build's behavior before signing the actual attestations. [Permission and data fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) · [User Data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)

**Single purpose**

> Show users their own YouTube viewing and browsing activity, with timestamped notes and optional viewing-time goals tied to that activity.

| Permission | Copy-paste justification |
| --- | --- |
| `storage` | Stores consent, tracking preferences, the active YouTube tab lease, and masked license status locally. The viewing archive and any customer license credential are saved in extension-origin IndexedDB. |
| `unlimitedStorage` | Prevents browser quota eviction of potentially large local playback records, timestamped notes, and collections that users choose to retain. |
| `sidePanel` | Opens the live viewing summary and note composer alongside the current YouTube player. |
| `alarms` | Finishes stale local playback checkpoints after interruptions and schedules validation of previously entered Polar licenses. |
| Host permission `https://*.youtube.com/*` | Runs the playback observer on HTTPS YouTube pages to measure media playback, browsing context, and Shorts transitions. It reads only page data needed for the viewing analytics and note features. |

**Remote code**

> No. JavaScript and other executable extension code are bundled with the extension. Polar, OpenAI, and Gemini return data over HTTPS. The extension does not execute those responses.

**Data categories to disclose**

- **Web history** — YouTube videos and channels watched, time and related YouTube context.
- **User activity** — playback, browsing duration, seek/rate state, Shorts swipe counts, optional source categories, background player time and optional anonymous ad playback duration used to calculate analytics.
- **Website content** — video titles and channel names from YouTube, and locally authored note content shown in the extension.
- **Authentication information** — a customer-entered Polar license key and any API key entered for an optional AI request.
- Leave financial/payment information unchecked for the extension. Polar's hosted checkout handles payment separately. Review the current definitions for any additional categories before submitting.

**Data collection and transfer description for the listing or reviewer notes**

> After agreement, trackIT saves YouTube viewing activity and notes locally in the browser. You can pause tracking, export your data, or delete it from Budgets & Settings. Optional video start tracking stores a source category on playback. Referring URLs and search terms are discarded. When enabled, ad measurement saves playback duration without identifying the ad or advertiser. If you choose an AI provider, only the titles, channel names, or report metrics you choose are sent to that provider using your key. Your AI key is used for that request only. If you enter a Polar license key, Polar receives the key and license and device identifiers needed to activate, validate, or release access. Polar does not receive your viewing history. There is no developer-operated viewing-history server.

Certify the dashboard's Limited Use statements after confirming the release collects and transfers data only as described, does not sell or transfer it outside permitted uses, and does not use it for creditworthiness or lending. Use the same public privacy policy URL in **Privacy practices** and the listing if it is requested separately. Mark the listing as offering purchases if prompted.

## 6. Verify the production build in a clean Chrome profile

1. Run `npm.cmd test`, `npm.cmd run typecheck`, and `npm.cmd run build`. Check the build audit output. Confirm the manifest is MV3 and only the four listed permissions plus the HTTPS YouTube scope are declared. Confirm the Content Security Policy allows bundled scripts only and every emitted web-accessible resource uses a stable URL.
2. At `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select `dist/`. Pin the action. Check the extensions page for load or CSP errors. Reload any YouTube tabs left open before installation.
3. Open the dashboard first. Confirm onboarding explains local storage, optional AI, and Polar, and has working privacy, Export Data, and Delete All Data controls. Cancel deletion when prompted. Verify tracking stays off before consent. Select **Foreground only**, then click **Agree and start tracking**.
4. Open YouTube and play a video for 15 seconds at 1.5× and another 15 seconds at 2×. Confirm the watch timer advances about 30 seconds across both intervals. Pause, seek forward and backward by at least 10 seconds, and resume. The seek jumps should leave gaps without adding watch time. Navigate within YouTube without reloading and confirm the new video receives its own segment.
5. Open three YouTube tabs and switch the foreground among them while playing and while browsing. In foreground-only mode, verify that at most one tab counts at any moment. Minimize Chrome and verify foreground tracking stops. Repeat with playback-inclusive mode and confirm background playback is counted as an intentional choice.
6. Watch a Short to two unattended auto-loops. Check that recording stops, then resumes after interaction. Scroll to a new Short and confirm the preloaded reel is excluded and Shorts feed browsing remains separate from playback.
7. Open the side panel using the popup button. Save a timestamped note and bookmark, then click the timestamp and confirm the player seeks. Verify the popup and dashboard totals, Library search, and date filters.
8. With a video active, wait at least five seconds. Stop or close the extension worker, then reopen the dashboard. Check that the saved checkpoint remains and no crash downtime is added. Repeat after quitting and relaunching a disposable browser session.
9. In Free mode, check the 30-day history limit and 25-note cap. Verify offline tracking and export. In the already-tested sandbox build, check Pro unlocks, weekly/category/Shorts budgets, in-page nudges, hard playback pause, Wrapped PNG, and offline cached access. Confirm a revoked or expired key cannot unlock features and a rate limit keeps the previous validation time.
10. Export JSON and CSV. Inspect them locally for timestamp notes and proper quoting, and confirm there are no license or API keys. Restore JSON in the disposable profile, verify a Takeout entry has no measured watch time, then confirm a full delete. Reload and confirm old checkpoints cannot recreate history after the wipe.
11. Verify at least one live YouTube ad with measurement enabled and confirm the ad timer changes independently. Check the speed-savings total against a timed interval. Try both appearances, create the Free learning collection, link a playlist and play a lesson from it. In the Pro build, check detailed rankings by time and plays, a historical monthly report and a yearly report. Repeat essential playback and panel checks in current desktop Edge and Brave.
12. If you enable either AI workflow, use your own provider key with a test title or report that can be shared. Verify the provider receives the selected data only. Check that the form reports denied or unreachable requests cleanly.

## 7. Package and submit

1. After QA passes, run `npm.cmd run package` and use `release/trackit-1.2.0.zip`. The package script verifies the build and writes `manifest.json` at the ZIP root. Inspect it once more for production (not sandbox) identifiers and your correct policy and checkout URLs. Do not include env files, checkout keys, or exported viewing data.
2. Create a Store item, upload the ZIP and assets, and use **trackIT — Watch Time Tracker for YouTube** as the title, and fill the description, category, support contacts, privacy answers, and pricing disclosure. Keep the listing accurate and clearly identify the extension as independent of YouTube. Use any reviewer notes or test access process available in your publisher dashboard.
3. Submit for review. Resolve any feedback on the final configured build before publishing. After the listing becomes available, install the Store copy in a fresh profile and verify normal tracking, the public privacy URL, and the intended checkout destination. [Submit an extension for publishing](https://developer.chrome.com/docs/webstore/publish)
