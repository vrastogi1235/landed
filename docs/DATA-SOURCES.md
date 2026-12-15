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

## Condition, specialists and coverage (second round)
- **New, refurbished and used are separate.** The title decides the condition ("renewed", "pre-owned", "open box"); if the title is silent, the platform's usual condition is used (for example Cashify lists refurbished stock). Each condition is ranked on its own, cheapest landed price first, and shown with a badge. A refurbished or used unit is never mixed into the new-unit ranking. The page says when a refurbished unit is cheaper than the cheapest new one, and that it is not the same product.
- **Category detection** (phone, sneakers, laptop, watch, audio, camera, console, TV) is keyword based. `lib/specialists.js` holds a registry of specialist retailers and resale or refurbished platforms per category and country, including Cashify, Culture Circle and VegNonVeg. An entry says only what kind of seller it is. Authenticity and grading claims are shown as the platform's own and as not verified by Landed.
- **Honest limit:** the registry does not search anything. A specialist's listings appear only when the licensed search API returns them, and the page lists which specialists appeared and which did not. Cashify, Culture Circle, VegNonVeg and most resellers have no public price API, and we do not scrape them. To include them properly you need an official partner feed or an affiliate product feed from a network you join, loaded through the feed adapter (OFFERS_FEED_URL). Ask the platform or the network.
- **More results:** set LIVE_MARKETS for more countries, or LIVE_EXTRA_QUERIES=refurbished to add one more paid search per country that surfaces refurbished stock. Each extra query multiplies the cost per comparison. Sneaker sizes, and fashion sizing in general, are not modelled yet.

## Free searches
Each verified account gets 2 product searches for the life of the account (FREE_ACCOUNT_SEARCHES), counted on the account and not on the browser. A search that returns results counts, cached or not. Own-offer comparisons do not count. A pass holder uses the pass quota instead. After the 2 are used the page shows a prompt to buy a pass. A per-network brake (FREE_ACCOUNT_IP_DAILY, default 6) slows mass sign-ups.
**Enforcement needs the shared database.** Without Upstash the counters live in one server's memory, so they reset and differ between servers, and a user can get more than 2. Connect Upstash before you rely on this, or before you open live search to the public.
