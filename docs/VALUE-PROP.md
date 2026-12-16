# What Landed sells now, and why anyone would pay

Written 2026-12-16, after the research in [PAIN-POINTS.md](PAIN-POINTS.md). Replaces "what we sell" in STRATEGY.md section B.

## The positioning in one sentence

> **"Before you pay a shop you don't know, or bring something in from abroad, Landed tells you in one screen whether the shop looks fake, what it really costs at your door with duty, and whether the warranty still works in India."**

Google Shopping answers "who is cheapest". Landed answers "should I pay this, here, at all". That is the question people currently take to forums and to strangers, and it is the one with real money attached: a fake shop takes the whole amount, a customs surprise adds a third, a void warranty turns a saving into a loss.

## What was built

| Page | API | What it does | Cost per use | Free or paid |
|---|---|---|---|---|
| `/shop-check.html` | `POST /api/shopcheck` | Paste any shop link: official-domain match, lookalikes (typos, digit swaps, same name with another ending, brand plus sale word, brand in a subdomain, homographs), stores on platforms like Shopify or Instagram judged by the seller's own name, domain age and registrar from public RDAP, shorteners, IP hosts, http, cheap endings, too-low price, "first copy" wording. Never says "safe". Shows official help numbers (1930, 1915, KYM 14422) read on gov.in pages | About $0: one free RDAP call, cached a day; no price search | **Free, unlimited** (throttled at 40 a day per visitor). It is the hook |
| `/decide.html` | `POST /api/decide` | Buy in India or import: cost to the door by courier (sourced duty), by a travelling friend (Rs 75,000 CBIC allowance), forwarder (no invented number), warranty fact per brand (Apple policy; Samsung support reply; others "unknown"), the customs gift trap, the courier fee we cannot quote, IMEI check for phones, and a plain recommendation. Manual entry until patch 6 links it from Import results | About $0: cached ECB rates, no price search | **Free** |
| `/watch.html` | `GET/POST /api/watch`, `GET /api/watchoff` | Price-target watch, and a return-window watch for things already bought. Emails are listed by an owner-run script (`scripts/watch-alerts.mjs`); the site never sends email | $0 per watch: prices come only from searches people already ran (shared per product) | 3 watches free, 25 with a pass. **Inert until the store is durable** (refuses with a clear 503) |

Code: `lib/shopcheck.js`, `lib/rdap.js`, `lib/decide.js`, `lib/watch.js`, `lib/value.js` (one factory), `data/official-domains.json`, `data/rdap-bootstrap.json`, `data/warranty-facts.json`, `public/value-ui.js`, and a marked block at the end of `public/styles.css`. Tests: `test/shopcheck.test.js`, `test/decide.test.js`, `test/watch.test.js`.

## The BuyHatke and magicpin ideas, judged

| Idea | Verdict | Why |
|---|---|---|
| **Price-drop protection after purchase** ("claim your refund") | **Rejected as framed.** Built the honest version: a return-window watch | Zoutons read Vijay Sales, Flipkart, Amazon, Croma and Myntra terms on 15 Nov 2026: none has a price-drop or price-match clause. Amazon ended adjustments around 2016. No Indian card price-protection terms found. Selling a "claim" would sell a right that does not exist. The watch says so in every email |
| **Watchlist and target alerts** | **Built** (inert until durable store) | Real demand (BuyHatke reviewers single out drop alerts). Cost made flat: a watch never triggers a search, so 1,000 watchers of one phone cost the same as one |
| **Forced daily refresh for watched products** | Rejected for now | One fresh comparison is about 7 paid calls, $0.105 to $0.175 (measured by the extension work). Daily for one product: $3.15 to $5.25 a month. A free tier cannot carry that, and a pass at $4.99 would be spent on two products |
| **Cashback for buying** | **Rejected** | Amazon's Associates Program Policies forbid giving any consideration (money, rebate, discount, points) for using its links. Flipkart, Cuelinks and EarnKaro rules need a publisher login and were not verified. Cash payouts also need KYC and fraud handling |
| **"Landed credits" off the pass price** | **Rejected** for Amazon (a discount is consideration). Possible later only on a network whose terms the owner reads and that allow incentives, with conversions confirmed from the network's own report |
| **Coupon and card-offer stacking feed** | Deferred | `lib/savings.js` already applies a feed and marks codes older than 14 days as stale. What is missing is a maintained source. Bank offers change per sale and per card (Flipkart's own FAQ says to check on the payment page). Cheapest honest version: a dated list of links to each bank's official offer page, owner-maintained. Not built because a stale offer list is worse than none |
| **Streaks and points (magicpin style)** | **Rejected** | Without a verified purchase signal, points reward searching, which costs money and can be farmed by scripts |
| **Weekly "biggest real price gaps" radar** | Deferred until the durable store | 10 products a week is 10 comparisons: $1.05 to $1.75 a week. Affordable, good for press and SEO, but it needs stored snapshots to be honest |
| **Group imports splitting a forwarder** | **Rejected** | Pooling several people's goods into one consignment raises commercial-import and liability questions we have not verified; Landed would be organising shipments, which it says it does not do |
| **Matching strangers who carry goods** | **Rejected** | CBIC: commercial quantities are not bona fide baggage even on payment of duty (traveller guide Q6, in IMPORT-GUIDE.md). Carrying for strangers is also a known smuggling and fraud risk for the traveller |
| **Savings guarantee** | Rejected | We cannot measure what a person would otherwise have paid |

## The money: what each thing costs, and what a pass should be

Measured cost of one fresh comparison: about 7 paid calls, **$0.105 to $0.175**. Payment fees about 5%.

| Plan today | Price | Net after fees | Cost at full use | Result |
|---|---|---|---|---|
| Day pass, 10 searches | $1.99 | $1.89 | $1.05 to $1.75 | Thin margin |
| Weekly pass, 70 searches | $4.99 | $4.74 | $7.35 to $12.25 | **Loses money** |

Shop checks, decide answers and watches cost about nothing, so they belong in the free tier: they are what makes people come back and trust the paid searches.

**Recommended redesign** (owner decision; `lib/plans.js` is not changed here):

- **Free:** unlimited shop checks and buy-or-import answers; 2 fresh price searches a day (as now); 3 watches.
- **Search pass, one-off, Rs 199 (about $2.35): 12 fresh searches over 7 days**, 25 watches, every offer and filter. Cost at full use 12 x $0.175 = $2.10; net about $2.23. Never loses money, even at the top of the cost range. Cached repeats should not count against it.
- Drop the 70-search weekly pass, or cut it to 25 searches at $4.99 (cost at most $4.38 against $4.74 net).
- Price in INR for Indian visitors (STRATEGY A3 #7).

**Why someone pays (real arithmetic, no invented savings):** the pass is worth it to a person who is about to spend Rs 20,000 or more on a phone, laptop or console and wants every shop in India and abroad, with duty, compared against each other. One fresh search answers that. At Rs 199 for 12 searches, the pass costs under 1% of a Rs 20,000 purchase. Whether it saves more than that depends on the product and the day, and Landed should never claim a figure it did not measure.

## Patches for the owner to apply

**1. `lib/router.js`** (two lines). Add the import with the others:

```js
import { valueHandlers } from './value.js';
```

and after the `partnerHandlers` line:

```js
Object.assign(handlers, valueHandlers({ json, bad, body, throttle, acct, getStore, paid, getRates }));
```

All names already exist in router.js. This adds `/api/shopcheck`, `/api/decide`, `/api/watch` and `/api/watchoff`.

**2. CSP:** no change. RDAP is called from the server, and the pages load only their own scripts and the fonts already allowed. `lib/security.js`, `vercel.json` and `netlify.toml` stay as they are.

**3. Navigation, `public/common.js` `NAV`:** add after the "How it works" link:

```html
<a href="/shop-check.html">Shop check</a><a href="/decide.html">Buy or import?</a>
```

Add `<a href="/watch.html">Watches</a>` only once the durable store is on.

**4. `public/sitemap.xml`:** add `/shop-check.html` and `/decide.html`. `/watch.html` is `noindex`.

**5. Watch alerts, once the store is durable:** set `SITE_URL`, then run `node scripts/watch-alerts.mjs` daily, send the printed emails with your email service, then run it again with `--mark`. Follow docs/EMAIL-LIST.md.

**6. Link Import results to the decide page** (today `/decide.html` is manual entry; it already prefills and runs itself from `?brand=&category=&origin=&price=&currency=&india=`). In `public/import.js`, right after `out.append(vb);`:

```js
if (v.imported && v.india) { const o = v.imported.offer, q = new URLSearchParams({ brand: j.product?.brand || String(j.product?.name || '').split(' ')[0], origin: o.country, price: o.price, currency: o.currency, india: Math.round(v.india.landed.total) }); const a = el('a', 'go sm ghosty', 'Warranty and customs traps for this import'); a.href = '/decide.html?' + q; out.append(a); }
```

**7. `public/privacy.html`:** add one line: "If you set a price watch, we store your account email, the product name and your target or purchase price so we can email you about it. Stopping a watch (the link in every email) deletes the email from it."

**8. Optional accuracy fix:** in `compareCore`, add `historyKey: liveKey` to the payload, so a "watch this" button on results can use the exact key the search recorded (today a watch keys on the typed name; marked `shortcut:` in `lib/watch.js`).

## Home page hero (index.html is being edited by other agents; apply by hand)

Replace the `<h1>` and the first `.lede` in `public/index.html` with:

```html
<h1 class="r">Know before <span class="hl">you pay.</span></h1>
<p class="lede r">Is the shop real? Is the deal real? Is it cheaper to import, once duty and the courier are paid, and will the warranty still work in India? Landed checks all of it and shows you why.</p>
```

and add a second button beside the search: `<a class="go ghosty" href="/shop-check.html">Check a shop</a>`.

## Risks

- **False reassurance.** A shop can pass every check and still be a scam. Every result carries "we cannot prove that any shop is honest", and no verdict says "safe".
- **False alarms.** A genuine new shop will show as "red flags" if its domain is under 90 days old, and a reseller using a brand name shows a warning. The reasons are shown, so the visitor can judge.
- **Official-domain list.** `data/official-domains.json` is a short, hand-kept list. A missing domain of a real brand would make it look like a lookalike of itself. Add domains only after reading them on the company's own site.
- **Warranty facts age.** Apple's India warranty page returned 404; the US text is cited. Samsung's fact is a support reply, labelled as weaker. Re-read both every quarter.
- **Courier fees** are still not quoted, only warned about.
- **Watches send nothing** until the store is durable and the owner runs the script.
- **Watch key match is untested against real searches.** A watch keys on `parseProduct(typedName).key`; the router records history under the key after `refineFromListings`, which can add a brand. Until patch 8 is applied, a brand-less name may never match. The tests cannot catch this because they record under the watch's own key.
- **Shared dependency.** `lib/shopcheck.js` imports `classifyRetailer` from `lib/retailers.js`, which another agent is editing. A change in its return shape could change the name-only check (covered by three tests).
- **Platform hosts.** Shops on Shopify, Instagram, WhatsApp and similar are judged by the seller's own part of the address; the list of platforms is hand-kept.
