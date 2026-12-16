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
