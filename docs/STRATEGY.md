# Landed strategy: accuracy, ease, USP and a 30-day plan

Written 2026-12-16 from the code in this repo and the live `/api/status` response on that day. Feature ideas in detail are in [GROWTH-IDEAS.md](GROWTH-IDEAS.md). Where the README and the code disagree, this document follows the code and says so.

## 0. The one thing to fix first

The live site answers `/api/status` with `"mode":"live"` and `"store":"memory"`. `lib/store.js getStore` falls back to memory when neither `UPSTASH_REDIS_REST_URL`/`KV_REST_API_URL` nor `SUPABASE_URL` + `SUPABASE_SERVICE_KEY` are set. Supabase sign-in works (it only needs the anon key), so the likely cause is a missing `SUPABASE_SERVICE_KEY` (plus running `docs/supabase-kv.sql`), or no Upstash database. Live search runs anyway, which means `LIVE_ALLOW_MEMORY=1` is set.

What that breaks today, on Vercel where every function instance has its own memory:

| What | Code | Effect in production |
|---|---|---|
| Price history | `lib/pricehist.js recordPoint` returns early when `!store.durable` | Nothing is recorded. "Buy now or wait", price-drop alerts and any index page have no data yet, not just too few days |
| Owner stats | `lib/analytics.js record` writes to the memory store | `/api/stats` shows one instance's counts, reset on every cold start. Section C metrics are not trustworthy until this is fixed |
| Free-search limits | `lib/abuse.js`, `lib/limits.js` | Counters differ per instance, so a visitor can get more than 2, and a returning visitor may be told they have used theirs |
| Saved searches, referral joins, link-check stats | `router.js history`, `recordJoin`, `recordLinkChecks` | Off or lost |
| Cache | `limits.js cached` | Hit rate is per instance, so the SerpApi bill is higher than the cost model assumes |

Fix: set `SUPABASE_SERVICE_KEY` in Vercel (server only) after running `docs/supabase-kv.sql`, or add the Vercel Upstash integration. Then remove `LIVE_ALLOW_MEMORY`. This is a config change, not code, and every growth feature below depends on it. Do not test by calling `/api/compare` on production in a loop: each fresh call spends about 4 SerpApi searches plus up to 3 lookups (`lib/live.js callCtx`, default cap 12 calls).

## A. Accuracy and ease

### A1. The visitor journey as the code behaves

1. **First visit, no account.** Country is guessed from the time zone (`app.js` line 53). The Photo button is always shown, but `vision` is `false` on the live site, so a photo returns "Photo recognition is off" (`router.js resolve`).
2. **Pasting a link.** `lib/linkparse.js` reads the name from the URL text only. Amazon `/dp/` links with a slug work; short links (`amzn.to`, `fkrt.it`, `dl.flipkart.com`) and AliExpress links return no name. The visitor sees a "Is this the product?" box and must click again (`app.js resolveInput`).
3. **Typing a short name like "S25".** No confirm box: it goes straight to compare. `lib/aliases.js canonicalQuery` rewrites "S25" to "samsung galaxy s25". Brand-less names are being fixed by another agent (`refineFromListings`, `aliases.js`), so they are not repeated here.
4. **"Which version?"** If no storage is given and listings show 2 or more sizes, the server returns `needsVariant` (`router.js` lines 154 to 159). That first search is refunded for free accounts (no results, so `quota.keep` stays false). Picking a size reuses the cached listings (`buildQuery` leaves storage out), so it costs no SerpApi call, but it does count as the visitor's search.
5. **Free limits and the paywall.** Live limits: 2 fresh searches a day signed out (`limits.js anon`, default 2) and 2 searches for the life of a free account (`freeAccount`). The README still says 5 a day signed out and 100 a day signed in, and mentions a $5.99 Pro plan that `lib/plans.js` no longer has (Day pass $1.99 for 10 searches, Weekly pass $4.99 for 70). After that, `reserveFreeSearch` throws 402 `needsPlan` and the page shows "See passes".
6. **Paying.** `assertTestKey` refuses any key that is not `sk_test_`/`rk_test_`. On the live site `payments` is `true`, which means a test key: a real card cannot be charged. The paywall is therefore a dead end for real visitors today.
7. **Sign-in.** Email magic link or Google/GitHub through Supabase. The link sends the visitor back to `/` and `adoptSession` re-runs `lastQuery`, but `lastQuery` lives in page memory and is empty after the redirect.
8. **Reading a result.** Signed out: one receipt (the winner) plus a locked teaser (`compare.js limitForAnon`). Signed in: every offer, sort and filter, refurbished and used ranked apart.
9. **Clicking out.** The link is the seller page only for the top 3 offers that `resolveDirect` resolved; others open Google Shopping first ("See listing"). Amazon listings from SerpApi carry no Associates tag unless `AMAZON_TAG_ON_LIVE=1`.
10. **Coming back.** Saved searches need a durable store (off). The pass token sits in `localStorage` (`landed_plan`), so a pass bought on a phone does not work on a laptop.

### A2. Top 10 accuracy risks, ranked by user impact

| # | Risk | Severity | Evidence in code | Smallest fix |
|---|---|---|---|---|
| 1 | **Unknown shipping can win.** Every listing starts with `shipping: 0`; `shippingKnown` is true only when the text contains "free" (`live.js parseSerp` line 67). Only the top 3 get real shipping from `resolveDirect`, then `compareOffers` reranks. A listing whose shipping was never read can become the winner because its total leaves shipping out | High | `live.js` 67, 71; `router.js` 191 to 204 | Rank offers with `shippingKnown === false` after known-shipping offers within a 3% band, or require a resolved winner: if the winner still has unknown shipping after the lookups, label the verdict "cheapest, shipping not confirmed" instead of "Cheapest trusted" |
| 2 | **Import duty estimate too low for cheap items.** India uses heading 9804 (10% + 10% surcharge, 18% IGST), verified in `docs/DUTY-SOURCES.md` and `IMPORT-GUIDE.md`. Courier handling fees are not included anywhere, and for a low-value item they can exceed the duty | High for imports | `landed.js` comment line 6; `IMPORT-GUIDE.md` "Couriers charge... amounts not known" | Add a visible "plus courier clearance fee, not included" line on every imported receipt, and a per-courier fee field in the duty table once read from DHL/FedEx India pages |
| 3 | **Trust "CLEARED" on thin data.** Live offers always have `rating: null` and `returnDays: null` (`parseSerp`). A domestic offer is scored on seller type (inferred from the shop name), protection (inferred), warranty (inferred because it is domestic) and https: 70% coverage, and all four can come from inference | High | `live.js` 72, 75; `trust.js` 41 to 51 | Show "3 of 6 checks inferred from the shop name" on the stamp; fill `returnDays` for the top 10 Indian retailers in `lib/retailers.js` with the date read (already planned in DATA-SOURCES.md) |
| 4 | **Delivery time not shown.** SerpApi `delivery` text is read only to test for "free" and then dropped. No delivery date or days exist in any offer | Medium-high | `grep -i deliver lib/` finds only `live.js` 67 | Keep the raw `delivery` string as `offer.deliveryNote` (shown as "per listing") and show it on the receipt. No estimate of our own |
| 5 | **Stale price.** Live cache is 15 minutes (`LIVE_CACHE_SECONDS` 900); the receipt shows "checked HH:MM". With the memory store, the age is honest but per instance. The bigger stale risk is the shared link (A3 #4) | Medium | `router.js` 123; `app.js metaBlock` | Show the age in minutes ("checked 12 min ago") rather than a clock time, which reads as "now" to most people |
| 6 | **Wrong variant from link names.** A link without storage or colour in the slug becomes a name without them; Flipkart slugs often omit storage. The confirm box asks, but the visitor can click straight through | Medium | `linkparse.js`; `app.js` 243 | Already asked by the "which version?" step for storage. For colour, keep `colourNote` (exists). No new work beyond making the confirm box show the detected chips as buttons |
| 7 | **Dead or wrong link.** Only the top 3 direct links are checked, inside a 2 s budget; Google-first links are never checked by design | Medium | `router.js` 206 to 216; `LINK-CHECKING.md` | Fine as is. Surface `linkStatus` on the receipt ("seller page checked 2 min ago" exists); log dead counts once the store is durable |
| 8 | **Imports almost never trusted.** `shipsToDest` is null for every foreign listing, so imports land in "held back". Accurate, but it hides the cross-border story the brand is built on | Medium (product) | `live.js` 75; `compare.js` 14 | Record "ships to India: yes/no, read on <date>" for 10 to 20 big foreign shops in `retailers.js`, each read on the shop's own shipping page |
| 9 | **Currency.** `currencyOf` skips any listing whose currency is unclear (good). `convert` uses ECB rates via frankfurter, dated. Card FX fee defaults to 0%, so imports look cheaper than a real Indian card makes them (typically a few % plus GST on the markup) | Low-medium | `app.js` fxFee default 0; `landed.js` 98 | Default the card fee to a labelled typical value per destination with a source, or ask once and remember it |
| 10 | **Category guess sets the duty band.** `dutyCategory` is a keyword guess (the code itself says a Nike T-shirt can count as footwear). For India it does not matter (9804 is flat), but for GB/DE/US it changes duty by up to 16 points | Low for India, medium for UK/EU | `landed.js` 71 comment | Pass `parsed.kind` from `product.js` into the offer as `offer.category` so duty uses the same category as matching |

Already being fixed elsewhere: brand-less query matching (`refineFromListings`, `lib/aliases.js`). Not repeated here.

### A3. Top 10 friction points, ranked by user impact

| # | Friction | Severity | Evidence | Smallest fix |
|---|---|---|---|---|
| 1 | **The paywall cannot take real money.** Stripe is test-only, so search 3 ends at a checkout no real card can pass | Critical | `plans.js assertTestKey`; status `payments: true` with a test key | Until live payments are approved, replace the paywall with "Free searches are used up for today. Leave your email and we will tell you when passes open" (uses the existing opt-in flag) and raise the anon limit while the store is memory-only |
| 2 | **Signing in gives you fewer searches.** Signed out: 2 a day, every day. Free account: 2 for life. The unlock button asks people to trade a renewable allowance for a smaller one | High | `limits.js` 3 to 4; `router.js` 112 | Give a free account at least the anon daily allowance (for example 3 a day), and keep the lifetime cap only for the "every offer" view if needed |
| 3 | **Sign-in loses the search, then charges for it again.** The magic link reloads `/`, `lastQuery` is empty, and the re-run (if the visitor types it again) counts against the 2 lifetime searches even on a cache hit ("cached or not", `DATA-SOURCES.md`) | High | `app.js adoptSession` 95; `router.js` 115 | Save `lastQuery` and `dest` to `sessionStorage` before `openAuth`, re-run on return; do not count a re-run of the same query within 30 minutes |
| 4 | **Shared links cost the friend a search, and the owner money.** `?q=...&ref=share` re-runs compare. After 15 minutes it is a fresh SerpApi search on the recipient's 2-a-day allowance | High (blocks virality) | `app.js shareUrl`, bottom loader | Make shared results free to view: a share creates a snapshot (stored result for 24 h) and `/?s=<id>` renders it with "prices as of <time>, check again" |
| 5 | **Photo is sold but switched off.** `renderPlans` lists "Photo search included" on both passes and the Photo button is always visible, but `vision: false` | High (honesty) | `app.js renderPlans` 198; status `vision: false` | Hide the button and the plan line when `status.vision` is false. One-line conditions |
| 6 | **Day pass renews every day.** Both passes are subscriptions (`autoRenew: true`); the day pass bills daily until cancelled. People buy a day pass expecting one day | High (trust, chargebacks) | `router.js checkout` 377; `plans.js recurring: 'day'` | Make the day pass one-off (`mode: payment`). Keep weekly as the renewing option |
| 7 | **Prices in USD for an India-first product.** $1.99 on an Indian card means a forex markup and a foreign-transaction step | Medium | `plans.js stripeParams` currency `usd` | Charge INR for IN visitors (Stripe supports INR), or Razorpay later as the README already suggests |
| 8 | **The pass lives in one browser.** `landed_plan` in localStorage; no link to the account | Medium | `app.js api` 18 | Store the Stripe session id on the Supabase user (metadata) and restore the token on sign-in |
| 9 | **Two clicks for a link, one for a name.** Links always stop at the confirm box, even when the name is clear | Low-medium | `app.js resolveInput` 239 to 244 | Auto-continue when the detected name has a brand, a model and (for phones) a storage size; keep the box for the rest |
| 10 | **Long, dense results.** Notes, coverage, specialists, variants and history all render under one heading; the answer is a single sentence near the top | Low-medium | `app.js render` | Put a 3-line "answer card" first (price, shop, delivery note, trust count), with the rest under "Details" |

## B. USP and virality (summary)

The full list of 12 ideas, with data, cost, risks and build plans, is in [GROWTH-IDEAS.md](GROWTH-IDEAS.md). The honesty rule for all of them: no number on a shareable surface unless it came from a real listing or a cited source, with its time stamp.

**Landed's real USP**, in one line: the only tool that tells an Indian (or Gulf, UK) buyer what an item costs *delivered to their door from any country*, with duty, and which of those sellers is safe, while saying what it does not know. Competitors cover parts: Smartprix and 91mobiles compare Indian stores; Keepa and camelcamelcamel track Amazon history; PriceHistory covers Indian marketplaces; idealo and PriceRunner compare within one country (PriceRunner sorts by price excluding shipping by default); Google Shopping's price insights are US-only and based on price plus shipping, not duty. None show landed cost across borders with a visible trust checklist.

**Build first:**
1. **Shareable find card + free shared snapshots** (ideas 1 and 2 in GROWTH-IDEAS). It fixes friction #4 and turns every search into a free ad. Small build, zero dependencies.
2. **"Real price of X" pages and the weekly India vs abroad index** (ideas 3 and 4). Search traffic and press: iPhone price gaps are covered by Gulf News, Khaleej Times and Business Today at every launch, all on sticker price. Landed can publish the landed version. Needs the durable store.
3. **Price watch with email alert** (idea 5). The retention loop, and the reason to sign in. Needs the durable store and an email sender.

## C. 30-day plan

### Week 1 (days 1 to 7): make the numbers real and the paywall honest
- Connect the durable store (section 0). Remove `LIVE_ALLOW_MEMORY`.
- Hide Photo when `vision` is false; make the day pass one-off; fix the paywall message while Stripe is test-only (A3 #1, #5, #6).
- Save the query across sign-in (A3 #3). Raise free-account allowance to at least the anon one (A3 #2).
- Fix the README limits and plans so the docs match `limits.js` and `plans.js`.
- Instrumentation (small changes to `lib/analytics.js` allow-lists and `app.js track`):
  - add `click` (outbound, with `aff: yes/no`, no URL) and `share` events;
  - split `res: 'nomatch'` into `variant` (which-version asked) and `nomatch`;
  - stop counting `?ref=share` as the referral programme in `sourceOf` (use `src: share`).
- **Milestone:** `/api/stats?days=7` shows non-zero, stable counts across two days and two deploys.

### Week 2 (days 8 to 14): accuracy where it moves money
- Shipping-unknown cannot win silently (A2 #1); keep the delivery note (A2 #4); "N of 6 checks inferred" on the stamp (A2 #3); courier-fee line on imports (A2 #2).
- Record return days and "ships to India" for the top 10 to 20 retailers in `lib/retailers.js`, each with the date read.
- Ship the find card and shared snapshots (GROWTH-IDEAS 1 and 2).
- **Milestone:** share events above 5% of `res: ok` searches; shared visits render without a fresh paid call.

### Week 3 (days 15 to 21): pages that search engines and press can find
- Price history has been recording since week 1. Publish "Real price of X" pages for 10 to 20 products people already search (use `/api/stats` counts and the owner's own judgement, never invented popularity).
- Publish the first weekly India vs abroad landed-cost index (5 phones, 2 laptops, 2 consoles, 1 earbuds). Note in the page that history starts on the first recorded day.
- Add `og:image` to `index.html` (today it uses `twitter:card` "summary" with no image) and per-page images for the real-price pages.
- **Milestone:** index page live with every number dated and linked to its listing; at least 3 outreach emails to tech and Gulf/India expat writers who already cover iPhone price gaps.

### Week 4 (days 22 to 30): retention and the first payments
- Price watch with email alert (GROWTH-IDEAS 5) for signed-in users, opt-in only, capped at 5 watches per free account.
- If Stripe live activation is approved by the owner: switch to live key, INR for India, one-off day pass. Do not do this without the owner's approval; it is an irreversible money step.
- First "Biggest landed-price gaps this week" email to the opt-in list only (docs/EMAIL-LIST.md rules).
- **Milestone:** first watch alert sent from a real recorded drop; first real paid pass, or a clear reason why not.

### Metrics to watch (from `/api/stats`, once the store is durable)

| Metric | Where it comes from | Healthy direction in 30 days |
|---|---|---|
| Visits by source (`src`: google, whatsapp, reddit, x, referral, direct) | `ev: view` dims | whatsapp + referral + share growing week on week |
| Search success split (`res`: ok, nomatch, variant once split, unavailable, error) | `ev: search` | ok above 70% of searches; error under 5% |
| Search wait (`lat`, `avgSearchWaitMs`) | search events | most under 5 s |
| Paid calls per comparison (`paidCalls.avgPerComparison`) and budget hits | `recordPaidCalls` | at or under 5; cache keeps it down as traffic grows |
| Link check outcomes (ok, dead, wrong-page, unknown) | `linkReport` | dead + wrong-page under 5% |
| Affiliate coverage (`aff`: with your ID vs plain; top `plainhost`) | `linkStats` | the top plain hosts become the owner's list of programmes to join |
| Free-trial denials by reason | `abuseReport` | "account" denials rising means demand for passes; "store" must stay 0 |
| Signups and checkout starts (`ev: signup`, `checkout_start`) | events | checkout_start per 100 searches, then real purchases once live |
| New after week 1: outbound clicks and shares | to be added | clicks per ok search above 30%; shares above 5% |

What these stats cannot tell you: whether the price was right. Spot-check 10 results a week by hand against the seller page and log mismatches in a simple sheet. That is the only true accuracy metric.
