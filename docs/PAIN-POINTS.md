# What shoppers actually complain about, and what Landed should do about it

Researched 2026-12-16 with web search and direct page reads. Written because the owner said, fairly, that Google Shopping already shows prices and Landed must do more than repeat that.

## How this was researched, and its limits

- **Reddit could not be read.** The search and fetch tools refuse reddit.com for automated agents. No Reddit thread is cited here and none is paraphrased from memory. Where Reddit-style evidence matters, the sources below are forums that could be read: DesiDime, TechEnclave, the Apple Support Community, consumercomplaints.in and Voxya, plus press coverage of user complaints.
- **"How often" is qualitative.** It counts the independent pages seen in this session, not a survey. A complaint portal entry is one customer's allegation, not a finding.
- **Dates.** Where a page shows no date it says "date not shown". Search-result summaries were not trusted for numbers: one summary gave gift duty as 61.79% to 77.28%, but the Mumbai customs page itself (last reviewed 26 Oct 2026) shows 30.98% for both gifts and personal imports after the 1 Apr 2026 cut. Only the primary page is used.
- Price-tracker companies (BuyHatke, PriceHistory) write much of the "fake discount" coverage. They have a commercial interest, so that evidence is marked as such.

## Scoring

Each pain is scored 1 to 5 on four things and multiplied (max 625):
**F** frequency (how many independent pages showed it), **P** pain (money or harm when it goes wrong), **W** willingness to pay or come back, **S** how well Landed can solve it *honestly* with data it can get today (no new paid API, no store-dependent feature counted as solved while production has no durable store, see STRATEGY.md section 0).

## The 15 biggest problems, ranked

Rows are in score order. "Pain" is the number of its section below.

| Rank | Pain | Problem | F | P | W | S | Score |
|---|---|---|---|---|---|---|---|
| 1 | 1 | Fake shops and lookalike sites (paid, never delivered) | 5 | 5 | 3 | 4 | 300 |
| 2 | 2 | Customs and courier surprises on imports | 4 | 4 | 4 | 4 | 256 |
| 3 | 3 | Warranty void or refused when bought abroad or gray market | 4 | 5 | 3 | 4 | 240 |
| 4 | 4 | "Is this discount real?" (inflated MRP, pre-sale price hikes) | 5 | 3 | 4 | 2 | 120 |
| 5 | 5 | Gray-market or fake phones (IMEI, imported units) | 3 | 4 | 3 | 3 | 108 |
| 6 | 6 | Refurbished and used: grading, battery, warranty not honoured | 4 | 4 | 3 | 2 | 96 |
| 7 | 7 | Where to complain after being cheated | 4 | 4 | 2 | 3 | 96 |
| 8 | 8 | Buy now or wait for the sale | 4 | 3 | 4 | 2 | 96 |
| 9 | 11 | Scam ads on Instagram and Facebook leading to fake stores (served by pain 1) | 3 | 5 | 2 | 3 | 90 |
| 10 | 9 | Bank and card offers that do not apply at checkout | 3 | 3 | 4 | 2 | 72 |
| 11 | 14 | Model and variant confusion (thin evidence) | 2 | 3 | 2 | 3 | 36 |
| 12 | 10 | Price drops right after you buy (no remedy exists) | 3 | 3 | 3 | 1 | 27 |
| 13 | 12 | Price trackers: short history, limited alerts, login friction | 2 | 2 | 3 | 2 | 24 |
| 14 | 13 | Refund and return refusals on marketplaces | 3 | 4 | 2 | 1 | 24 |
| 15 | 15 | Cashback and rewards for buying (blocked by affiliate rules) | 2 | 1 | 4 | 1 | 8 |

The bottom rows are listed because the owner asked about them, and because saying no to them clearly is part of the job.

### 1. Fake shops and lookalike sites
- **Pattern:** a deep-discount ad or a link that looks like a big brand; the buyer pays (often by UPI or card); nothing arrives or a junk item arrives; the site disappears.
- **How often:** the most covered problem in this research. Security firms, banks, payment apps and the press all write about it every sale season.
- **Sources:**
  - CloudSEK, "over 2,000 holiday-themed fake stores" imitating Amazon, Samsung, Apple, with countdown timers and fake trust badges, issued 27 Nov 2025: https://www.cloudsek.com/blog/cloudsek-detects-over-2-000-holiday-themed-fake-stores-exploiting-black-friday-and-festive-sales
  - Business Today, fake Flipkart and Amazon websites targeting Diwali shoppers, 10 Nov 2023: https://www.businesstoday.in/technology/story/fake-flipkart-amazon-websites-targeting-diwali-shoppers-warns-cyber-researchers-405317-2023-11-10
  - Business Today, nine online shopping scams every Indian should know, 31 Jul 2026: https://www.businesstoday.in/technology/news/story/9-online-shopping-scams-every-indian-should-know-about-and-how-to-avoid-them-546495-2026-07-31
  - Moneylife, fake e-shop scams, with lookalike domain patterns such as a hyphenated "amazon-...sale" name (date not shown): https://moneylife.in/article/fraud-alert-fake-eshop-scams/77034.html
  - Quick Heal, "Bought it, never got it" (2026 PDF): https://www.quickheal.co.in/media/documents/media/2026/bought-it-never-got-it-how-online-shopping-scams-are-evolving.pdf
  - DesiDime thread asking whether a specific shop site is real or fake, with users reporting non-delivery (date not shown): https://www.desidime.com/discussions/www-fliptwirls-com-website-real-or-fake
  - Meta newsroom on removing scam pages targeting India and Brazil, May 2025: https://about.fb.com/news/2025/05/metas-efforts-to-combat-online-investment-and-payment-scams-in-india/
- **What people do now:** ask on forums ("is this site legit?"), read generic checklists (look at the URL, look for a contact page, distrust 70 to 90% off), and after losing money, call the bank and file at the cybercrime portal.
- **What Landed can do honestly:** check the things a careful person would check, in one place, in two seconds: is this the brand's official domain or a lookalike of it, how old is the domain (public RDAP), is the ending one that scam shops favour, is it a link shortener, does the name use trust words or replica wording, and is the price implausible for that product. It can never prove a shop is honest, and must say so.

### 2. Customs and courier surprises on imports
- **Pattern:** "the courier wants money before delivery", "I was charged far more than the duty I expected", "my friend sent it as a gift and it was held".
- **Sources:**
  - Mumbai Customs (Zone I), postal and courier FAQ, last reviewed 26 Oct 2026: gift clearance of goods bought on e-commerce portals is prohibited except life-saving medicines and Rakhi, or allowed on payment of full duty; table shows 10% BCD + 10% SWS + 18% IGST = 30.98% for both personal imports and gifts since 1 Apr 2026: https://mumbaicustomszone1.gov.in/Info/PostalAppraising
  - DHL India, customs taxes and duties on personal imports: goods you buy and have shipped to someone else do not meet the customs definition of a gift (date not shown): https://www.dhl.com/discover/en-in/e-commerce-advice/shipping-guides-by-country/customs-taxes-and-duties-on-personal-imports-in-india
  - Chennai Customs FAQ (uploaded Oct 2025): gifts up to Rs 5,000 are not exempt from duty: https://chennaicustoms.gov.in/wp-content/uploads/2025/10/Faq.pdf
  - The repo's own IMPORT-GUIDE.md already records that couriers add clearance and handling fees that are not published as one number.
- **What people do now:** ask the seller to mark it as a gift (which customs now explicitly refuses for e-commerce purchases), or get hit at the door.
- **What Landed can do:** already estimates duty and IGST (`lib/landed.js`, `/import.html`). Missing: the gift trap, and a plain "the courier will also charge a clearance fee we cannot quote" line. Both are copy, not data.

### 3. Warranty void or refused when bought abroad
- **Pattern:** "I bought my iPhone in Dubai or the US, will Apple India fix it?" The answer people get is usually no, or "maybe, call them".
- **Sources:**
  - Apple's one-year limited warranty (US text, version dated 19 Jan 2024 to present): Apple may restrict service for iPhone, iPad and others "to the country where Apple or its Authorized Distributors originally sold the device": https://www.apple.com/legal/warranty/products/ios-warranty-document-us.html (the India URL returned 404 on 2026-12-16)
  - Apple Support Community, iPhone 17 bought in Dubai, warranty in India (date not shown): https://discussions.apple.com/thread/256154230
  - Apple Support Community, buying iPhone 17 Pro in Dubai or US for use in India (date not shown): https://discussions.apple.com/thread/256142176
  - Apple Support Community, Dubai iPhone 17 Pro Max AppleCare+ in India (date not shown): https://discussions.apple.com/thread/256248794
  - Gizmochina, things to consider before importing smartphones, 22 Jul 2025: https://www.gizmochina.com/2025/07/22/things-to-consider-before-importing-smartphones-in-2025/
- **What people do now:** ask strangers, buy anyway and hope, or carry the risk as a mental discount.
- **What Landed can do:** put the verified warranty fact next to the import price ("an import saves Rs X but Apple may refuse service in India"). Only where the brand's own page says so.

### 4. "Is this discount real?"
- **Pattern:** prices raised before a sale, then "discounted" back; an MRP nobody ever charged.
- **Sources:** Inc42 on Big Billion Day price comparisons showing pre-sale increases (date not shown): https://inc42.com/buzz/flipkart-bigbillionday/ ; DesiDime "The Big Billion bluff" user thread (date not shown): https://www.desidime.com/discussions/the-big-billion-bluff ; NCAER commentary on discount games on inflated MRP (date not shown): https://ncaer.org/?p=25307 ; Free Press Journal on BuyHatke's "real or fake deal" feature, 2025 (price-tracker source, commercial interest): https://www.freepressjournal.in/amp/latest-news/real-or-fake-deal-what-shoppers-must-know-about-flipkart-bbd-amazon-great-indian-festival-buyhatke-magic
- **What people do now:** install BuyHatke, PriceHistory or PriceBefore and look at the graph.
- **What Landed can do honestly today:** very little. Our own price history records nothing in production (memory store). Comparing the claimed "was" price with today's market prices from a compare result is honest and possible: "the shop says the original price was X; 5 other shops sell it for Y to Z right now". That is a market check, not a history check, and must be labelled so.

### 5. Gray-market or fake phones
- **Sources:** Sanchar Saathi (Department of Telecommunications) lists "Know Genuineness of Your Mobile Handset": SMS `KYM <15-digit IMEI>` to 14422, dial *#06# for the IMEI (read 2026-12-16): https://sancharsaathi.gov.in/ ; FoneArena on duplicate-IMEI gray handsets (date not shown): https://www.fonearena.com/blog/?p=2285 ; Cashify on imported phones' resale and warranty (resale company, commercial interest, date not shown): https://www.cashify.in/can-you-sell-an-imported-phone-in-india-what-happens-to-its-resale-value
- **What Landed can do:** point to the official KYM check and the warranty fact; flag "imported" or "international version" wording in a listing title.

### 6. Refurbished and used
- **Sources:** LiveLaw, Bangalore District Commission holds Cashify liable for a defective refurbished phone and failing to honour warranty (ex parte order; date not shown on the search result): https://www.livelaw.in/consumer-cases/bangalore-district-commission-cashify-selling-defective-mobile-phone-warranty-terms-265537 ; consumercomplaints.in Cashify complaints (allegations): https://www.consumercomplaints.in/bycompany/manak-waste-management-pvt-ltd-cashify-a662253.html ; Inc42, Amazon Renewed to discontinue externally refurbished products (date not shown): https://inc42.com/buzz/update-amazon-renewed-to-discontinue-sales-of-externally-refurbished-products
- **What Landed can do:** already ranks refurbished apart. A "what grade words do not promise" note is copy. Seller-quality judgements would need data we do not have.

### 7. Where to complain after being cheated
- **Verified contacts (read on official pages 2026-12-16):**
  - National Consumer Helpline: 1915 (8 AM to 8 PM), 1800-11-4000, WhatsApp and SMS +91 8800001915: https://consumerhelpline.gov.in/public/
  - Money lost to online fraud: helpline 1930 or cybercrime.gov.in, as directed by Sanchar Saathi: https://sancharsaathi.gov.in/
  - Consumer commission filing moved from e-Daakhil to e-Jagriti from 1 Jan 2025 (PIB, per search; the PIB page refused automated fetch and e-jagriti.gov.in was under maintenance when checked, so this is not shown on the site as a link yet).
- **What people do now:** search in a panic. Showing the right number at the right moment is cheap and genuinely useful.

### 8. Buy now or wait
- **Sources:** Business Today on iPhone 17 buyers and a price-hike fear, 1 Jul 2026: https://www.businesstoday.in/latest/trends/photo/apple-price-hike-fear-why-iphone-17-buyers-may-not-want-to-wait-540077-2026-07-01 ; Beebom on the Big Billion Days 2026 iPhone 17 deal reversing a price hike (date not shown): https://gadgets.beebom.com/news/apple-iphone-17-deal-on-flipkart-big-billion-days-2026-sale ; DesiDime iPhone 17 Flipkart price history (date not shown): https://www.desidime.com/news/iphone-17-flipkart-sale-price-history-bbd-2026-expected-offer
- **Landed today:** cannot answer honestly. It needs months of our own history, which is not recording. Do not ship a "wait" verdict until it is.

### 9. Bank and card offers that do not apply
- **Sources:** Flipkart's own bank-offer FAQ: the discount on the product page applies to select cards; check on the payment page; offers apply to the net cart value; not settled as cash (date not shown): https://www.flipkart.com/pages/sbi-credit-offer-tnc ; resolved complaint where Flipkart refused because the offer was not applied at checkout: https://www.consumercomplaints.in/flipkart-offer-not-applied-at-the-time-of-payment-c2876472
- **Landed:** could list official bank offer pages per retailer with "check on the payment page". A verified-offers feed needs someone to maintain it daily. Not built.

### 10. Price drops after purchase
- **Finding:** there is no remedy to tell people about. Zoutons read the terms of Vijay Sales, Flipkart, Amazon, Croma and Myntra on 15 Nov 2026 and found no price-match or price-drop clause: https://zoutons.com/news/price-match-price-change-india-2026 . Amazon ended post-purchase price adjustments around 2016 (Engadget, 23 May 2016): https://www.engadget.com/2016/05/23/amazon-drops-price-protection/ . TechEnclave users describe refunds as discretionary goodwill (date not shown): https://techenclave.com/t/product-price-reduced-after-purchase-on-amazon/432597 . No Indian card price-protection terms were found.
- **Decision:** a "claim your price-drop refund" feature would be selling a right that does not exist. Rejected as framed (see VALUE-PROP.md).

### 11 to 15 in brief
- **11. Scam ads on social media:** covered by #1 (Meta May 2025; CloudSEK says links spread through social ads and WhatsApp).
- **12. Price-tracker limits:** BuyHatke's Android app sits at about 3.5 stars on 22.4K ratings per a third-party tracker (https://appgoblin.info/apps/com.buyhatke.assistant); App Store reviewers ask for multiple alerts per product and complain of repeated logins (https://apps.apple.com/in/app/id895452619). The trackers' weak spot is not the graph, it is trust.
- **13. Refund and return refusals:** consumercomplaints.in has many (for example https://www.consumercomplaints.in/amazon-india-amazon-india-refund-promised-twice-in-writing-then-refused-6-return-pickups-cancelled-c3545650). Landed cannot fix a retailer's process; it can show the complaint routes in #7.
- **14. Variant confusion:** evidence in this session was thin (Apple Community thread on a UAE "TRA" model iPhone and Indian service: https://discussions.apple.com/thread/256188021). Landed already asks "which version?" for storage.
- **15. Cashback for buying:** Amazon's Associates Program Policies forbid offering any consideration (money, rebate, discount, points) for using its links (policy page last updated 14 Apr 2026, per search; https://affiliate-program.amazon.com/help/operating/policies). Network terms for Flipkart via Cuelinks or EarnKaro need a publisher login to read and were not verified. Blocked.

## What Landed cannot solve honestly today, and why

- **Price history, "buy now or wait", real-discount-by-history, watch alerts:** production uses a memory store, so `lib/pricehist.js` records nothing. Any of these would be invented numbers until the store is durable.
- **Price-drop refunds:** no Indian retailer or card offers them (above).
- **Cashback or credits:** affiliate rules forbid it on Amazon; other networks unverified.
- **Seller honesty:** no free source proves a shop will deliver. Domain age and lookalike checks lower risk; they do not remove it.
- **Exact courier clearance fees:** not published as one number; only "expect a fee" is honest.

## The defensible wedge

> **"Before you pay a shop you don't know, or bring something in from abroad, Landed tells you in one screen whether the shop looks fake, what it really costs at your door with duty, and whether the warranty still works in India."**

Google Shopping shows a price. It does not tell you that the domain was registered last month and is one letter off flipkart.com, that customs treats your "gift" as a purchase, or that Apple India may refuse to repair it. That is the job people currently do by asking strangers on forums.

## Which current features matter, and which are noise

| Feature | Verdict | Why |
|---|---|---|
| Landed cost with sourced duty (`landed.js`, `/import.html`) | **Core** | Pain #2. Nobody else shows it. |
| Trust checklist on offers (`trust.js`) | **Core, but thin** | Pain #1. Today mostly inferred from the shop name (STRATEGY A2 #3). The shop checker makes it real. |
| Import verdict, friend-carry, forwarder directory | **Core** | Pains #2 and #3. |
| Link and stock checking | Useful hygiene | Stops dead links; not a reason to visit. |
| Orders tracker | Noise for now | Duplicates the retailer's own tracking; earns no visits. Keep, do not invest. |
| Referral program | Noise until there is something worth sharing | |
| Price history | Valuable later | Records nothing in production today. |
| Photo search | Noise | Switched off on the live site. |
| Sponsored slots, partner program | Revenue experiment | Not a user reason to come. |
