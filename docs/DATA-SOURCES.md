# Live price discovery: what is built, what is not, and how to turn it on

## The honest summary
The engine is built. It has no data until you connect a **licensed** price source, because Landed does not scrape Amazon, Flipkart or any retailer. The first source built in is **SerpApi's Google Shopping API**, which returns shopping results for each country. It has been tested only against made-up fixtures shaped like its responses. It has **not** been run against the real API, so expect to tune it on the first run.

"Thousands of listings" is not a promise this build makes. One live search asks one Google Shopping page per country (about 40 results each), then keeps only exact matches.

## Turn it on (about 10 minutes, free to start)
1. Create an account at serpapi.com. The free plan includes a small number of searches a month, and a paid plan costs money, so check their pricing page and approve any upgrade yourself.
2. Copy your API key and add it to Vercel as `SERPAPI_KEY`. Also set `SOURCE_MODE=live`.
3. Set `LIVE_ALLOW_MEMORY=1` **only** if you accept that search limits are not reliable until the Upstash database is connected. With a plan that stops at its cap, the worst case is that the service stops, not a surprise bill. Check that in their terms.
4. Run `node scripts/source-check.mjs "Samsung Galaxy S25 256GB"` locally (with `SERPAPI_KEY` in a `.env`) and read the output. It prints what came back and how it was grouped.

## What one comparison costs
One search to each country in `LIVE_MARKETS` (default `IN,US,GB,AE`), so about **4 paid searches per comparison**. Results are cached for `LIVE_CACHE_SECONDS` (default 900, 15 minutes). The storage size is left out of the query on purpose, so choosing a size afterwards uses the cache and costs nothing. `node scripts/cost-model.mjs` shows what that does to the passes.

## How the engine decides (all in code, all tested)
- **Exact product first.** `lib/product.js` reads brand, model, variant (Ultra, Plus, FE...), network, storage, RAM and colour from the text. Only an exact model, variant and storage size is ranked.
- **Other versions are kept apart.** Other storage sizes, other models in the family, other colours and used or refurbished units are listed in their own block with their own prices. Accessories and implausibly cheap listings are dropped.
- **No storage given:** for phones the page asks "which version?" and never mixes sizes.
- **Landed cost** adds shipping, duty, tax and conversion (see `lib/landed.js`). Search results rarely state shipping, so it is shown as "not stated, not included", never as free.
- **Cross-border honesty.** A foreign listing can only win if the seller is confirmed to ship to you. Otherwise it appears under "held back" with the reason. An import whose warranty we cannot confirm is never marked trusted.
- **Seller facts are inferred from the shop name** and labelled as inferred. Return days are left unknown on purpose: `lib/retailers.js` has no return policies until you read each retailer's own page and record the date.
- **Amazon:** prices that come from a search API are shown without an Amazon Associates tag, to stay clear of Associates rules, until the Product Advertising API is connected.
- **Price history** is Landed's own record: the lowest landed price it saw per day for that product and destination. It needs the shared database (Upstash). It draws a line from 2 days, and says whether a price is good only after 5 days. It never back-fills. A third-party history source (Keepa covers Amazon, check which marketplaces and the price) would be needed for past data.

## Still not built
- Amazon Product Advertising API / Creators API and the Flipkart affiliate API (each needs an approved account).
- eBay Browse API (official, needs an eBay developer account).
- Verified return policies and warranty rules per retailer, and phone-specific duty rates. `lib/landed.js` still uses rough general rates and says so.
- Product identification from a link beyond its text: we do not open the page, so colour and storage are often missing and the site asks.
