# Growth ideas: 12 features ranked, with honest limits

Companion to [STRATEGY.md](STRATEGY.md). Written 2026-12-16.

## The rule every idea must pass

Nothing may fabricate prices, reviews, sellers, savings or scarcity. Every number on a shareable surface comes from a real listing Landed fetched (with its checked-at time) or from a cited source. If we do not know, the surface says "not known". Concretely for the fields that exist today:

- `saving` in `lib/compare.js` is the gap to the **next trusted offer**, not to Amazon, and it is `null` for signed-out visitors. A "saved Rs X vs Amazon" line is allowed only when an Amazon row for the same exact variant is in the same response, in the same currency, with known shipping. Otherwise the card says "Rs X under the next trusted offer".
- Price history (`lib/pricehist.js`) is Landed's own record, never back-filled, and needs the durable store. A "good price" verdict needs 5 days of points (`summarise`).
- Duty and tax lines are estimates with sources (`lib/landed.js`), and every surface that shows them must say "estimate".

## Ranking

Score = word-of-mouth impact (1 to 5) x build ease (1 to 5, 5 = cheapest) x honesty fit (1 to 5). Highest first.

| Rank | Idea | WoM | Ease | Honesty | Score | Needs durable store |
|---|---|---|---|---|---|---|
| 1 | Find card (shareable receipt image) | 5 | 5 | 4 | 100 | No |
| 2 | Free shared snapshots | 4 | 5 | 5 | 100 | Yes |
| 3 | "Real price of X" pages | 4 | 4 | 5 | 80 | Yes |
| 4 | Weekly India vs abroad landed index | 5 | 3 | 5 | 75 | Yes |
| 5 | Price watch with email alert | 4 | 3 | 5 | 60 | Yes |
| 6 | Duty explainer calculator (shareable) | 3 | 5 | 4 | 60 | No |
| 7 | "How much did I overpay?" checker | 4 | 4 | 3 | 48 | No |
| 8 | Buy now or wait signal | 4 | 3 | 4 | 48 | Yes, plus weeks of data |
| 9 | Telegram bot (WhatsApp later) | 4 | 3 | 4 | 48 | Yes |
| 10 | Weekly "biggest price gaps" email | 3 | 4 | 4 | 48 | Yes |
| 11 | Wishlist / gift list share | 3 | 3 | 4 | 36 | Yes |
| 12 | Browser extension with landed cost on Amazon/Flipkart | 5 | 1 | 3 | 15 | Yes |

Creators mode is folded into idea 1 (a creator shares find cards with their referral link, which already exists). A "Customs Roulette" game is rejected below.

## Top 3 to build first, and why

1. **Find card + free shared snapshots (1 and 2).** Today `share()` in `public/app.js` shares a text line and a link that re-runs the search, costing the friend one of their 2 daily searches and the owner a SerpApi call after 15 minutes. A card image is what people actually post on WhatsApp status and X, and a snapshot makes the link free to open. Smallest build, biggest loop, no new dependency.
2. **Real price pages + weekly index (3 and 4).** The cross-border landed cost is the thing nobody else publishes. Press already writes "iPhone is cheapest in X" at every launch using sticker prices (Gulf News, Khaleej Times, Business Today, Rest of World, Deutsche Bank's yearly price report). A dated, sourced, landed-cost version is both SEO and a press hook.
3. **Price watch (5).** Gives a reason to sign in and come back, and builds the history that ideas 8 and 10 need. Every alert is a real recorded price.

## The 12 ideas

### 1. Find card (shareable receipt image)
- **What:** after a result, "Share this find" makes a 1080x1350 image in the existing receipt style: product, landed total, shop, country, "Rs X under the next trusted offer" (or "vs Amazon" only under the rule above), duty line marked estimate, "checked 14:32, 16 Dec", landed URL.
- **Why people share it:** it is a brag ("look what I found") with a number, in a visual people recognise from receipts. WhatsApp and Instagram stories favour images over links.
- **Data:** the compare response already on the page. Signed-out visitors have no `saving`, so their card shows the price and checklist only.
- **Cost:** about a day. Client-side canvas (or SVG to canvas), then `navigator.share({ files })` with a fallback download. The README promises zero runtime dependencies, so no server image library (satori, @vercel/og).
- **Risks:** a screenshot outlives the price. Put the check time in large type. Never show an Amazon price from SerpApi next to an Associates tag (AFFILIATE-SETUP rule).
- **Build:** `public/card.js` (draw), button in `app.js render` next to `#shareBtn`, `track('share', { kind: 'card' })` once the event exists.

### 2. Free shared snapshots
- **What:** sharing stores the rendered result for 24 hours; `/?s=<id>` shows it read-only with "prices as of <time>" and a "Check again" button (that one is a normal, metered search).
- **Why:** the friend sees the same answer instantly and free, so the link converts instead of hitting the paywall.
- **Data:** the compare payload minus anything per-user (`usage`, account info). Signed-out snapshot = the gated payload, so it never reveals what the server withholds.
- **Cost:** half a day. `POST /api/share` (store `snap:<random id>` for 86400 s), `GET /api/share?id=` in `lib/router.js`; loader in `app.js`.
- **Risks:** storage abuse; cap with the existing `throttle(req, env, 'share', 30)`. Never accept a client-supplied payload: the server must store what it computed (keep a short-lived server copy keyed to the response).
- **Build:** add `share` handler in `router.js`; `app.js shareUrl` returns `/?s=id`.

### 3. "Real price of X" pages (programmatic SEO, real data only)
- **What:** `/p/samsung-galaxy-s25-256gb-in` with the latest recorded landed prices by country, the trust checklist of the winner, Landed's own history chart, "last checked" date, and a search box.
- **Why:** people search "S25 price in Dubai vs India" every day; the page answers with landed cost, which no competitor shows.
- **Data:** `ph:` history keys (`pricehist.js`) and a stored copy of the last full result per product key. Only products that were actually searched get a page. A page with no data in 14 days is removed (noindex), not filled with guesses.
- **Cost:** 2 to 3 days. `GET /api/page?key=` plus a static template `public/p.html` rendered client-side, or a nightly static build script (`scripts/build-pages.mjs`) that writes HTML, which is better for SEO.
- **Risks:** thin or stale pages get penalised by search engines; show the date prominently and drop stale pages. Refreshing pages costs SerpApi calls: about 4 searches + up to 3 lookups per product per refresh, so 20 products refreshed weekly is about 560 calls a month against `MAX_FRESH_PER_MONTH` 2000. Budget it.
- **Build:** `scripts/build-pages.mjs`, `public/p.html`, sitemap file, `og:image` per page (a pre-rendered card from idea 1).

### 4. Weekly India vs abroad landed index
- **What:** one page, updated weekly: 10 popular gadgets, landed price in India vs bought in US, UK, UAE and delivered or carried in, duty included, warranty caveat on each row, change since last week.
- **Why:** the iPhone price-gap story is a reliable news item every launch; existing indexes use sticker price (Deutsche Bank, Self.inc's purchasing-power index). "Including duty, here is the real gap" is a new angle journalists and Reddit can cite.
- **Data:** same as idea 3; the "friend carrying it" column uses `importguide.js friendCarry` with the verified Rs 75,000 baggage allowance (IMPORT-GUIDE.md).
- **Cost:** 1 to 2 days on top of idea 3. Paid calls: about 70 a week for 10 items.
- **Risks:** this is a public claim. Every row links to its listing and check time; rows where an exact variant was not found are left blank, not estimated. Must not read as advice to evade duty: IMPORT-GUIDE.md already restricts the page to legal routes.
- **Build:** `public/index-in.html`, weekly `scripts/build-index.mjs` run by a scheduled job.

### 5. Price watch with email alert
- **What:** "Tell me when this lands under Rs X" on a result. Landed re-checks watched products daily (one search serves every watcher of that product) and emails when its own recorded landed price crosses the target.
- **Why:** retention, and the alert email is forwarded ("finally dropped").
- **Data:** durable store for watches (`watch:<productKey>:<dest>` sets), daily job, recorded history. Opt-in email only.
- **Cost:** 2 to 3 days, plus an email sender (Resend, Brevo or similar; the site sends none today, EMAIL-LIST.md). Paid calls scale with distinct watched products, not users; cap at 50 watched products a day at first.
- **Risks:** spam law (DPDP, GDPR, CAN-SPAM per EMAIL-LIST.md): transactional alerts only to the person who set them, with one-click stop. Cron on Vercel Hobby is limited and Hobby is non-commercial (README); budget Pro before charging.
- **Build:** `lib/watch.js`, `POST/DELETE /api/watch`, `scripts/run-watches.mjs` or a Vercel cron route, UI on the result.

### 6. Duty explainer calculator (shareable)
- **What:** the existing `/import.html` calculator, with a share button that encodes the inputs in the URL (no personal data) and a one-line verdict ("Rs 18,400 of duty and IGST on a $999 phone, estimate").
- **Why:** "how much customs will I pay" is asked in every Indian expat and gadget group; a link that answers it is shared as a reply.
- **Data:** `lib/importguide.js importQuote`, sources already listed.
- **Cost:** half a day. Calls cost nothing (no SerpApi).
- **Risks:** courier fees are missing (STRATEGY A2 #2): add the line first.
- **Build:** URL params in `public/import.js`, share button.

### 7. "How much did I overpay?" checker
- **What:** paste what you paid and where; Landed shows today's landed price of the same exact variant and the gap. Playful framing ("you could have bought AirPods with the difference") only when the gap is real.
- **Why:** people share both outcomes: "I got the best price" is a brag, "I overpaid" is a story.
- **Data:** a normal live search plus the user's own number. Honest caveat: today's price is not the price on the day they bought; the result must say "today" and never imply they were cheated.
- **Cost:** 1 day (reuses compare).
- **Risks:** the comparison is across time. Say so in the first line. Never name the seller as having overcharged.
- **Build:** `public/overpay.html`, reuses `/api/compare` and the card from idea 1.

### 8. Buy now or wait signal
- **What:** "Below / about / above its usual landed price, from N days Landed has recorded." The logic exists (`pricehist.js summarise`, 5-day minimum). Add a sample size and a plain caveat. No prediction.
- **Why:** a clear verdict is the most screenshotted line on Keepa-style tools; Google's own price insights explicitly do not predict, which is the honest stance to copy.
- **Data:** weeks of recorded history. Today: none, because the store is memory.
- **Cost:** small once data exists. Mostly a display change in `app.js historyBlock`.
- **Risks:** a verdict on 5 points is weak. Require 14 points for the word "below", show "N days" next to it.
- **Build:** threshold change in `pricehist.js`, label in `app.js`.

### 9. Telegram bot (WhatsApp later)
- **What:** send a product link or name, get the landed winner, the checklist count and a snapshot link (idea 2).
- **Why:** Indian shoppers live in chat apps; a bot reply is forwarded into family groups.
- **Data:** `/api/compare` with the same limits, keyed by a hashed chat id (never the phone number).
- **Cost:** Telegram Bot API is free; 1 to 2 days with a webhook route. WhatsApp Business Platform charges per message in India and changed utility pricing in October 2026; reported rates differ between Meta resellers, so check Meta's own pricing page before building it.
- **Risks:** spam and cost abuse: same free limits, no broadcasts, respond only to messages. Telegram users can be anonymous, so the paid-call budget must apply per chat.
- **Build:** `lib/bot.js`, `POST /api/telegram` webhook with secret token check.

### 10. Weekly "biggest price gaps" email
- **What:** 5 products where Landed's recorded landed price moved most, or where abroad vs India differs most, with links to the real price pages.
- **Why:** forwardable, and it brings people back to search.
- **Data:** recorded history and the index (ideas 3, 4). Opt-in list only.
- **Cost:** 1 day after ideas 3 and 4, plus the email service.
- **Risks:** EMAIL-LIST.md rules: confirmed opt-ins only, unsubscribe link, postal address, low frequency.
- **Build:** `scripts/build-newsletter.mjs` producing HTML for the email service.

### 11. Wishlist / gift list share
- **What:** save several products, share one link; each item shows its current landed price and where to buy.
- **Why:** birthdays, weddings and Diwali lists are shared by nature.
- **Data:** saved product keys; each view uses snapshots or the cache, not fresh searches.
- **Cost:** 2 days. Needs accounts (exists) and the durable store.
- **Risks:** a public list reveals what someone wants: private by default, unguessable link ids.
- **Build:** `lib/lists.js`, `/api/list`, `public/list.html`.

### 12. Browser extension with landed cost on Amazon/Flipkart pages
- **What:** on a product page, a small panel: "Landed elsewhere: Rs X at Y (trusted), checked HH:MM".
- **Why:** highest word of mouth of all, but also the highest cost.
- **Data:** the product name must come from the page the user is on. Reading the page in the user's own browser is different from server scraping, but still check each retailer's terms.
- **Cost:** 1 to 2 weeks plus store review, and every panel view is a potential paid search.
- **Risks:** Chrome Web Store affiliate policy (announced March 2025, enforced from June 2025) requires affiliate disclosure in the listing, the UI and before install, and forbids adding affiliate codes without a related user action that gives the user a direct benefit. Amazon's Associates rules restrict special links in client-side software; read the current Operating Agreement before any tag goes in. Build only after the web product converts.
- **Build:** later. Not in the 30-day plan.

## Growth tricks to avoid, and why

- **Fake urgency ("only 2 left", countdown timers).** We have no stock data; inventing it breaks the core promise and India's Guidelines for Prevention and Regulation of Dark Patterns (2023) list false urgency as a dark pattern.
- **Fake or seeded reviews and ratings.** The rating badge shows only signed-in users' ratings (`feedback.js`); keep it that way. Fake reviews are also covered by consumer protection rules in India, the UK and the US.
- **"You saved Rs X" against an inflated reference.** Only compare against a real listing in the same response. Never against MRP or a "was" price we did not record.
- **Referral spam.** The referral programme already exists (20% credit, paid manually, verified accounts only). Do not add "invite 5 friends to unlock", contact-list uploads or auto-messages. They burn trust and WhatsApp numbers get banned for bulk messaging.
- **Pre-ticked email boxes or emailing non-opt-ins.** EMAIL-LIST.md forbids it for good reason.
- **"Unlimited" plans while paying per search.** PRICING-AND-COSTS.md shows heavy users lose money.
- **Customs Roulette.** Fun, but a game that guesses what customs "might" charge invites the impression that duty is a gamble you can win, and it would show numbers we cannot source. The overpay checker (idea 7) is the honest playful option.

## Sources

- PriceRunner sorts by price excluding shipping by default: https://pricerunner.com/info/faq-prices
- Google Shopping price insights (US, based on total price including shipping, no prediction): https://support.google.com/faqs/answer/10675605 and https://blog.google/products-and-platforms/products/shopping/save-money-price-insights-price-alerts/
- PriceHistory app (Amazon, Flipkart, Myntra and others, price-drop alerts): https://apps.apple.com/in/app/id1492451131
- camelcamelcamel and Keepa overview (third-party reviews, paid tiers disputed): https://revenuegeeks.com/software/camelcamelcamel and https://nubiapage.com/keepa-review-2026-extension-price-free-plan-app/
- Smartprix (aggregated Indian prices, price-drop tracking): https://www.smartprix.com/mobiles ; 91mobiles (spec comparison): https://91Mobiles.com/compare-mobile-phones.html
- iPhone price-gap coverage on sticker prices: https://gulfnews.com/business/retail/us-uae-saudi-uk-or-india-where-iphone-duo-and-iphone-18-pro-are-cheapest-to-buy-1.500669754 , https://www.businesstoday.in/amp/technology/news/story/iphone-price-shock-these-countries-pay-far-more-than-other-regions-india-ranks-24th-globally-546855-2026-08-03 , https://restofworld.org/2026/iphone-18-pro-global-prices/ , https://www.self.inc/iphone-price-index
- Chrome Web Store affiliate policy: https://developer.chrome.com/blog/cws-policy-update-affiliate-ads-2025 and https://developer.chrome.com/docs/webstore/program-policies/affiliate-ads-faq
- WhatsApp Business Platform pricing (check current India rates here): https://developers.facebook.com/docs/whatsapp/pricing ; October 2026 change reported by https://www.business-standard.com/world-news/whatsapp-business-pricing-changes-from-today-what-indian-firms-should-know-126100100165_1.html
- Duty and baggage sources: docs/DUTY-SOURCES.md and docs/IMPORT-GUIDE.md in this repo.
- Not re-read for this document (verify before relying): Amazon Associates Operating Agreement rules on client-side software, and India's 2023 dark-patterns guidelines.
