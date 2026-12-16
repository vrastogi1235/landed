# Retailer knowledge

Last reviewed: **2026-12-16** (`LAST_REVIEWED` in `lib/retailers.js`). Destinations covered: IN, US, GB, AE, DE.

A shopping search returns only a shop NAME. `classifyRetailer(shopName, brand)` infers what TYPE of seller that name probably is. The result is always an inference (`inferred: true`) and a name Landed does not know stays unknown (`sellerType: null`, `inferred: false`). A good table means fewer "unverified" results. It never means more trust than the name can support.

## How classification works

Order of checks, first match wins:

1. **Price-comparison or deal site** (`AGGREGATORS`): not a seller. Result has `excluded: true`. `lib/live.js` drops these before classifying.
2. **Specialist registry** (`lib/specialists.js`): sneaker resale, refurbished platforms. Accepted only when the WHOLE name matches the specialist's name or domain, so "Goat Farm Supplies" is not GOAT.
3. **Exact table match** (`RETAILER_TABLE`): the name is normalised (lowercase, accents and punctuation removed, `.com`/`.in`/`.co.uk`/`.de`/`.ae` removed, leading "The" removed, words like India, UK, UAE, Ltd, GmbH, Inc removed) and must equal a table name after the same normalisation. Containing a known name is not enough.
4. **Marketplace sub-seller**: "eBay - shopname", "Walmart - HotDeals", "Amazon.com - Seller". The part before the dash must be a marketplace flagged `subseller`. Result: `marketplace_unverified`, third party.
5. **Brand-owned store**: the whole name equals the brand (or a listed corporate alias such as "Levi Strauss" for levi), after the same normalisation. "Samsung Accessories Hub", "Official Nike Deals 24", "Nike Store" and "Samsung Deals Hub" are not brand stores.
6. **Otherwise unknown.** The result may carry `spoofSignals` (`trust-claim word`, `lookalike`, `mixed-script`) and `lookalikeOf`, with a note that the name is not upgraded.

### Kinds and what they return

| kind | sellerType | extra fields |
|---|---|---|
| marketplace | `marketplace_unverified` | |
| retailer | `authorised_retailer` | |
| cross_border | `marketplace_third_party` | `platformKind: cross_border`, `shipsFrom: CN` |
| wholesale | `marketplace_third_party` | `platformKind: wholesale`, `shipsFrom: CN` |
| resale, refurb | `resale_platform` | `platformKind`, `conditionHint`, `authenticity` ("Platform's own claim. Not verified by Landed.") |
| brand (from the name) | `brand_official` | |

Every hit also has `kind`, `matchedBy`, `knownCountries` (where the retailer is known to operate, informational only) and `reviewed`.

### Spoofing guards

- Words such as Official, Authorised, Authorized, Genuine, Authentic, Original, Certified, Verified, Trusted, Legit and also Store, Shop, Outlet, Hub, Deals never raise trust. A name containing them next to a known name does not match, because only exact names match. A test appends every one of them to every table name and expects "unknown".
- Near-misses (a known name inside a longer name, or one character off such as "Cromaa" or "Amaz0n") stay unknown and are flagged `lookalike`.
- Mixed-script names (for example a Cyrillic letter in "Amazon") are flagged `mixed-script` and stay unknown.
- Brand text is never pasted into a regular expression.

## How to add a retailer

Add the name to a row in `RETAILER_TABLE` in `lib/retailers.js`:

```js
E('retailer', 'GB', 'argos|currys|currys pc world')   // kind, countries (space separated), names (| separated)
```

- Only add a name if you are confident the business exists and what kind it is. If unsure, leave it out.
- List each real label that a search result may use (for example "Poorvika" and "Poorvika Mobiles"). Domains and country suffixes need no extra entry.
- Hybrid sites that sell their own stock AND host third parties (Myntra, Ajio, Newegg, Kaufland) are `marketplace`, the cautious choice.
- Use `{ subseller: true }` only for marketplaces that label third parties as "Name - seller".
- Add the name to the case list in `test/retailers-extra.test.js`, update `LAST_REVIEWED`, and run `npm test`. The table self-checks: every name must classify, countries must be in the five, notes must not contain policy wording.
- A price-comparison site goes into the `AGG` list instead, not the table.

## India review, 2026-12-16 (owner's live "iPhone 17" test)

Cause: Imagine, Unicorn, Aptronix and iPlanet were already in the table, but Google Shopping used longer labels ("Imagine Apple Premium Reseller", "Maple Store") that, by design, did not match exactly. The fix is to add the exact real labels, never to loosen matching. Each row added has `source` and `read` fields in `lib/retailers.js`. Tests: `test/retailers-india.test.js`.

### Added (verified on an official page, read 2026-12-16)

| Label(s) added | Type | Evidence (official) |
|---|---|---|
| imagine apple premium reseller, imagine online store | retailer (Apple reseller) | https://www.imagineonline.store/ : title "Imagine Online Store, Apple Premium Partner", store list says "Premium Apple Reseller" and "Apple Authorised Reseller". Operator Ample is listed by Apple as an Apple Premium Business Partner: https://www.apple.com/in/business/enterprise/how-to-buy/ |
| maple store, maple apple premium reseller | retailer (Apple reseller) | Maple's own store pages on location.maplestore.in are titled "Maple - Apple Premium Reseller" (read through a web search's copy; the subdomain did not resolve for our fetcher). Its home page https://www.maplestore.in/ shows "Maple Store" but does not itself state the Apple status: re-check by hand. |
| unicorn apple premium partner | retailer (Apple reseller) | https://shop.unicornstore.in/ : title "Unicorn Apple Premium Partner" |
| aptronix (already present) | retailer (Apple reseller) | Conflict: a web search's copy of https://aptronixindia.com/ is titled "Aptronix, India's First Apple Premium Partner", but our direct reads of its home and about pages on 2026-12-16 showed no Apple partner wording (footer "Premium Lifestyle and Fashion India Pvt Ltd"). Kept, re-check by hand. |
| iplanet (already present) | retailer (Apple reseller) | https://www.iplanet.one/ : "iPlanet: Apple Premium Partner in India" |
| aditya vision | retailer | https://www.adityavision.in/company/overview.html : "multi-brand consumer electronics retail chain Headquartered in Patna" (listed on BSE and NSE) |
| lenskart | retailer (own-brand eyewear) | https://www.lenskart.com/corporate/investorrelations : Lenskart Solutions Limited, listed company |
| zepto (buyer protection left unknown) | marketplace | https://www.zepto.com/terms-of-service : Zepto Marketplace Private Limited, terms say it is an online marketplace between users and sellers (read through a web search's copy; the page blocks automated fetches) |
| blinkit | marketplace | https://www.eternal.com/ : listed by Eternal (formerly Zomato) as its quick-commerce business (blinkit.com blocks automated fetches) |
| swiggy instamart, instamart | marketplace | https://www.swiggy.com/terms-and-conditions : Instamart is run by Swiggy Instamart Private Limited and sells groceries, electronics and other products |
| bigbasket (moved from retailer to marketplace) | marketplace | https://www.bigbasket.com/terms-and-conditions/ : Innovative Retail Concepts Pvt Ltd; terms name third-party sellers for electronics |
| budli | refurb | https://buy.budli.in/pages/about-us : Budli Internet Private Limited, "ReCommerce platform" for refurbished devices |
| yaantra | refurb | https://www.yaantra.com/ : phone resale and repair business; its site links to "Flipkart Reset for business" (ownership not confirmed) |
| desertcart | cross_border, `shipsFrom: 'AE'` | https://www.desertcart.in/support/about : Desertcart Online General Trading LLC, Dubai; sources from the US, UK and UAE (search copy; page blocks automated fetches). Not authorised by any brand. |

Already present and unchanged: Croma, Reliance Digital, Vijay Sales, Poorvika, Sangeetha, Girias, Bajaj Electronics, Amazon, Flipkart, Tata CLiQ, JioMart, Meesho, Snapdeal, Myntra, Ajio, Nykaa, Pepperfry, Urban Ladder, Decathlon, Shoppers Stop, Lifestyle, Westside, Pantaloons, Cashify (specialist). Brand stores ("Apple", "Apple India", "Samsung India", "OnePlus", "HP India") need no row: the name equals the brand. Putting a brand name in the table would turn the brand's own store into a plain retailer, so it is not done. Amazon Renewed and Flipkart refurbished show up under the "Amazon.in" and "Flipkart" labels and the product parser marks them refurbished, so they need no row.

Note on "Store": the spoof test appends Store, Official and similar words to every table name and expects "unknown". "maple store" is the one row where "Store" is part of the real name (maplestore.in), so "maple" alone is deliberately not a name. "Unicorn Store" therefore stays unverified, because "unicorn" is already a name.

### Checked, could not verify (left out, so they stay `unverified` and are never the winner)

- **BytePe**: a Bengaluru smartphone subscription startup (press coverage of iPhone 17 subscriptions). No Apple, Samsung or other brand page lists it as an authorised reseller, and its own site was not read. Real business, but sells on subscription and its seller status is unknown.
- **Circle HQ**: no business under this name was found. The nearest match is "Circle Store" (Zercle Recom Innovation, Bengaluru, a pre-owned marketplace, per YourStory), which is not evidence for the label.
- **Apple's reseller locator** (https://locate.apple.com/in/en/sales) renders only through JavaScript and could not be read, so no reseller was confirmed through it. Apple's "Apple Premium Resellers" page (https://www.apple.com/in/buy/apr/) names none.
- **Brand "where to buy" lists** (Samsung, OnePlus, Xiaomi, Realme, Vivo, Oppo, Nothing, Google, Sony, boAt, Dell, HP, Lenovo, Asus, Acer): not read in this review (mi.com/in refused automated fetches, Google Store India gave no partner text). No alias was added for any brand.

Quick-commerce rows (Zepto, Blinkit, Instamart, BigBasket) carry `protection: null`: no buyer-protection terms were read, so the checklist shows it as unknown instead of the "inferred" pass older marketplace rows still get.

Maple sells new and pre-owned stock under the same "Maple Store" label. Titles with "Pre-Owned" or "Open Box" are caught as used by `lib/product.js` (tested), but "Maple Certified" or "Unsealed" alone are not: the product.js owner could add `unsealed` and `maple certified` to its USED pattern.

### Trust numbers (lib/trust.js, unchanged)

A domestic authorised retailer from a live search knows seller type (30), warranty (20, inferred because it is bought locally from a known seller, `finalizeForDest` in lib/live.js) and https (5): coverage 55%, score 100, `trusted`. Returns, buyer protection and rating stay unknown and are not counted. The margin is thin: without the local-warranty inference the same seller is 35% known and `unverified`. A marketplace is 70% known, score 89 (the new quick-commerce rows: 55% known, score 86, still trusted). desertcart is an import from the UAE: 35% known, score 57, `unverified`, and its delivery is "not confirmed". An unknown shop is 5% known. No change to trust.js was needed.

Known gap: desertcart's India prices already include import duty (its own page says so), but Landed adds duty again, so its landed total is overstated. It is never the winner either way. Proposed fix for the lib/live.js owner: in `parseSerp` set `dutiesIncluded: cls.dutiesIncluded === true` and give the desertcart row `dutiesIncluded: true` (lib/landed.js already honours the flag for imports).

### Re-check quarterly

Each reseller's own site wording (Imagine, Maple, Unicorn, Aptronix, iPlanet), in a real browser, plus Apple's locator for India. Maple's home page does not state its Apple status, so look at its store pages. The quick-commerce terms (Zepto, Blinkit, Instamart): whether they still host third-party sellers. desertcart's origin and the duty-included pricing. BytePe and Circle HQ: whether they now appear on a brand's reseller list.

## What is NOT claimed

- Return days, return or refund policy, warranty terms or whether a warranty is valid in your country.
- That a seller is authentic, genuine, authorised by the brand, or free of counterfeits. "authorised_retailer" is only the label for "established retailer by name"; the note tells the buyer to check.
- Buyer protection. Marketplaces still return `buyerProtection: true` for scoring compatibility, but that is a guess from the name and is shown as inferred.
- Authentication or grading on resale and refurbished platforms: it is the platform's own claim, not verified by Landed.
- That the listing's actual seller on a marketplace is the marketplace itself.
- Delivery times, duties, shipping cost or ratings.
- That a name matches the real business: Landed sees only text. Brand-owned is "the name equals the brand".
- Completeness: unlisted retailers, including real ones, stay unknown on purpose.

Each of these needs the retailer's own page, read and dated (see `docs/DATA-SOURCES.md`).
