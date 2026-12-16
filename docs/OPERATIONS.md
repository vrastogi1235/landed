# Operations: cost guards, failure behaviour and settings

A live comparison costs money: one paid search per market (default 4), plus up to 3 follow-up lookups for direct seller pages.
These guards keep that bill bounded and make failures visible. Tests: `test/ops.test.js`.

## Settings

| Env | Default | What it does |
|---|---|---|
| `LIVE_MAX_CALLS` | 12 (1 to 100) | Hard cap on paid calls in ONE comparison: searches, extra queries, lookups and retries all count. |
| `LIVE_DEADLINE_MS` | 20000 (200 to 60000) | Overall deadline for the paid calls of one comparison. Each call also has its own limit (12 s search, 10 s lookup). |
| `LIVE_BREAKER_SECONDS` | 300 (30 to 3600) | How long live search stays paused after the API reports a plan limit or rejects the key. |
| `LIVE_MARKETS` | IN,US,GB,AE | Markets searched. Part of the cache key. |
| `LIVE_EXTRA_QUERIES` | none | Up to 2 extra queries per market. Part of the cache key. Dropped first when the budget is tight. |
| `LIVE_CACHE_SECONDS` | 900 | Cache for live listings and lookups. A total outage is never cached. |
| `UPSTASH_REDIS_REST_URL` / `_TOKEN` | none | Shared store. Without it every guard below is per server instance. |

## What happens when things fail

- **One market slow or failing:** the others are ranked; `coverage` names the failed market and why ("did not answer in time", "the source returned 500", "not searched: the call budget for one comparison was used up").
- **Retries:** one retry, after 100 to 300 ms of jitter, for 5xx answers and network errors only. Never for 4xx, plan limits, key rejections, timeouts or unreadable answers. A retry is a paid call and needs budget.
- **Budget reached:** remaining calls are skipped, base queries for every market go before extra queries, and lookups that cannot be afforded are not attempted (and not cached as "no page").
- **Deadline:** every call is raced against the deadline, so a hung API cannot hold the function open. Lookups start only with 1.5 s or more left.
- **Plan limit or key rejected (401, 403, 429, or a "run out of searches" message):** if no market succeeded, the breaker opens. The user gets HTTP 503 `{ error, paused: true, retryAfter }`. While it is open no paid call is made, cached results are still served, and the user's quota is not charged. A 429 next to successful markets is treated as a burst, not a trip. The breaker key is a hash of the API key, so a new key starts closed.
- **Total outage (every market failed, not a plan error):** an honest "no exact match" with the failures in `coverage`; it is not cached, so the next search tries again.
- **Unexpected errors:** logged through `safeLog` (keys, tokens and long hex scrubbed) and answered with a generic 500. Known errors return `{ error }` with a 4xx or 5xx status; the message is scrubbed too.

## Owner-only numbers

`GET /api/stats?days=7` with `Authorization: Bearer $ADMIN_TOKEN` now includes `paidCalls`: total calls, comparisons, average per comparison, a per-comparison histogram, retries, how often the budget cut calls, and breaker trips. Never in user responses.

## Exchange rates

Cached in memory per instance: a good ECB answer for 1 hour, a failure (labelled sample rates) for 1 minute, one shared request when several arrive at once. `fx.date` is the ECB publication date from the answer; `fx.fetchedAt` is when we asked. An answer without valid INR, EUR and GBP rates is never treated as live.

## Free-account quota and races

The lifetime check runs before the cache, so a cache hit never skips it. The search is reserved with one atomic INCR before any paid call; if that goes over the limit, or the search ends without results (a "which version?" question, no match, paused, an error), the reservation is given back. With Upstash this cannot be exceeded by parallel requests.

## Known risks (read before opening live search to the public)

- **Without Upstash** the quota, daily meters, breaker and cache live in one instance's memory. Each new instance starts fresh, so a user can get more free searches and a tripped breaker only protects that instance. `LIVE_ALLOW_MEMORY=1` accepts this.
- **The monthly ceiling is not global.** `MAX_FRESH_PER_MONTH` counts per meter kind; pass holders never touch it. A global monthly cap on paid calls is the next guard to add.
- **Identical concurrent cache misses each pay** for their own search. There is no in-flight sharing between requests.
- **A failed or paused-after-search attempt still uses a daily or pass search** (charged before the call, never refunded), which errs toward a smaller bill.
- **"Which version?" answers cost ~4 calls** and do not use a free-account search, by the rule that only results count.
- Store reads and writes (Upstash, 3 s each) and the FX call sit outside the paid-call deadline.
- **Platform time limit:** neither `vercel.json` nor `netlify.toml` sets a function duration, and a host's default can be as low as 10 s. Set `LIVE_DEADLINE_MS` a few seconds under your host's limit (for example 7000 for a 10 s limit), or raise the limit, so the deadline fires before the platform kills the function. The page itself gives up after 30 s.
- `MAX_FRESH_PER_MONTH` counts comparisons, not calls: 2000 comparisons can mean up to 24,000 paid calls at the default cap.
- Partial results (a market timed out or was skipped) are cached for the normal `LIVE_CACHE_SECONDS`.
