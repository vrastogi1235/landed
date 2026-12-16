# How a query is matched to listings

Code: `lib/aliases.js`, `lib/product.js`, `lib/compare.js` (`fallbackLadder`), `lib/router.js` (compare handler).
Tests: `test/matching-matrix.test.js` (80+ queries against realistic listing sets in `test/fixtures/serp-listings.js`), `test/product-accuracy.test.js`, `test/matrix.test.js`.

## 1. The query is put into the words shops use

`canonicalQuery` (lib/aliases.js) fixes common typos word by word (`galxy`, `iphne`, `pixle`, `samsumg`), then applies the first
matching alias rule, anchored at the start of the query:

| typed | read as |
|---|---|
| `S25`, `Samsung S25`, `samsung s 25`, `galaxy s25` | `samsung galaxy s25` |
| `iphone16`, `iphone 16 pro` | `apple iphone 16 ...` |
| `ps 5`, `playstation 5` | `sony ps5` |
| `wh 1000 xm5` | `sony wh 1000xm5` |
| `Kindle`, `Switch OLED`, `mac book air` | `amazon kindle`, `nintendo switch oled`, `apple macbook air` |

A query no rule matches is left exactly as typed. The rewritten query is used for the brand, the product kind, the search
(so "S25" and "Samsung Galaxy S25" share one cached search) and the "which version?" options. Add a family by adding one row;
update `LAST_REVIEWED`.

## 2. What the listings say fills the gaps

`refineFromListings`: when the query names no brand, or its kind is unknown, the listings whose titles match its model words
decide (2 or more listings, 60% majority). "Nord CE4" learns OnePlus and phone; "Samsung 55 inch Q60D" learns TV, so the screen
size then counts.

## 3. Matching a title

- Word order, case, "5G", "AI Smartphone", brackets, pipes, colour and RAM words do not matter.
- The family word is optional when the brand and a model code remain: "Samsung S25 5G" matches "Samsung Galaxy S25".
- Sibling models never rank as the product: Ultra, Plus (`S25+`), Edge, FE, Pro, Max, XL, Lite, Paperwhite, Scribe. They go to a
  labelled variant group ("Galaxy S25 Ultra"). A different number after the name (Switch 2, S24) is a different model.
- Accessories (case, cover, charger, protector, ear pads) are rejected. A product's own "charging case" or "aluminium case" is not.
- "Air" is a model word only for laptops, tablets and phones; "XL" never splits clothing.

## 4. Never mix, never pick silently

If the query does not say storage and the exact listings carry two or more sizes, the page asks "which version?" (any product,
not only phones). If they differ in RAM, screen size, case size, processor, capacity or format, the same question is asked
with that attribute (`variantKind`).

## 5. The fallback ladder: never "nothing" when listings were fetched

1. Exact matches: ranked as usual.
2. None, but near models exist: `closest` (labelled "Closest match, check the model name"), ranked by landed cost, never the
   winner, no price history recorded. Signed-out visitors see one row.
3. Nothing near: `unmatched` says how many listings came back and why none matched (accessories, other models, implausibly
   cheap, wholesale), plus where-to-look links (`help`). `unmatched.found` is the same list `coverage` counts.

## 6. Domestic sellers

A shop known to sell in one country only (Flipkart, Croma, Reliance Digital, Vijay Sales, Tata CLiQ...), or whose name or
web address ends in `.in`, `.uk` or `.ae`, pricing in that country's currency, is treated as shipping from there, whichever
market's search returned it. For a buyer in India, such a listing is domestic: it ships to you and has no import duty.

## Checking against the real source

With a key set, run `node scripts/source-check.mjs "S25"` and check that the query sent is `samsung galaxy s25`. Then save a
few real responses as fixtures (titles only matter) and add them to `test/fixtures/serp-listings.js`.
