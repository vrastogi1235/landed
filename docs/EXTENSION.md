# Landed browser extension

Written 2026-12-16. Companion to [GROWTH-IDEAS.md](GROWTH-IDEAS.md) idea 12, [PRICING-AND-COSTS.md](PRICING-AND-COSTS.md), [AFFILIATE-SETUP.md](AFFILIATE-SETUP.md) and [ANTI-ABUSE.md](ANTI-ABUSE.md). The store listing text is in [CHROME-STORE-LISTING.md](CHROME-STORE-LISTING.md).

## What was asked, and what was built

The owner asked for: an extension that shows, on any product page, whether the same product is cheaper elsewhere at the real landed cost; a "Download extension" button on the site; publication on the Chrome Web Store; and a way to earn money from it. The owner also wrote "features like this in our site", and an attachment may not have arrived. I built the version described in text and did not guess at the missing attachment. If it showed a specific design or competitor, send it again.

Built:

| Part | Where |
|---|---|
| MV3 extension: service worker, content script with a badge and panel in a closed Shadow DOM, popup, options page, icons | `extension/` |
| Pure logic the tests import: supported shops, lookalike refusal, version check, connect-message check, product extraction, price parsing, panel wording | `extension/src/core.js`, `extract.js`, `view.js` |
| API: `POST /api/extcheck`, `GET /api/extconfig` | `lib/ext.js` (needs the router patch below) |
| Install page with the download button, "Connect extension", privacy statement | `public/extension.html`, `public/extension.js`, `public/extension-model.js` |
| Privacy policy for the store's privacy tab | `public/extension-privacy.html` |
| Deterministic zip and icon generator, no dependencies | `scripts/pack-extension.mjs`, `scripts/make-icons.mjs`, output in `public/downloads/` |
| Tests (100+ cases) | `test/extension.test.js` |
| Links to the install page | Home page nav ("Download extension") and footer; account pages nav (`public/common.js`) |

## Policy findings that change the request

Sources were read on 2026-12-16. Anything not confirmed on an official page is marked **unverified**.

1. **"Any product page" became "product pages on 15 listed shops".** The Chrome Web Store asks for "the narrowest permissions necessary". Its review page also says broad host patterns such as `<all_urls>` get more scrutiny, and reviews take longer when "dangerous permissions" are requested. Running on every site would also read pages the extension has no use for, which the Limited Use rules forbid. So the extension declares content scripts only for the shops in `extension/src/core.js`, and its only permission is `storage`. To add a shop, edit `SHOPS`, update the manifest (a test keeps the two in sync), then publish an update. Each new shop means another review.
2. **Amazon links are never tagged by the extension.** Amazon's Associates Program Policies (last updated 14 April 2026) restrict Special Links and Program Content in "any client-side software application (e.g., a browser plug-in, helper object, toolbar, extension". The exception is Approved Mobile Applications. They also say a site "may only show prices and availability" that Amazon serves or that come from Creators API / PA-API. `lib/ext.js` therefore strips every `AMAZON_TAG_*` before it builds a link, and ignores `AMAZON_TAG_ON_LIVE`. A test checks this. The biggest affiliate programme in India is therefore not available to the extension. Showing Amazon prices that came from the search API is already a risk on the site (AFFILIATE-SETUP.md), and the extension adds nothing to it because Amazon rows are plain links.
3. **Affiliate links appear only on a cheaper alternative the user clicks.** The Chrome Web Store affiliate policy (announced 11 March 2025, enforced from 10 June 2025) has three parts. First, "related user action is required before the inclusion of each affiliate code, link, or cookie". Second, the link must bring "a direct and transparent user benefit related to the extension's core functionality". Third, the programme "must be described prominently" on the store listing, in the UI, and before installation. The extension never changes the page the user is on. It never rewrites a link, never sets or overwrites a cookie, and never adds a link when nothing cheaper was found (it returns `no_cheaper` with plain links). The disclosure sits above the links in the panel, and also appears in the popup, the options page, the install page, the store description and the privacy policy. **Silently overwriting another site's affiliate cookie is forbidden. It also takes commission from creators who earned it, so it is not built and must never be built.**
4. **Fictional demo data is never shown on a real shop page.** The site's default `SOURCE_MODE=demo` has made-up offers. `/api/extcheck` answers `unavailable` unless a live or feed source is connected. Only tests set `EXT_ALLOW_DEMO=1`, and the panel labels that data DEMO.
5. **Remote code is banned, but remote data is fine.** Chrome Web Store policy prohibits "loading scripts from outside the package" and "using JavaScript's eval()". It allows "fetching a remote configuration file for ... determining enabled features" as long as the logic stays in the package. All code is bundled. The only remote call besides the price check is `/api/extconfig`, which is data: supported domains, minimum version, and a kill switch. Tests scan for `eval`, `new Function`, remote script tags and inline scripts.
6. **Single purpose:** "checks whether a trusted seller elsewhere is cheaper, delivered, for the product you are viewing". Passes and accounts support that one purpose. Price-drop alerts would be the same purpose (price of this product), but ship them as a clearly described feature of the same extension, not as a second tool.
7. **A privacy policy is required, with a Limited Use statement.** It is at `public/extension-privacy.html`. It includes the required affirmative sentence ("will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements") and names every recipient.
8. **Only the owner can publish.** Chrome's registration page says a developer must "pay a one-time registration fee", and that the email used "cannot" be changed later. The 2-Step Verification page says it "is required for all developer accounts prior to publishing". The fee amount appears as US$5 only on Google support threads, so treat it as **unverified**. Paying the fee is payment-country dependent (**unverified**, community thread). I did not and cannot create the account, pay, or verify identity. See the checklist in CHROME-STORE-LISTING.md.
9. **Review time:** "For most extensions, review is completed within a few days", sometimes a few weeks. New developers, new extensions and sensitive permissions get a closer look. Contact support after three weeks pending.

Other affiliate networks (Cuelinks, vCommission, Skimlinks, Awin, the Flipkart programme) may have their own rules for browser extensions. I did not read them: **unverified**. Check each network's terms before setting `AFFILIATE_DEFAULT_TEMPLATE` or `FLIPKART_AFFID` on a deployment that serves the extension. To keep the extension free of affiliate links while the site uses them, set nothing extra and ask me to add an `EXT_AFFILIATE=0` switch; it is a one-line change in `lib/ext.js`.

Sources:
- Chrome Web Store affiliate ads policy: https://developer.chrome.com/docs/webstore/program-policies/affiliate-ads (read 2026-12-16; no date shown on the page)
- Affiliate ads FAQ (coupon example, user action examples): https://developer.chrome.com/docs/webstore/program-policies/affiliate-ads-faq (read 2026-12-16)
- Policy update announcement, 11 March 2025, enforcement 10 June 2025: https://developer.chrome.com/blog/cws-policy-update-affiliate-ads-2025 (read 2026-12-16)
- Program policies (single purpose, permissions, Limited Use, privacy policy, remote code): https://developer.chrome.com/docs/webstore/program-policies/policies (read 2026-12-16)
- Register a developer account (one-time fee, permanent email): https://developer.chrome.com/docs/webstore/register (read 2026-12-16)
- 2-Step Verification requirement: https://developer.chrome.com/docs/webstore/program-policies/two-step-verification (read 2026-12-16)
- Review process and times: https://developer.chrome.com/docs/webstore/review-process (read 2026-12-16)
- Store images (128x128 icon, 1280x800 screenshots, 440x280 tile): https://developer.chrome.com/docs/webstore/images (read 2026-12-16)
- Privacy practices tab fields: https://developer.chrome.com/docs/webstore/cws-dashboard-privacy (read 2026-12-16)
- Amazon Associates Program Policies (client-side software, prices, caching), last updated 14 April 2026: https://affiliate-program.amazon.com/help/operating/policies (read 2026-12-16)
- Amazon Associates Operating Agreement, last updated 15 October 2025: https://affiliate-program.amazon.com/help/operating/agreement (read 2026-12-16)
- US$5 fee figure: Google support community threads only, **unverified**.

## How it works

1. **On a supported shop's product page**, the content script reads the page's own product data and nothing else. Sources, in order: JSON-LD (single object, arrays, `@graph`, `mainEntity`), schema.org microdata, OpenGraph product meta tags, and as a fallback the shop's product-title and price elements. It reads title, brand, model or MPN, GTIN, price and currency. A page without a product, such as search, category or cart pages, gets no badge and nothing is read further. The extension never reads browsing history, other tabs, cookies or form fields.
2. It shows one small badge, "Check cheaper on Landed". **Nothing is sent until the user clicks it.** Auto-check is off by default. If it is on, the service worker makes no request at all unless a connected pass is stored, and the server refuses automatic checks without a pass too (`auto_needs_pass`). An automatic check stays silent unless it finds something cheaper.
3. The service worker posts the fields, plus the shop **host name only** and the user's chosen country, to `/api/extcheck`.
4. The server checks the kill switch, the minimum version, a burst throttle and the **extension quota**. It then runs **the same comparison as the site** through `route()`. That means the same product-key cache, the same meters, pass caps, free-trial guard (2 lifetime searches for a free account, the canonical email and network rules), the same monthly ceiling, and the same circuit breaker. Signed-out callers get only the winner, as on the site.
5. It computes the page's own landed cost with the same `landedCost` code. The page's shipping is unknown, so it counts as 0 and the result says so. It reports `cheaper` only when a trusted offer from **another** shop is at least `EXT_MIN_SAVING_PCT` (default 3%) below that. The page price is used only inside this request and is never cached or stored.

Answer shape (compact; the full comparison is never sent):

```
{ state: cheaper | no_cheaper | unidentified | no_trusted | needs_variant | unavailable | limit | needs_plan | paused | auto_needs_pass | update_required | disabled | error,
  reason: cheaper_elsewhere | page_is_cheapest | no_other_shop | page_price_unknown | no_exact_match | no_product_name | no_trusted_offer | no_live_source | daily_cap | monthly_cap | store_unavailable | ...,
  product, dest, currency, page: { total, imported, note } | null, best: { shop, country, total, url, affiliate, trusted, estimate } | null,
  savings, alternatives: [up to 3, signed-out gets 1], disclosure, demo, label, checkedAt, fxDate, siteUrl, usage, estimateNote }
```

`GET /api/extconfig` returns `{ minVersion, disabled, supportedDomains, quotas, freeAccountLifetime, autoCheckNeedsPass, live, extensionIds, storeUrl }`. Until the router patch is applied it answers 404; the install page and the extension handle that.

## Cost safety

One fresh live comparison makes up to 4 market searches (`LIVE_MARKETS`, default IN, US, GB, AE) plus up to 3 seller-page lookups. That is about 7 paid calls, hard-capped at `LIVE_MAX_CALLS` (default 12) in `lib/live.js`. At the per-call prices in PRICING-AND-COSTS.md ($0.015 to $0.025, from third-party pages, **unverified**), a fresh comparison costs about **$0.105 to $0.175**, and up to $0.30 at the cap. A cached comparison costs $0.

What keeps the bill bounded:

| Guard | Default | Env |
|---|---|---|
| No check without a click (auto-check: pass holders only) | on | none |
| Shared cache by product key, the same one the site uses | 15 min live, 3 h feed | `LIVE_CACHE_SECONDS`, `CACHE_TTL_SECONDS` |
| Extension checks per day, signed out (per salted network hash) | 2 | `EXT_DAILY_ANON` |
| Extension checks per day, verified account without a pass | 5, but the site's free trial applies first: 2 full comparisons for the life of the account, cache hits included, so in practice 2 in total. Connecting a free account gives fewer checks than staying signed out; only a pass gives more | `EXT_DAILY_ACCOUNT` (and `FREE_ACCOUNT_SEARCHES`) |
| Extension checks per day with a pass (each fresh one also uses the pass's own cap) | 40 | `EXT_DAILY_PASS` |
| All extension checks per month | 20,000 | `EXT_MONTHLY_CHECKS` |
| Fresh searches per month on the free path (shared with the site) | 2,000 | `MAX_FRESH_PER_MONTH` |
| Store error | fails closed for everyone (the site's throttle and pass counter use the same store, so a pass cannot fail open safely) | none |
| Kill switch and minimum version | off, 0.1.0 | `EXT_DISABLED=1`, `EXT_MIN_VERSION` |

A check counts against the extension quota even when it is a cache hit or fails. That is simpler and errs on the side of the owner's money.

**Cost per 1,000 extension users** (fresh comparisons = users x checks per user per day x 30 x (1 - cache hit rate); $0.105 each):

| Checks per user per day | Cache hit | Fresh per month | Data cost per month |
|---|---|---|---|
| 0.2 | 50% | 3,000 | $315 |
| 0.2 | 80% | 1,200 | $126 |
| 0.5 | 70% | 4,500 | $473 |
| 1.0 | 80% | 6,000 | $630 |

Free-path fresh searches stop at `MAX_FRESH_PER_MONTH` (2,000, about $210 a month at $0.105), whatever the traffic. After that, signed-out and free users see "paused for the month" while cached products still answer. Pass holders are not under that ceiling, only under their pass cap.

**A finding for the owner (resolved: the weekly pass was cut from 70 to 30 searches on the owner's decision):** at about 7 calls per comparison, the **weekly pass lost money at full use**. 70 fresh searches x $0.105 = $7.35, against $4.99 less about 5% fees = $4.74. The day pass (10 searches, $1.05 cost against $1.89) is fine. Lower the weekly cap to about 40, raise its price, cut `LIVE_MARKETS` to the markets that matter, or set `LIVE_MAX_CALLS` lower. This applies to the site as much as to the extension.

## Authentication without secrets

- The extension holds **no API key of any kind**. A test scans every extension file and the zip for key patterns.
- **Connect flow:** extension popup, then "Connect Landed account", which opens `https://landed-wheat.vercel.app/extension.html#ext=<its own ID>`. The user clicks "Connect extension". The page gets the site's own access token (`accountToken()` in `public/common.js`, which refreshes the site's session if needed) and calls `chrome.runtime.sendMessage(<extension id>, { type: 'landed-connect', access, exp, plan })`. Only extensions whose manifest lists this origin under `externally_connectable` can receive it. The service worker checks `sender.origin` again and that the token looks like a JWT, and caps the expiry at 2 hours. It stores the token in `chrome.storage.local` and sends it as `Authorization: Bearer` to the API, where `supabaseUser()` verifies it with Supabase as for any site request.
- **Only the short-lived access token travels, never the refresh token.** Supabase rotates refresh tokens, so if the site and the extension both used one, each refresh would revoke the other's copy and sign the user out of the site. The cost: the connection lasts about an hour (Supabase's default access-token life). After that the extension falls back to signed-out checks and the popup says "Reconnect". A longer, safer option is a server-minted, extension-only token: a separate `kind: 'ext'` signed with `APP_SECRET`, valid 7 days, accepted only by `/api/extcheck`. It needs a small change in `resolveAccount` in `lib/router.js`, so it is not built.
- The pass token (`landed_plan`) is also sent if present, so pass quotas apply. It is a bearer credential that lasts as long as the pass, like on the site.
- **Which extension gets the token:** `public/extension-model.js` holds `EXTENSION_ID`, empty until the listing is live. Once it, or any ID in `EXT_ORIGINS`, is known, the page sends only to those IDs, so a crafted `#ext=` link cannot redirect the token. With neither set (developer builds), the page uses the ID in the address and asks for confirmation first.

Threat model:

| Threat | Effect | Mitigation |
|---|---|---|
| XSS on the Landed site | Script could read `landed_sb` from localStorage anyway (the site's existing risk), or push an attacker's token into the extension | Strict CSP with no inline script (unchanged). An attacker's token would only make the user's extension count against the attacker's quota. Tokens are short-lived |
| A malicious extension with an ID in the `#ext=` link | Could receive a token if the user confirms | Published ID or `EXT_ORIGINS` allowlist wins over the link. The developer-mode confirmation names the risk |
| Another extension on the same page | The connect message is not a `postMessage`, so page-level listeners cannot see it | `chrome.runtime.sendMessage` to one ID |
| Token theft from the device | About 1 hour of access to the user's Landed account and Supabase rows. The stored pass token is a bearer credential for the pass's whole life if copied out of storage | No refresh token stored. The extension stops sending both tokens once the connection expires. "Disconnect" and "Delete everything" in the options page remove both |
| A shop page sending crafted data | It can only change the title and price the extension sends | Server validation, a supported-host check, and the page price used for this answer only |
| A lookalike shop domain | The extension running on a phishing page | Exact domain or subdomain matching only. Tests refuse `amazon.in.evil.com`, `amaz0n.in`, `evil-amazon.in` and others |
| A web page calling `/api/extcheck` | Uses the visitor's own quota only | CORS exact-match allowlist (`EXT_ORIGINS` plus the site), no credentials, no wildcard. The real controls are quotas, because CORS does not stop scripts |
| A bad extension release | Wrong data or a flood of calls | `EXT_MIN_VERSION` and `EXT_DISABLED=1`, read by `/api/extconfig` and enforced again on every check |

## Patch for lib/router.js (please apply; I did not edit the router)

Two lines. Add the import near the other imports, and register the handlers next to the partner handlers:

```js
import { extHandlers } from './ext.js';
```

```js
// Browser extension: POST /api/extcheck and GET /api/extconfig (docs/EXTENSION.md). `route` gives it the same comparison as the site.
Object.assign(handlers, extHandlers({ json, bad, body, throttle, acct, getStore, route }));
```

`route` is a function declaration, so it is hoisted and usable here. After applying, `GET /api/extconfig` should return JSON, and `npm test` stays green. The extension tests call `extHandlers` with the real `route`, so they already exercise this wiring.

## CSP and headers

**No changes needed** to `lib/security.js`, `vercel.json` or `netlify.toml`:
- The install page talks to the extension through `chrome.runtime.sendMessage`, which `connect-src` does not govern. It loads only `extension.js`, `extension-model.js`, `common.js` and `styles.css` from `'self'`.
- The extension calls the API from its service worker. The site's CSP does not apply there. The manifest sets its own `extension_pages` CSP (`script-src 'self'; object-src 'none'; base-uri 'none'`).
- The API's `cross-origin-resource-policy: same-origin` does not block CORS-mode requests, and the service worker's host permission covers the API in any case.

## Environment variables

| Variable | Meaning |
|---|---|
| `EXT_ORIGINS` | Comma-separated `chrome-extension://<32-letter id>` origins allowed by CORS, also published as `extensionIds` |
| `EXT_STORE_URL` | The listing URL, published in `/api/extconfig` (the install page uses the constant in `public/extension-model.js`) |
| `EXT_MIN_VERSION` | Older extensions are told to update and get no checks |
| `EXT_DISABLED=1` | Kill switch |
| `EXT_DAILY_ANON`, `EXT_DAILY_ACCOUNT`, `EXT_DAILY_PASS`, `EXT_MONTHLY_CHECKS` | Quotas above |
| `EXT_MIN_SAVING_PCT` | Minimum saving to call something cheaper (default 3) |
| `EXT_ALLOW_DEMO=1` | Tests only. Never set it in production |

## Release steps (owner)

1. `node scripts/make-icons.mjs` (only if the icon changes), then `node scripts/pack-extension.mjs`. The test suite fails if the zip in `public/downloads/` is stale.
2. Deploy, so that `/downloads/landed-extension.zip` and `/extension.html` are live.
3. Follow CHROME-STORE-LISTING.md to publish.
4. After approval, set `STORE_URL` and `EXTENSION_ID` in `public/extension-model.js`. Set `EXT_ORIGINS=chrome-extension://<id>` and `EXT_STORE_URL` in Vercel, then redeploy.

## Monetisation

| Option | Allowed? | What it earns | Verdict |
|---|---|---|---|
| (a) Disclosed affiliate links on cheaper alternatives the user clicks | Yes under the CWS policy, as built. **Not for Amazon** (client-side software rule) | Unknown: clicks x purchase rate x order value x commission. No honest figure exists before data. Flipkart and network terms for extensions are **unverified** | Upside, not the plan |
| (b) Passes unlock 40 checks a day and auto-check | Yes. Stripe is test mode only; live payments need the owner to activate Stripe, switch keys and remove the `sk_test_` guard (README) | $1.89 net per day pass, $4.74 net per week pass | **Main lever** |
| (c) Free tier inside the free-trial guard | Yes, it is the funnel | $0, costs up to `MAX_FRESH_PER_MONTH` x $0.105 | Keep small |
| (d) Price-drop alerts | Later. Same single purpose. Needs the watch job from GROWTH-IDEAS idea 5, an email sender, and a "notifications" or alarms permission justification | Retention, not revenue | Phase 2 |
| (e) Sponsored placement | Only per PARTNER-PROGRAM.md: separate box, labelled Sponsored, never the "cheaper" claim, never the winner. The extension currently shows no sponsored rows | Small, manual sales | Not in v1 |

Not allowed and not built: rewriting the current page's links, adding affiliate parameters on navigation, setting or overwriting affiliate cookies, "activate cashback" pop-ups without a real discount, and selling or sharing browsing data.

**Break-even** (data cost only, $0.105 per fresh comparison; a pass holder assumed to use 20 fresh searches, so a week pass leaves $4.74 - $2.10 = $2.64 margin; fixed hosting not included):

| Users | Checks per user per day | Cache hit | Free fresh per month | Free-path cost | Week passes needed per month | As % of users |
|---|---|---|---|---|---|---|
| 1,000 | 0.2 | 50% | 3,000, capped at 2,000 | $210 | 80 | 8.0% |
| 1,000 | 0.2 | 80% | 1,200 | $126 | 48 | 4.8% |
| 5,000 | 0.2 | 80% | 6,000, capped at 2,000 | $210 | 80 | 1.6% |
| 10,000 | 0.5 | 80% | 30,000, capped at 2,000 | $210 | 80 | 0.8% |

These are arithmetic on assumptions, not forecasts. Without the 2,000 cap the 10,000-user row would cost about $3,150 a month.

**Recommendation:**
1. Ship v1 for **pass holders and signed-in users first**: list it on the store as an add-on to Landed, not as a free mass-market tool.
2. Keep `EXT_DAILY_ANON` at 2 or lower. Add a "cache only for signed-out extension checks" mode. That needs a `cacheOnly` flag in the compare path of `lib/router.js`, so I did not build it. It would make signed-out extension use cost $0.
3. Fix the weekly pass economics (see Cost safety) before taking real money.
4. Turn on non-Amazon affiliate wrapping only after reading each network's extension rules.
5. Measure for a month (checks, cache hit rate, pass conversion from the extension) before spending on promotion.

## Known limits and shortcuts

- The selector fallback for Flipkart, Best Buy and others uses class names that shops change often. JSON-LD and meta tags are the reliable path. When a selector breaks, the badge simply does not appear on that shop.
- Amazon's `.a-offscreen` picks the first price on the page, which is usually but not always the main one.
- Single-page navigation: the badge stays from the first product page, and the product is read again at click time.
- The GTIN is validated and accepted but not yet used in the search (the search API works on names). It is a better cache key later.
- The extension quota is not refunded when the comparison fails.
- Only Chrome (and Chromium browsers that accept Chrome Web Store extensions) is targeted. A Firefox build would need `browser_specific_settings` and a separate AMO review.
- The extension could not be loaded and clicked in a real Chrome in this session. Its pure logic is tested in Node. Load it unpacked and try one product page per shop before submitting.
