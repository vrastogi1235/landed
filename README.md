# Landed

A shopping assistant that finds the cheapest trustworthy offer for a product across countries, priced as it lands at your door. You give it a name, a link or a photo. It lines up offers, adds shipping, import duty, tax and currency conversion, scores each seller on a visible checklist, and shows the reasons.

It earns two ways: paid plans (Stripe, test mode) and affiliate links built from your own IDs.

**Zero runtime dependencies.** Node 20+, static front end, one serverless function. The page loads Fraunces, Instrument Sans and JetBrains Mono from Google Fonts, with system fallbacks.

## Run it

```
npm test        # 16 tests: landed cost, trust, affiliate links, ranking, plans, tokens
npm start       # http://localhost:3000, demo mode, no keys needed
```

## What is real and what is demo

| Part | Status |
|---|---|
| Landed-cost math, trust checklist, ranking, affiliate builder, link parsing | Real logic, tested |
| FX rates | Real: ECB reference rates via frankfurter.dev, dated on every result. Falls back to labelled sample rates if the call fails |
| Duty and tax rates | **Rough defaults**, shown as estimates. Per-country, per-category rates live in `DUTY_TABLE` in `lib/landed.js`; sources and which are unverified are in `docs/DUTY-SOURCES.md` |
| Offer data, default (`SOURCE_MODE=demo`) | **Fictional.** Made-up products and sellers, labelled DEMO everywhere. Never real prices |
| Offer data, `SOURCE_MODE=feed` | Real if your feed is real. Point `OFFERS_FEED_URL` at a JSON array of offers (shape in `lib/sources.js`) |
| "Enter your own offers" form | Real: you type real prices, it does the rest |
| Amazon PA-API, Flipkart affiliate API, Google Shopping adapters | **Not built.** They sit behind the same interface and report "not implemented" |
| Product link input | Reads the name from the URL text only. Never fetches the retailer page |
| Photo input | Needs `ANTHROPIC_API_KEY` and a paid plan. Without a key it asks for a name or link. The guess is shown for you to confirm |
| Payments | Stripe Checkout in **test mode only**. A key that does not start with `sk_test_` is refused |

Nothing here scrapes retailers. Live prices have to come from an official API, a licensed feed, or you.

## Accounts and the free preview

Anyone can check a link or name with no account and sees the single cheapest trusted offer. A free account unlocks every ranked offer, the savings figure, and the offers we held back with reasons. The server withholds that data for signed-out visitors, so it is not just blurred in the browser (a test checks it).

- **Real accounts:** set `GOOGLE_CLIENT_ID` (Google Cloud console, OAuth web client, add your site as an authorised origin). The server verifies the Google ID token and the verified email, then issues a 30-day signed session. Also set `APP_SECRET`.
- **Demo sign-in:** with no Google ID, the dialog takes any email and does **not** verify it. It is labelled as such and exists so you can try the flow. Set `ALLOW_DEMO_SIGNIN=0` in production.
- There is no user database, so no password login, no saved history and no free-tier quotas. Add a database before you build those.

## Sharing

"Share this find" uses the phone share sheet or copies a link that reopens the same search (`/?q=...&to=IN`). The invite box copies the site link. The `ref` parameter is not tracked: there is no referral reward system yet, and the site does not claim one.

## How "legit" is defined

Six checks, each shown per offer with its reason: seller type (30), return policy (20), warranty valid in your country (20), marketplace buyer protection (15), seller rating as supplied by the source (10), https (5). Unknown stays unknown and is not scored as good. Under half the checklist known gives "unverified". Gray-market sellers and non-https pages are held at any price. Only "trusted" offers can win. If none pass, nothing is recommended.

It cannot verify that a seller is honest, an item is genuine, a warranty will be honoured, or what customs will charge. The site says so.

## Affiliate links

`lib/affiliate.js` builds the link from your env vars and returns the disclosure text to show next to it.

1. Join and get approved for each programme yourself: Amazon Associates (a separate tag per marketplace), Flipkart Affiliate, any network you add.
2. Put your IDs in env: `AMAZON_TAG_IN`, `AMAZON_TAG_US`, `AMAZON_TAG_GB`, `AMAZON_TAG_DE`, `AMAZON_TAG_AE`, `FLIPKART_AFFID`, or `AFFILIATE_TEMPLATES` for other shops. No IDs live in the repo.
3. Read each programme's rules. Examples that matter: Amazon wants its disclosure sentence near links and has its own rules on showing prices, so prices not from its API can breach them. Confirm the Flipkart `affid` parameter against your dashboard.

Ranking never reads affiliate status. A test enforces that.

## Payments (Stripe test mode)

Plans are placeholders in `lib/plans.js` (Day pass $1.99, Pro $5.99/month). Edit them.

1. Create a Stripe account, stay in test mode, copy the `sk_test_` secret key.
2. Set `STRIPE_SECRET_KEY` and `APP_SECRET` (any long random string).
3. Use Stripe's test card 4242 4242 4242 4242.

After checkout the server confirms the session is paid and issues a signed token that expires from the session's creation time. Known limits: no webhook, so a cancelled subscription is not noticed until the token expires. The free tier has no quota enforced, because that needs a store.

**To go live yourself:** complete Stripe account activation, swap in a live key (and remove the `sk_test_` guard in `assertTestKey`), add webhooks plus a database (Vercel KV, Upstash or Supabase) for subscription status and free-tier quotas, and add your refund, tax and terms pages. Razorpay would be the natural second provider for India. I did not build it.

## Deploy

Both targets serve `public/` and one function for `/api/*`. Set the env vars from `.env.example` in the dashboard.

**Vercel:** import the repo. No framework, no build. `api/[name].js` becomes the function.
**Netlify:** import the repo. `netlify.toml` sets the publish folder and function path (`netlify/functions/api.mjs`).

## Layout

```
lib/        fx, landed, trust, affiliate, compare, linkparse, plans, sources, vision, router
api/        Vercel entry          netlify/functions/   Netlify entry
public/     index.html, styles.css, app.js
server.js   local dev server      test/                node:test suite
```

## Coupons and gift cards

Landed shows coupons and discounted gift cards as a **separate "possible savings" line**, never inside the ranking, because codes expire and fail. Duty and tax are recomputed on the lower price. If a coupon would change which offer is cheapest, the page says so.

Nothing is invented or scraped. Entries come from three places: demo fixtures (fictional, labelled), the "coupon" fields on offers you enter yourself, and your own JSON export via `COUPONS_FEED_URL` (for example from an affiliate network you have joined). Each entry carries its source and last-checked date, stale entries (over 14 days) are flagged, expired ones are dropped, gift cards only apply in the country they are sold for, and every result says "not verified, try at checkout".

## Cost of running it

See [docs/PRICING-AND-COSTS.md](docs/PRICING-AND-COSTS.md) and run `node scripts/cost-model.mjs`. Short version: AI photo search is cheap, a per-search price API is what makes "unlimited" lose money, so use a fair-use cap and do not connect a paid source until free searches are metered.

## Limits and cache

Fresh searches (not cache hits) are metered: 5 a day signed out, 100 a day with an account, 30 photos a day, and a monthly ceiling (`MAX_FRESH_PER_MONTH`, default 2000) that pauses search before a data source can overbill you. Results are cached for 3 hours by product name, and cache hits cost nothing and do not count. Signed-out visitors are counted by a salted hash of their IP, never the raw address. Demo data is not metered.

The default store is in memory, which is fine on your laptop but **not a real limit on Vercel or Netlify**, because every function instance has its own copy. For production create a free Upstash Redis database and set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. A paid data source refuses to run without it. The limits are "fair use" numbers I picked, so tune them with [docs/PRICING-AND-COSTS.md](docs/PRICING-AND-COSTS.md). Tell people "up to 100 searches a day", not "unlimited".

## Security

What is in place: a strict Content-Security-Policy (no inline or eval scripts), HSTS, nosniff, frame-ancestors none, and the same headers on API responses; a 5 MB body cap; generic 500 errors that never echo internals; signed, expiring tokens compared in constant time; auth and plan tokens that cannot stand in for each other; http/https-only URLs; every server string HTML-escaped in the page; throttles on sign-in and checkout; Stripe test keys only (live keys are refused); an optional `SITE_URL` so a spoofed Host header cannot steer the Stripe return link; and zero runtime dependencies, so there is no package supply chain to audit. 37 tests cover these, including forged tokens, path traversal and a secrets scan.

What I did **not** do: a third-party penetration test, a dependency scan (nothing to scan), or load testing. This is my own review, so treat it as a solid baseline, not a certificate. Known limits: without Upstash the rate limits are per instance; demo sign-in does not verify email; a shared Stripe session id can mint a plan token until it expires; there is no webhook, so cancellations are not noticed until the token expires.

## Deploy in one click

After you push this repo: **Vercel** `https://vercel.com/new/clone?repository-url=https://github.com/vrastogi1235/landed` or **Netlify** `https://app.netlify.com/start/deploy?repository=https://github.com/vrastogi1235/landed`. Then set the env vars from `.env.example` in the host dashboard. Set `SITE_URL` to your live address.

## Live

Deployed on Vercel (Hobby plan, which is non-commercial only: upgrade before charging real customers): https://landed-wheat.vercel.app . It runs in demo-data mode with test-mode payments until you add keys. `.vercelignore` and `"framework": null` in `vercel.json` stop Vercel treating `server.js` as the app.

## Global price engine (live mode)
Paste a product link or name and Landed identifies the exact model, searches licensed price sources in several countries, ranks only the exact variant by landed cost, keeps other versions in their own block, and records its own price history. It has no data until you connect a source. Read docs/DATA-SOURCES.md: what is built, what is only tested on fixtures, the cost per comparison, and the steps to turn it on.
