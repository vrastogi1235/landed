# Partner program: how brands can work with Landed without buying rank

Landed's promise is that results are ordered by final landed price and a visible trust checklist, and nothing else. The partner program earns money from brands without breaking that promise. This file explains the model, the tools, the legal checklist, and what you must never send.

## What was asked, and what was built instead

You asked for a bot that emails brands from your mailbox, reads their replies, asks them to pay to be listed, and markets their ranking on the site. Three parts of that were changed:

| Asked | Built | Why |
|---|---|---|
| A bot that sends email by itself | A drafting workspace. You read, edit and send each email yourself. | Mail sent automatically in your name is your legal responsibility, one bad batch can get your domain blocked as spam, and an AI should not send messages for you without you seeing each one. No SMTP password or inbox access is stored anywhere. |
| Reading your inbox | A box where you paste a reply. Simple rules sort it and suggest the next draft. | No inbox access means no mail credentials on a server and no private mail leaving your computer. |
| Brands pay for ranking | Brands pay for a labelled Sponsored slot and for feed hosting. Ranking cannot be bought. | Selling rank without a label is deceptive advertising in India (ASCI, Consumer Protection Act 2019), the US (FTC Act section 5) and the UK (CAP Code, CPRs). It would also break the promise on every page of the site. |
| "Make it better using Opus" | Templates and keyword rules, no AI calls from the site. | No API key, no cost, no customer data sent to a model. You can paste any draft into Claude yourself to polish it. |

## The three tiers

1. **Verified partner badge (free, earned).** The brand sends proof that it is the brand or an authorised retailer, its written return policy, and its warranty terms by country. If the documents check out, its offers show the badge. It is a trust fact, so it is never sold, and it is removed when the facts change. It never moves an offer up the ranking: the existing checklist in `lib/trust.js` does the ranking work, and the badge only shows that the inputs to that checklist were confirmed from documents.
2. **Sponsored slot (paid).** A card in a separate box with the word Sponsored, a `rel="sponsored nofollow noopener"` link and the line "Paid placement, shown apart from our ranking". It is never inside the ranked list, never the winner, and its copy may not say cheapest, lowest, best, top rated, number one, winner or guaranteed (the validator in `lib/partners.js` rejects that copy).
3. **Official price feed (paid hosting).** The brand sends real prices and stock. Each row becomes an offer with `source: "feed"` and goes through `compareOffers` like every other offer. Fields such as `rank`, `boost`, `priority` or `sponsored` are dropped. The fee pays for checking and hosting the feed, not for position.

Payment buys exposure and feed hosting, never rank. Tests in `test/partners.test.js` check that a paid feed offer with a boost field still loses to a cheaper offer, that sponsored items never reach ranked output, and that the ranking code never imports the partner module.

### Why this protects you
- **Law.** ASCI's guidelines for influencer and online advertising, the FTC's Endorsement Guides and its search-advertising guidance, and the UK CAP Code all require paid placement to be clearly and prominently labelled as an advertisement. Hidden paid ranking on a comparison site is the textbook example of a misleading practice. The Consumer Protection (E-Commerce) Rules 2020 in India also expect platforms to disclose the parameters for ranking.
- **Brand.** Landed's value is that the shopper can trust the order. Once rank is for sale, the cheapest-first claim is false and the site is worth nothing to a shopper.
- **Affiliate programmes.** Amazon Associates and most networks terminate accounts that mislead shoppers.

## Files

| File | What it does |
|---|---|
| `public/partners.html`, `public/partners.js` | Public "Advertise and partner with Landed" page: rules, the three tiers with prices from the rate card, a Sponsored example, and the application form. |
| `lib/partners.js` | Form validation, storage, Sponsored validator, rate card, feed row check, and the route handlers. |
| `data/sponsored.json` | Paid Sponsored items, with the schema at the top. Empty by default. |
| `data/rate-card.json` | The three tiers. Prices are null on purpose. |
| `data/outreach-templates.json` | Six email templates and the compliance footer. |
| `public/sponsored.js` | The only Sponsored render helper. Use it outside the results list only. |
| `public/outreach.html`, `public/outreach.js`, `public/outreach-model.js` | Owner-only drafting workspace. |
| `test/partners.test.js` | 70+ tests. |

## Router patch (apply by hand)

`lib/router.js` already imports `adminOk` and `getStore`. Add the import at the top and the `Object.assign` line directly after the existing `Object.assign(handlers, orderHandlers(...))` block:

```js
import { partnerHandlers } from './partners.js';

// Partner program: public rate card and applications, public Sponsored slots, owner-only queue and outreach templates.
Object.assign(handlers, partnerHandlers({ json, bad, body, throttle, adminOk, getStore }));
```

That adds:
- `GET /api/partners`: public rate card, categories and the Sponsored label.
- `POST /api/partners`: an application. Limited to 5 per client per day (`PARTNER_DAILY_MAX`), with a honeypot field.
- `GET /api/sponsored?category=phone`: live Sponsored items, two at most, each carrying the label.
- `GET /api/partnerqueue`: owner only (`Authorization: Bearer <ADMIN_TOKEN>`), 404 for anyone else, like `/api/stats`.
- `DELETE /api/partnerqueue?id=<16-character id>`: owner only, erases one application when a brand asks.
- `GET /api/outreachtemplates`: owner only, the templates plus your rates.

After deploying, open `/api/partners` and `/api/sponsored` once to confirm the `data/*.json` files were bundled (they are loaded with static JSON imports, which Vercel's bundler traces).

## Settings

| Setting | What it does |
|---|---|
| `PARTNER_RATES` | JSON of tier id to text, for example `{"sponsored":"INR 4,000 a month","feed":"INR 1,500 a month"}`. Unset means "Rates on request". The Verified badge can never be priced. |
| `PARTNER_DAILY_MAX` | Applications per client per day. Default 5. |
| `PARTNER_ALLOW_MEMORY=1` | Local development only. Without Upstash or Supabase the form refuses applications (503) rather than losing them. |
| `CONTACT_EMAIL` | Shown when the form cannot take an application. |
| `ADMIN_TOKEN` | At least 16 characters. Opens the queue and the outreach workspace. |

Applications are stored in the existing store under a salted hash of company and email. A resubmission replaces the earlier one, entries expire after 365 days, and the queue holds 500 at most. Read it with `curl -H "Authorization: Bearer $ADMIN_TOKEN" https://landed-wheat.vercel.app/api/partnerqueue`.

## Sponsored slots: how to run one
1. A brand applies and asks for a Sponsored slot. You agree a price and dates by email.
2. You invoice them outside the site (your accounting tool, bank transfer, or a payment link you create yourself). The site takes no payment, and Stripe stays in test mode.
3. Once paid, add an item to `data/sponsored.json` (id, advertiser, title, blurb, https url, category, start, end, invoiceRef) and deploy. The test suite checks the file.
4. Today the slot shows on `/partners.html`. To show it on category pages or beside results, render `renderSponsored(document, items)` from `public/sponsored.js` into its own container **outside** `#results`, fed by `/api/sponsored?category=...`. Never pass sponsored items into `compareOffers` or the results model.

## Official price feed spec

JSON array, or CSV with these column names. One row per product and variant.

| Field | Rule |
|---|---|
| `title` | 2 to 140 characters, the product name with model and variant |
| `url` | https product page on the brand's or retailer's own site |
| `price` | number above 0, the price a shopper pays before shipping |
| `currency` | USD, INR, EUR, GBP or AED |
| `country` | country the price is for (IN, US, GB and the others Landed supports) |
| `shipping` | number, 0 if free |
| `stock` | `in_stock` or `out_of_stock` |
| `sellerType` | `brand_official`, `authorised_retailer` or `factory_outlet` (confirmed by the Verified review) |
| `returnDays` | whole number of days, optional |
| `warrantyValidInDest` | true or false, optional |
| `shipsToDest` | true if it ships to that country |
| `updatedAt` | ISO date and time of the price |
| `seller` | display name, optional |

Any other field is ignored. `validateFeedRow` in `lib/partners.js` checks each row. **Fetching feeds is not built yet**: the submitted feed link is stored and never fetched by the server. When you build ingestion, fetch on a schedule from an allow-list of approved partner hosts only, cap the size, and pass the rows through `validateFeedRow` and then `compareOffers` unchanged.

## Outreach workspace (`/outreach.html`)

1. Open it, enter your ADMIN_TOKEN, and fill in your name, reply email, site address and **postal business address** (CAN-SPAM requires one).
2. Paste a brand, its **published** business email, and the https page where you found it. Pick a template and make a draft.
3. Read and edit the draft. Then Copy, Open in my mail app (mailto), or Download .eml (opens as an unsent draft). Send it yourself.
4. Add it to the pipeline. Stages: drafted, sent, replied, negotiating, won, lost, do-not-contact.
5. When they reply, paste it in. The rules sort it as unsubscribe, not interested, wants paid ranking, wants price, interested or unclear, then suggest the next draft. An unsubscribe goes onto your do-not-contact list automatically.

The pipeline and the do-not-contact list live in that browser's localStorage only. Another browser will not see them, and clearing site data deletes them. Export the CSV regularly.

### Where to find contacts, legitimately
- The brand's own site: footer links named Partners, Affiliates, Advertise, Press, Business, Wholesale or Retailers.
- The brand's affiliate programme page on a network it already uses (Amazon, Cuelinks, vCommission, Impact, Awin, Rakuten).
- A LinkedIn company page "Contact" link or a press release that names a business contact.

Do not scrape addresses, guess patterns such as firstname@brand.com, use a personal address, or buy a list. Keep it small: the workspace stops at 20 new drafts a day, and 5 to 10 a day that you write with care will do better. Send **one** follow-up at most, a week later, and then stop.

## Legal checklist (not legal advice: check with a lawyer before you scale)
- [ ] Every email names you and Landed, says where you found the contact, and has a working opt-out (the footer does this). Honour opt-outs within 10 business days (CAN-SPAM). Keep the do-not-contact list forever.
- [ ] A real postal business address in every email (CAN-SPAM).
- [ ] UK and EU: cold email to a **corporate** address is allowed under PECR when it is relevant and has an opt-out. Personal addresses, including sole traders, need consent. GDPR legitimate interest covers a business contact published for this purpose: note it in a one-line record.
- [ ] India: under the DPDP Act 2023, use business contact data only for this purpose, delete it when asked, and keep no more than you need. Applications expire after 12 months.
- [ ] Every paid placement says Sponsored, sits outside the ranking, and makes no price or quality claim (ASCI, FTC, CAP Code).
- [ ] Write the ranking rule into each partner agreement: "Payment does not affect ranking."
- [ ] Invoices: GST registration in India once you cross the threshold, and correct tax on foreign clients. Ask an accountant.
- [ ] Update `public/terms.html` and `public/privacy.html` to mention partner applications and Sponsored placements (not done here because other work is editing them).

## Emails you must never send
- "Pay us and you will rank first" or "guaranteed top position", or any price for a ranking position.
- "Your competitor is paying, so you should too", or anything that implies ranking pressure.
- "We will remove or lower your listing unless you pay." That is coercion and may be extortion.
- "Our Verified badge costs X." The badge is never for sale.
- Any audience, traffic or sales figure you have not taken from your own `/api/stats` and checked. Never round up or project.
- Email to a personal address, a guessed address, a scraped address or a bought list.
- A second follow-up, or any email after an opt-out.
- A message pretending to be a customer, a review, or a recommendation.
- Mass email from your personal mailbox in one go. Send them one at a time.

## Pricing structure (suggestions, you set the numbers)
- **Feed hosting: flat monthly fee.** It pays for your real cost of checking and hosting the feed, scales with the number of products (for example a band up to 500 SKUs), and has nothing to do with position. Start low: a feed improves your data, so it helps shoppers as much as the brand.
- **Sponsored slot: flat monthly fee per category.** Simple to invoice and explain, needs no click tracking, and gives no reason to tweak ranking. Limit it to two slots per category so the page stays useful.
- **Cost per click (later).** Only once you have durable click counts per slot in `/api/stats` and enough traffic to make it fair. Cost per click invites click fraud disputes and needs logging you can show to the brand, so wait.
- **Verified badge: free.** Charging for it would make it a paid trust claim.
- Never commission-on-sale for ranking. Affiliate commissions you already earn stay as they are and never change order.

## How to measure results
- Outreach: drafts sent, reply rate, positive reply rate, opt-out rate (keep it under about 2 percent; if higher, your targeting is off), wins. Export the CSV weekly.
- Applications: count in `/api/partnerqueue`, and how many reached each tier.
- Sponsored: impressions and clicks per slot, once you add an analytics event for them (`lib/analytics.js` records events; a `sponsored_click` event with the slot id only is the next step). Report only these real counts to brands.
- Feeds: products covered, how often a feed offer becomes the cheapest trusted offer on merit, and stale-price rate.
- Integrity: run `npm test` before every deploy. The partner tests fail if paid data ever reaches the ranking.
