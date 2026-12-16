# Link checking: are the seller links still alive?

`lib/linkcheck.js` checks whether the page a result points to is still there, just before the result is shown. It is a liveness check of a URL the search API already returned. It never reads prices, stock or product data from the page.

## Where result links come from (read from the code)
- `lib/live.js parseSerp` sets `offer.url` from SerpApi's `link` or `product_link`. When that is a Google page, `directLink` is false.
- For the winner and the next 2 offers, `resolveDirect` (called in `lib/router.js compareCore`) swaps in the seller's own product page from SerpApi's product API and sets `directLink: true`.
- `lib/compare.js attach` wraps `offer.url` with `lib/affiliate.js buildAffiliateLink`. The page renders `row.link.url`, not `offer.url` (public/app.js).
- Hosts seen: Google Shopping pages, the big marketplaces (Amazon, Flipkart, eBay, Walmart), chain retailers (Croma, Best Buy, Currys, Argos) and small shops.

Failure modes: 404 or 410, a redirect to the home page or a search page, a "currently unavailable" page that still answers 200, redirect chains, and bot walls that look like failures but are not.

## What is checked, and what is not
- **Checked:** the plain `offer.url` of the top offers (winner first), and only when `directLink` is true.
- **Never checked: affiliate-wrapped URLs.** A server request through an affiliate redirect can count as a click, which breaks network rules and pollutes the owner's stats. The affiliate link is built from the same seller URL, so checking the seller URL is enough. A broken affiliate *network* is not detected. That is a separate, owner-level check.
- **Never checked:** Google pages (Google answers servers with consent or "sorry" pages, which would look like failures), anything on serpapi.com, and any URL that carries `api_key`.

## API
```js
checkLink(url, { fetchFn, resolve, timeoutMs = 2500, now, signal })
  -> { status: 'ok' | 'dead' | 'unknown' | 'wrong-page', code, finalHost, reason, checkedAt }
checkOffers(offers, { max = 3, concurrency = 3, budgetMs = 2000, timeoutMs = 1500, cache, fetchFn, resolve })
  -> { [offer.id || offer.url]: result }     // never mutates offers
applyLinkResults(compareResult, results, helpFallback = googleShoppingFallback)
  -> new compare result                       // pure
```
`applyLinkResults` takes the object `compareOffers()` returns (winner, others, held, cheaperButHeld, bestWithSavings), because the UI reads those rows and their `link`.

## How a link is classified
| Outcome | Status | Why |
|---|---|---|
| 2xx | ok | Reachable. See the limits below: this does not prove the product exists. |
| 404 or 410 (HEAD, then confirmed by GET) | dead | Some servers answer HEAD wrongly, so a GET must agree before we say dead. |
| 2xx GET whose `<title>` says not found | dead | Soft 404. Only seen when the GET fallback ran. |
| Redirect, same shop, product page to home, locale home (`/en-in`), search or category page | wrong-page | The product is gone or was renamed. |
| Redirect to another domain (even its home page) | ok | More often geo routing (amazon.in to amazon.com) than a missing product. |
| Redirect to a sign-in page or to `/blocked`, `/captcha` | unknown | A wall, not a verdict. |
| 403, 429, 5xx, timeouts, challenge pages (Cloudflare `cf-mitigated`, DataDome, "Robot check", "Just a moment") | unknown | Big retailers block bots. A false "dead" would hide a good deal. |
| Redirect loop, more than 5 hops, missing Location | unknown | Loops are often cookie checks that browsers pass. |
| Any SSRF refusal | unknown | A policy refusal is not a fact about the seller. |

Method: HEAD first. If HEAD answers 400, 403, 405 or 501, or says 404 or 410, one GET follows. The GET reads at most 64 KB and then closes the socket. Redirects are followed by hand (up to 5), and every hop is re-validated.

## Safety (SSRF)
Seller URLs come from a third party and can point anywhere, so every hop is treated as hostile.
- https only, port 443 only, no user:password in the URL, no IP literals (including `2130706433` and `0x7f.1`, which the URL parser turns into `127.0.0.1`).
- Refused names: single-label names, `localhost`, `*.local`, `*.internal`, `*.localdomain`, `*.home.arpa`, `*.lan`, `*.intranet`, `*.corp`.
- Every address the name resolves to is checked (`node:dns`, `all: true`). If any is loopback, private, link-local (169.254.169.254 metadata), CGNAT (100.64/10, which includes Alibaba's 100.100.100.200), documentation, multicast, reserved, ULA (`fd00:ec2::254`), IPv4-mapped private or NAT64, the hop is refused. The ranges live in a `net.BlockList`.
- **The connection is pinned.** The default transport (`nodeFetch`, built on `node:https`) passes `safeLookup` as the socket's `lookup`, so the socket connects only to addresses vetted in that same lookup. A DNS answer cannot change between the check and the connect (DNS rebinding). `agent: false` means no pooled socket to another address is reused. SNI and certificate checks still use the host name. If you inject your own `fetchFn`, pinning becomes that function's job. The pre-check on every hop still runs.
- Headers sent: `User-Agent: LandedLinkCheck/1.0` and `Accept` only. No cookies, no Referer, no API keys. The test suite asserts this against a real local socket.
- Limits: at most `concurrency` checks per comparison, at most 8 checks in flight per server instance (extra ones are skipped, not queued), a time budget per comparison, and a per-link timeout.
- Error text is never echoed into results, since it can carry the URL.

## Robots.txt
Robots.txt is not fetched. A robots file governs crawlers that discover and index pages. This module does not crawl: it makes one HEAD (sometimes one small GET) to a single URL that the search API already handed us and that a user is about to click. That is closer to a browser's link prefetch than to crawling. To stay polite: a clear User-Agent, at most 3 links per search, short timeouts, a 30 minute cache per URL, and a 30 minute back-off for any host that answered 403, 429 or 503. If a seller asks us to stop, block the host in `urlRefusal`.

## Cache
In memory, per server instance, 30 minute TTL, 500 entries per map, oldest evicted first.
- Per URL: any real answer.
- Per host: a 403, 429 or 503 blocks further checks to that host for 30 minutes, and those links show as `unknown`.
- Never cached: "not checked" skips, SSRF refusals, and timeouts caused by the comparison's own budget rather than by the seller.
- On serverless hosts each instance has its own cache. That is a stated shortcut in the code.

## Measured behaviour
Tests: 61 cases in `test/linkcheck.test.js`, no internet (an injected `fetchFn` and `resolve`, plus a plain-http server on 127.0.0.1 for the real transport). The full suite stays green.

A small polite probe, run once from a developer machine on 2026-12-16, with one HEAD (plus a GET where needed) per URL. The search API key was not set, so these are hand-picked URLs, not real search results:
| URL | Result | Truth |
|---|---|---|
| amazon.in/dp/(fake ASIN), amazon.com/dp/(fake ASIN) | dead 404 | correct |
| samsung.com/in/(fake), cashify.in/(fake) | dead 404 | correct |
| croma.com, currys.co.uk, argos.co.uk (fake paths) | unknown 403 | correctly not called dead |
| bestbuy.com, johnlewis.com, noon.com | unknown, timed out (HEAD hangs for non-browsers) | correctly not called dead |
| ebay.com/itm/(fake) | unknown 500 | correctly not called dead |
| walmart.com/ip/(fake) | first run: ok (a 307 to `/blocked` that answers 200). Fixed: now unknown, bot check | correct after the fix |
| flipkart.com/.../p/(fake item) | ok 200 | **wrong**: Flipkart answers 200 for any path, and its `<title>` is beyond the first 64 KB |
| amazon.in, flipkart.com, vijaysales.com home pages | ok | correct |

Real, live product pages (to look for a false "dead"): 3 Flipkart and 3 Vijay Sales product links taken from their home pages. 5 were ok and 1 timed out (unknown). None was called dead. Amazon live product pages are **unmeasured**: Amazon served our server a bot page with no product links, so we could not collect real ones without guessing.

Latency with production defaults (3 links, concurrency 3, 1.5 s per link, 2 s budget): 1.2 s to 1.5 s per comparison, worst case capped by the budget.

## False positives and false negatives
- **False "dead" (the costly error):** needs a 404 or 410 from both HEAD and GET, or a not-found page title. Main residual risk: a shop that answers 404 to unknown user agents. On 6 real product pages (Flipkart, Vijay Sales) none did. Amazon, the chains and small shops are unmeasured on live pages. Run the probe again with real search results once a key is set, and watch the `dead` counter. A soft-404 title match on a real product page is possible but unlikely, since the patterns are specific ("page not found", "error 404").
- **False "wrong-page":** we check from the server's region. A shop that geo-redirects our server to its home page would be flagged. That is limited to same-domain redirects, and wrong-page only adds a note, it never hides the offer.
- **False "ok" (the common error):** HEAD 200 proves the URL answers, not that the product exists. Single-page apps (Flipkart) return 200 for anything. Out-of-stock pages return 200. The check cannot see stock: on big retailers the availability text is far past the first 64 KB, so we do not try.
- **Many "unknown":** among the big retailers we probed, most answered with a bot wall or a timeout. Expect "unknown" to be the most common result for the big chains. This layer mainly catches outright 404s on Amazon, brand stores and smaller shops.

## Response fields added (additive only)
Per row (`winner`, `others[]`, `held[]`, `cheaperButHeld`, `bestWithSavings`), only for offers that were checked:
- `linkStatus`: `'ok' | 'dead' | 'unknown' | 'wrong-page'`
- `linkNote`: for dead, `'The seller page is no longer available'`. For wrong-page, a note saying the link opens the home or search page.
- For dead rows, `eligible` becomes false and `link` is replaced by `{ ok: true, affiliate: false, network: null, url: <fallback>, reason, disclosure: null }`, so no sponsored tag sits on a fallback.

Per offer, from the router patch below: `offer.googleUrl`, the Google Shopping page the listing came from, kept as the fallback.

Top level:
- `linkRerank`: `{ from, to, reason }`, only when the winner's link was dead. `to` is null when no live offer remains.
- `linkCheck`: `{ checked, dead }`.

Ranking effects: a dead row leaves `winner` and `others` and joins `held` (kept in cost order, `heldReason` set). The best live or unknown offer becomes the winner. `saving` is recomputed. A dead `cheaperButHeld` or `bestWithSavings` is dropped, and `bestWithSavings` is cleared if it is now the winner. If every ranked link is dead, `winner` is null, which the page already handles.

## Recommended integration (for the owner to apply)
Where: `lib/router.js compareCore`, after the `resolveDirect` block and before the price-history writes, so a dead winner's price is never recorded in history. Gated on live results, `LINK_CHECK=0` turns it off. The budget is the smaller of `LINK_CHECK_BUDGET_MS` (default 2000) and what is left of the comparison deadline, so the added latency is at most about 2 s (measured 1.2 s to 1.5 s).

```diff
--- a/lib/router.js
+++ b/lib/router.js
@@ imports
 import { finalizeForDest, buildQuery, marketsFor, resolveDirect, extraQueries, callCtx, breakerState, tripBreaker, breakerSeconds } from './live.js';
-import { cleanEvent, record, report, adminOk, linkStats, recordPaidCalls, paidReport } from './analytics.js';
+import { cleanEvent, record, report, adminOk, linkStats, recordPaidCalls, paidReport, recordLinkChecks } from './analytics.js';
+import { checkOffers, applyLinkResults, googleShoppingFallback } from './linkcheck.js';
@@ in the resolveDirect block: keep Google's own page as the fallback before the seller URL replaces it
-      Object.assign(o, { url: d.url, directLink: true, ...
+      Object.assign(o, { googleUrl: o.url, url: d.url, directLink: true, ...
@@ after `if (changed) full = compareOffers(...)` and its closing brace, before `const signedIn = ...`
+  // Is the seller page still there? Only for live results, top 3, inside a small budget. LINK_CHECK=0 turns it off.
+  if (liveKey && env.LINK_CHECK !== '0' && full.winner) {
+    const rows = [full.winner, ...full.others.slice(0, 2)].filter((r) => r.offer.directLink);
+    const budgetMs = Math.min(Number(env.LINK_CHECK_BUDGET_MS) || 2000, ctx.left() - 500);
+    if (rows.length && budgetMs >= 300) {
+      const results = await checkOffers(rows.map((r) => r.offer), { max: 3, concurrency: 3, budgetMs, timeoutMs: 1500 });
+      const fallback = (o) => (/^https:\/\/(www\.)?google\.[a-z.]+\//.test(o.googleUrl || '') ? o.googleUrl : googleShoppingFallback(o));
+      full = applyLinkResults(full, results, fallback);
+      const st = getStore(env);
+      if (st.durable) await recordLinkChecks(st, results).catch(() => {});
+    }
+  }
```

Owner-only counters, in the style of `recordPaidCalls` (fixed key names, numbers only, never in a user response):
```js
// lib/analytics.js
const LINK = ['ok', 'dead', 'unknown', 'wrong-page', 'skipped'];
export async function recordLinkChecks(store, results, now = Date.now()) {
  const dk = day(now);
  for (const r of Object.values(results || {})) {
    const k = /^not checked/.test(r.reason) ? 'skipped' : r.status;
    if (LINK.includes(k)) await store.incrby(`an:${dk}:link:${k}`, 1);
  }
}
export async function linkReport(store, days = 7, now = Date.now()) {
  const out = Object.fromEntries(LINK.map((k) => [k, 0]));
  for (let i = 0; i < days; i++) for (const k of LINK) out[k] += Number(await store.get(`an:${day(now - i * DAY)}:link:${k}`)) || 0;
  return out;
}
```
Dead rows switch to `affiliate: false`, so `linkStats` will count their seller host in the owner's "plain hosts" list. To avoid that, skip rows with `linkStatus === 'dead'` in `linkStats`.

Add `linkReport` next to `paidReport` in the admin handler. A high `unknown` share is expected. Watch the `dead` count: it shows how often the search API returns stale links.

Front end (public/app.js, owner's call): show `row.linkNote` under the shop name, and `linkRerank.reason` as a one-line notice above the winner. Without that change, dead links already open the fallback, because `link.url` is replaced.

Optional, later:
- To save about 1 s, offers that are already `directLink` can be checked in parallel with `resolveDirect` instead of after it.
- Refurbished and used results (`alt`) are not checked. The same three lines apply to `alt[k]` if they matter.
- A second pass that checks the new winner after a rerank. Today the top 3 are checked up front, so a rerank lands on a checked offer unless all 3 links are dead.
