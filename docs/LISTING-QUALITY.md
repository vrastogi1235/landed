# Listing quality: what we show, hide and refuse to rank

Last reviewed: 2026-12-16. Code: `lib/listing-quality.js`, `lib/shipping-coverage.js`, applied in one place, `compareOffers` in
`lib/compare.js` (it feeds the main ranking, the refurbished and used rankings, and the closest-match fallback).

Every live listing passes three gates before it can be ranked. Each listing removed by a gate is counted in the response field
`quality`, so the page can say what was left out and why.

```
fetched listings (coverage[].count)
  -> exact model (lib/product.js; accessories, other models and wholesale counted in groups)
    -> 1. shown or hidden?          hidden[]        (owner only), quality.hidden, quality.hiddenReasons
    -> 2. in stock?                 removed          quality.outOfStock (pre-order: held, never the winner)
    -> 3. delivers to you?          forwarderOnly[]  quality.forwarderOnly (verified "no")
                                    held             "Delivery to you not confirmed" (partial or unknown)
    -> ranked: winner, others (trusted, deliverable, not out of stock), held (with a reason)
```

Invariant (tested in `test/listing-quality.test.js`): `1 + others + held + quality.hidden + quality.outOfStock + quality.forwarderOnly`
equals `newCount`, and nothing hidden, out of stock, forwarder-only or with unconfirmed delivery is ever in `winner` or `others`.

## 1. Shown or hidden (live listings only)

Typed-in offers and demo data are never hidden. A hidden listing is never used for the winner or any "cheapest" line.

| Reason | Rule |
|---|---|
| (not hidden) unverified shop | A shop merely missing from our retailer table (`lib/retailers.js`), not a specialist, not a sub-seller of a known marketplace, and not the brand's own store, is NOT hidden (hiding real resellers such as Imagine or Maple made popular products look unavailable). It is flagged `unverifiedShop`, held with a reason, never the winner or in `others`, counted in `quality.unverifiedShops`, never used for a "from" price in the size or storage question or the variants block, and shown to signed-in visitors under "Shops we could not verify yet", each with a "Check this shop" link to `/shop-check.html?u=<shop host>`. With no verified seller, the headline gives the number of offers found and the cheapest unverified one with its price. |
| `lookalike-domain` | A known shop or brand name in the sub-domain of another site (`amazon.in.verify-offer.net`); hyphenated or padded copies (`walmart-deals-in.com`, `amazonoffers.com`, `officialapple-store.com`); punycode (`xn--`) look-alike characters; a marketplace name as the first path segment of another site; a listing that says Amazon, Flipkart, Walmart and similar but links to another domain; a shop name that is itself such an address. |
| `suspicious-link` | A bare IP address, a URL shortener, or one of a short list of domain endings with high published abuse rates (.xyz, .top, .icu and similar). |
| `replica` | Title or shop name says replica, first copy, master copy, 7A or AAA quality, 1:1 copy, knock-off, "inspired by" or dupe. "AAA" alone (batteries) does not count. |
| `wrong-item` | Title says box only or empty box, dummy or display model, for parts or not working, iCloud or activation locked, blacklisted, bad ESN or IMEI, or a skin or sticker "for" the product. Cases and chargers are already removed as accessories by `lib/product.js`. |
| `implausible-price` | Below 40% of the median landed price of the exact model (at least 4 prices), unless the seller is the brand, an authorised retailer or a factory outlet. Between 40% and 60% the listing stays visible but held with a warning (the old 60% guard, now from 4 prices instead of 5). |

Visitors see one line: "N listings hidden for your safety", with the count per reason. The owner sees the full list, collapsed and
warned, with links shown as text: send the admin token as the bearer, or set `SHOW_HIDDEN=1` (for example on a preview deployment).
Never set `SHOW_HIDDEN=1` on the public site.

Reserved test names (`.example`, `.test`, `.invalid`, `.localhost`) skip the web-address rules: our fixtures use them and no real shop can.

## 2. Stock

* Search text: SerpApi shopping `delivery`, `tag` and `extensions`, and the store lookup's `details_and_offers`. English, Hindi,
  Arabic and German phrases ("Out of stock", "Currently unavailable", "Sold out", "Nicht auf Lager", "स्टॉक में नहीं", "غير متوفر",
  "Pre-order", "Backorder", "Vorbestellen"). Silence is `unknown`, never in stock.
* Seller page: the link check (`lib/linkcheck.js`) reads availability from the same page it fetches for liveness, first 64KB, one
  request (a capped GET instead of the HEAD when `readStock` is on; SSRF rules unchanged): JSON-LD `availability` (schema.org
  OutOfStock, SoldOut, Discontinued, PreOrder, PreSale, BackOrder, InStock, LimitedAvailability; malformed JSON-LD is read for its
  `"availability"` pairs), then `og:availability` / `product:availability` meta tags, then text inside an element whose id or class
  says availability or stock. Offers on one page that disagree (another size in stock) give `unknown`.
* Out of stock: removed from every list, counted. Pre-order or back-order: held, labelled, never the winner.
* The link check now covers the top 5 (was 3) inside about 2.5 s. If the winner is dropped, the new winner is checked too while the
  budget lasts. `stockCheck` says whether the winner's own page was read; the page shows "Prices and stock checked HH:MM" only then,
  and otherwise "Prices checked HH:MM, stock not confirmed". Links that open Google first cannot be checked, so they always read
  "stock not confirmed".

## 3. Delivery to you (`lib/shipping-coverage.js`)

A data table, per retailer and ORIGIN country (Amazon.com and Amazon.in are different rows), of whether the shop delivers to IN,
US, GB, DE and AE: `yes`, `no`, `partial` (some items or sellers) or `unknown`. Every row has a source URL, a checked date and a
`verified` flag. An unverified `yes` or `no` is treated as `unknown`. Domestic purchases never consult the table.

* `no` (verified): not a direct import option. Never ranked, held or used for "cheapest". It goes to `forwarderOnly[]` with the
  item price only (no landed total: forwarder and shipping fees are not numbers we hold), the text "This shop only delivers within
  the United States. To get it to India you would send it to a parcel forwarder first." and a link to `/ship-to-me.html`. The lane
  is shown only when the item price after duty and tax (before shipping and forwarder fees) beats the best direct option, or when the
  owner sets `FORWARDER_LANE=1`; otherwise the page says how many such listings were left out.
* `partial` or `unknown`: held, labelled "Delivery to you not confirmed", shown in their own box below the ranked offers, never
  counted as available.
* `yes` (verified): the import can be a candidate; it must still pass the trust checklist (an import with an unconfirmed warranty is
  never "trusted").

Verified on the retailer's own page or announcement (2026-12-16): Walmart (US and Mexico only), Target, Best Buy, Costco, Kohl's,
Apple US, Apple UAE, Flipkart, Argos, noon (no for all our other destinations); Newegg (partial to India). Costco, Kohl's,
Flipkart, Argos and noon block automated fetches, so they were read through a web search's copy of their own page: re-check them by
hand in a browser at the next review.
Not verifiable yet (pages blocked automated checks or gave no country list), so `unknown` or `partial`: B&H, eBay and Etsy (partial,
seller or item dependent), Amazon country sites, AliExpress, Temu, SHEIN, Home Depot, Lowe's, Adorama, Currys, John Lewis, every
Samsung or other brand country store, and every other retailer in `lib/retailers.js`. There are no Australian or Japanese rows yet,
and the Chinese rows are all unknown. `coverageTable()` lists them all.

To add or correct a row: read the retailer's own shipping or help page, add the source URL, set `verified: true` only if that page
states it, bump `LAST_REVIEWED`, and run `npm test`.

## Response fields (additive)

`forwarderOnly[]`, `hidden[]` (owner only, otherwise empty), `quality` { hidden, hiddenReasons, outOfStock, forwarderOnly,
forwarderShown, unconfirmedDelivery, preorder }, `stockCheck` { checkedAt, winnerChecked, winnerStock }, and on rows
`deliveryConfirmed`, `delivery` and `stock`. Signed-out visitors get none of the lists, only counts (`locked.forwarderOnly`).

## Known limits

* Shop authenticity is decided from the shop name the search source gives. A real shop missing from `lib/retailers.js` is held as
  unverified (never our pick) until it is added there.
* The look-alike rules guess the registrable domain without a public-suffix list.
* The import page (`public/import-model.js`) still mentions a cheaper held import with its "Delivery to you not confirmed" reason as
  a labelled aside; its verdict itself uses only trusted, deliverable offers.
