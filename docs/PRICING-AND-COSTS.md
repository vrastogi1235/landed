# Will the pricing work, and what does "unlimited" cost?

Short answer: the AI part is almost free. The price-data API is the part that can sink you. Do not sell "unlimited" while you pay per search. Sell a fair-use cap.

Run the numbers yourself: `node scripts/cost-model.mjs`. All traffic and conversion figures in it are **illustrative assumptions, not measurements**. Replace them with your quotes.

## What each search actually costs

| Step | Cost | Basis |
|---|---|---|
| Landed-cost math, trust score, ranking, coupons | about $0 | Runs in your function, milliseconds |
| FX rates | $0 | Free ECB rates via frankfurter.dev |
| Photo to product name, Claude Haiku 5.5 | up to about $0.0006 a photo ($0.62 per 1,000) | $0.10 in / $0.50 out per 1M tokens, a 1024x768 image is about 1,049 tokens, output capped at 1,024 tokens as a worst case |
| Same, Claude Sonnet 5.5 | up to about $0.0125 a photo | $2 in / $10 out per 1M. That is 20 times Haiku. The default is now Haiku. Switch with `VISION_MODEL` if names come out wrong |
| **Live price data per fresh search** | **$0 to about $0.025** | Depends entirely on the source, below |

Anthropic prices come from the model price table available on 2026-12-14. The photo figure is a worst case because thinking tokens bill as output. The vision call has not been run against the real API yet, so measure real token use on your first 20 photos.

## Where the price data comes from (the real bill)

- **Your own feed, or the "enter offers yourself" form:** $0. You maintain the data.
- **Amazon Product Advertising API:** free to call, but access depends on your Associates account making qualifying sales, and the request limit grows with the revenue your links earn. Sources disagree on the exact rule (3 sales vs 10), so read Amazon's current registration page. A new site with no sales cannot count on it, and access is lost after 30 days without referring sales. [Amazon rates page](https://webservices.amazon.com/paapi5/documentation/troubleshooting/api-rates.html)
- **Flipkart affiliate API:** not researched. Check limits after you are approved.
- **A Google Shopping style search API (SerpApi and similar):** metered by plan. Third-party pages list plans such as $25 a month for 1,000 searches and $75 for 5,000, so roughly $0.015 to $0.025 a search, with a free 250 a month. These are blog figures that disagree, so check [serpapi.com/pricing](https://serpapi.com/pricing). Standard plans reportedly have no per-search overage, so your bill would be capped at the plan price and the service would stop instead of overcharging. Confirm that in the terms before relying on it. No such adapter is built in this repo yet.

## The unlimited question

Take a paid per-search source at $0.015 a fresh search, with half of searches served from cache:

- A paying user at $5.99 who runs 120 searches a month leaves you about $5 of margin. Fine.
- A paying user who runs 600 a month with 25% cache hits costs about $7.09 against $5.99. **You lose about $1.10 on every heavy user.** Unlimited invites exactly those users, and a script can run thousands.
- Free searches are the bigger risk. They earn nothing directly, so every free fresh search is a cost you carry.

With a flat-cost source (your own feed, or Amazon's free API once eligible), unlimited is cheap and the limit becomes the vendor's rate cap, not money.

## Can you pay the bill?

From the illustrative model (fixed costs $45 a month, 4 free searches and 120 paid searches per user per month, 50% cache hits, 5% payment fees, $0 affiliate income):

| Free users | Paying users | Monthly cost | Revenue | Net |
|---|---|---|---|---|
| 200 | 5 | about $57 | about $30 | about -$27 |
| 1,000 | 20 | about $99 | about $120 | about +$21 |
| 5,000 | 100 | about $316 | about $599 | about +$283 |

Rule of thumb from the model: you need about 1 paying user for every 60 to 120 free users to cover a per-search data bill. That is before affiliate income, which I cannot estimate honestly: it depends on click-through, conversion and each programme's commission rates. Treat it as upside, not the plan.

**Payment fees.** Stripe India's page lists about 2% for Indian cards and 3% (plus 2% if currency conversion is needed) for international cards, with 0.7% extra for Billing subscriptions. Other pages list 4.3% for international cards. I used 5% all in. Confirm for your account. A $5.99 plan nets about $5.70. [Stripe India pricing](https://stripe.com/in/pricing)

**Hosting.** Vercel's Hobby plan is for personal, non-commercial use only. A site that charges people needs the Pro plan, so budget a paid plan and check its price on their page. Pro overage was listed at $0.60 per million function invocations, and Vercel's own pages disagree on included allowances, so check your dashboard. [Vercel Hobby limits](https://vercel.com/docs/plans/hobby). Check Netlify's commercial-use terms before choosing it.

## What I would do

1. **Replace "unlimited" with a fair-use cap**, for example "up to 100 searches a day". It reads like unlimited to normal people and limits heavy users and scripts.
2. **Cache by product and country** for a few hours. The model assumes 50% hits, and caching is the biggest lever. Built: 3-hour cache keyed by product name. It needs a shared store (Upstash Redis) to work across serverless instances.
3. **Rate-limit and meter free searches** by account and IP. Built: 5 a day signed out, 100 a day with an account, 30 photos a day, and a monthly ceiling. Without Upstash the counters are per instance and unreliable, so a paid source refuses to run until Upstash is set. Not yet built: per-IP limits are easy to dodge with many IPs, so keep the monthly ceiling as the real backstop.
4. **Pick a source with a hard cost ceiling**: a fixed monthly plan, plus a cap in your own code. Start in feed mode at $0.
5. **Set a spend limit at Anthropic** if your organization offers one, or keep a small prepaid balance, so a bug or an attack cannot run up a bill.
6. **Price the plan to the cap**, not the other way round. At $0.015 a fresh search and 50% cache hits, 100 searches a day (3,000 a month) is about $22 of data at the cap. A $5.99 price cannot carry that. Price higher, lower the cap to about 150 a month, or use a flat-cost source.

## What I have not verified

Real conversion rates, affiliate commission rates, your actual vendor quotes, Vercel's current Pro price, and the photo call's real token use. The model is arithmetic over assumptions. The tests check the arithmetic, not the assumptions.
