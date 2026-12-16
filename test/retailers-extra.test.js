import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyRetailer, AGGREGATORS, RETAILER_TABLE, LAST_REVIEWED } from '../lib/retailers.js';

// Shop names are test inputs only. Expected values are SELLER TYPES inferred from the name, never policies.
const AR = 'authorised_retailer', MU = 'marketplace_unverified', MT = 'marketplace_third_party', RP = 'resale_platform', BO = 'brand_official';

// [shop name, brand, expected sellerType]
const CASES = [
  // India
  ['Croma', 'samsung', AR], ['Reliance Digital', 'samsung', AR], ['Vijay Sales', 'sony', AR], ['Poorvika', 'samsung', AR], ['Poorvika Mobiles', 'apple', AR],
  ['Sangeetha Mobiles', 'apple', AR], ['iPlanet', 'apple', AR], ['Flipkart', 'samsung', MU], ['Amazon.in', 'samsung', MU], ['Snapdeal', null, MU],
  ['Myntra', 'nike', MU], ['Ajio', 'levi', MU], ['Meesho', null, MU], ['JioMart', null, MU], ['Tata CLiQ', 'apple', MU], ['Nykaa', null, AR],
  ['Shoppers Stop', 'levi', AR], ['Decathlon India', 'puma', AR], ['Superkicks', 'nike', AR], ['Culture Circle', 'nike', RP], ['VegNonVeg', 'nike', AR],
  ['Cashify', 'apple', RP], ['OLX', null, RP], ['Quikr', null, RP], ['Pepperfry', null, AR],
  // United States
  ['Walmart', 'samsung', AR], ['Walmart.com', 'samsung', AR], ['Best Buy', 'apple', AR], ['BestBuy.com', 'apple', AR], ['Target', 'apple', AR], ["Macy's", 'levi', AR],
  ["Kohl's", 'nike', AR], ["Lowe's", 'dewalt', AR], ['The Home Depot', 'dewalt', AR], ['B&H Photo Video', 'sony', AR], ['Costco', null, AR], ['Newegg', 'asus', MU],
  ['Etsy', null, MU], ['eBay', 'apple', MU], ['StockX', 'nike', RP], ['GOAT', 'nike', RP], ['Back Market', 'apple', RP], ['Swappa', 'apple', RP],
  ['Poshmark', null, RP], ['Foot Locker', 'nike', AR], ['Zappos', 'nike', AR],
  // United Kingdom
  ['Argos', 'sony', AR], ['Currys', 'sony', AR], ['Currys PC World', 'hp', AR], ['John Lewis & Partners', 'sony', AR], ['AO.com', 'samsung', AR], ['Very', null, AR],
  ['Box.co.uk', 'asus', AR], ['Laptops Direct', 'hp', AR], ['Scan Computers', 'asus', AR], ['Richer Sounds', 'sony', AR], ['Amazon.co.uk', 'sony', MU],
  ['Sports Direct', 'puma', AR], ['JD Sports', 'nike', AR], ['CeX', null, RP], ['musicMagpie', 'apple', RP], ['Gumtree', null, RP], ['Vinted', null, RP],
  ['Depop', null, RP], ['END.', 'nike', AR], ['Schuh', 'nike', AR],
  // United Arab Emirates
  ['Noon', 'samsung', MU], ['noon.com', 'samsung', MU], ['Amazon.ae', 'samsung', MU], ['Sharaf DG', 'samsung', AR], ['Jumbo Electronics', 'samsung', AR],
  ['Lulu Hypermarket', null, AR], ['Carrefour UAE', null, AR], ['Emax', 'samsung', AR], ['Axiom Telecom', 'apple', AR], ["Jacky's Electronics", 'sony', AR],
  ['Virgin Megastore', null, AR], ['Namshi', 'nike', AR], ['Ounass', null, AR], ['6thStreet.com', 'nike', AR], ['Sun & Sand Sports', 'nike', AR],
  ['Dubizzle', null, RP], ['Geekay Games', null, AR],
  // Germany
  ['MediaMarkt', 'samsung', AR], ['Media Markt', 'samsung', AR], ['Saturn', 'samsung', AR], ['OTTO', null, AR], ['Cyberport', 'apple', AR],
  ['notebooksbilliger.de', 'asus', AR], ['Alternate', 'asus', AR], ['Mindfactory', 'asus', AR], ['Euronics', null, AR], ['Zalando', 'nike', AR],
  ['ABOUT YOU', null, AR], ['Kaufland', null, MU], ['Amazon.de', 'sony', MU], ['eBay Kleinanzeigen', null, RP], ['refurbed', 'apple', RP], ['rebuy', 'apple', RP],
  ['SNIPES', 'nike', AR], ['Overkill', 'nike', AR], ['Bauhaus', null, AR],
  // Marketplace sub-sellers
  ['eBay - star-electronics_de', 'samsung', MU], ['Walmart - HotDeals', 'samsung', MU], ['Amazon.com - Seller', 'apple', MU], ['Best Buy - Seller', 'apple', null],
  ['Croma - HotDeals', 'samsung', null], ['Samsung - Official Store', 'samsung', null], ['Nike - Official', 'nike', null],
  // Cross-border and wholesale
  ['AliExpress', 'converse', MT], ['Temu', 'converse', MT], ['DHgate', null, MT], ['Banggood', null, MT], ['SHEIN', null, MT], ['Alibaba.com', null, MT],
  ['1688.com', null, MT], ['IndiaMART', null, MT],
  // Brand-owned stores (name equals the brand, nothing else)
  ['Samsung India', 'samsung', BO], ['Samsung', 'samsung', BO], ['Nike', 'nike', BO], ['Nike.com', 'nike', BO], ['Levi Strauss India', 'levi', BO],
  ['Levi Strauss & Co.', "Levi's", BO], ['Apple', 'apple', BO], ['HP India', 'hp', BO], ['Dell', 'dell', BO], ['Sony Electronics', 'sony', BO], ['Adidas', 'adidas', BO],
  // Resellers using a brand word or a trust word: never upgraded
  ['Samsung Accessories Hub', 'samsung', null], ['Official Nike Deals 24', 'nike', null], ['Samsung Deals Hub', 'samsung', null], ['Nike Official', 'nike', null],
  ['Nike Official Store', 'nike', null], ['Nike Store', 'nike', null], ['Authorised Samsung Reseller', 'samsung', null], ['Genuine Apple Store', 'apple', null],
  ['Apple Authorised Reseller', 'apple', null], ['Samsung Official', 'samsung', null], ['Sony Store', 'sony', null], ['Adidas Outlet', 'adidas', null],
  ['Samsung Official Store - Amazon', 'samsung', null],
  // Lookalikes and spoofs of known sellers
  ['Croma Official', 'samsung', null], ['Authorised Croma Store', 'samsung', null], ['Croma Deals Hub', 'samsung', null], ['Cromaa', 'samsung', null],
  ['Amaz0n.in', 'samsung', null], ['Flipkart Official Store', 'samsung', null], ['Fllpkart', 'samsung', null], ['Amazon Seller Hub', 'samsung', null],
  ['Amazon Official', 'samsung', null], ['Walmart Deals 24', 'samsung', null], ['Best Buy Outlet', 'apple', null], ['eBay Store', null, null],
  ['Аmazon', null, null], ['Reliance Digital Outlet', 'samsung', null], ['Goat Farm Supplies', 'nike', null], ['Cashify Official Store', 'apple', null],
  ['Flight Club Tickets', 'nike', null], ['Genuine Reliance Digital', 'samsung', null],
  // Plain unknown names
  ['Random Deals 77', 'samsung', null], ['Gadget Galaxy', 'samsung', null], ['Mobile Mart Delhi', 'apple', null], ['TechZone', null, null], ['Super Savers FZE', null, null],
  ['Digital Bazaar', null, null], ['XYZ Electronics LLC', null, null], ['Hot Deals Online', null, null], ['Shop', null, null], ['', null, null], ['   ', 'nike', null],
];

for (const [name, brand, want] of CASES) {
  test(`classify "${name}" (brand ${brand}) -> ${want}`, () => {
    const r = classifyRetailer(name, brand);
    assert.equal(r.sellerType, want);
    assert.equal(r.inferred, want !== null, 'inferred flag follows the classification');
    if (want === null) assert.equal(r.buyerProtection, null);
  });
}

test('at least 80 shop-name cases are covered', () => assert.ok(CASES.length >= 80, String(CASES.length)));

test('null and undefined names, and odd brands, do not throw', () => {
  for (const n of [null, undefined, 42, {}]) assert.equal(classifyRetailer(n, 'nike').sellerType, null);
  for (const b of ['(', 'a+b*', '[x', '\\', null, undefined, '']) assert.equal(classifyRetailer('Croma', b).sellerType, AR);
});

test('price-comparison and deal sites are excluded, not classified as sellers', () => {
  for (const n of ['Desidime', '91mobiles', 'Smartprix', 'MySmartPrice', 'idealo', 'Idealo.de', 'PriceSpy', 'Geizhals', 'Check24', 'billiger.de', 'Pricena', 'hotukdeals', 'mydealz', 'Slickdeals', 'Google Shopping', 'Lyst']) {
    assert.ok(AGGREGATORS.test(n), n);
    const r = classifyRetailer(n, 'samsung');
    assert.equal(r.sellerType, null, n); assert.equal(r.excluded, true, n); assert.equal(r.inferred, false, n);
  }
  assert.equal(AGGREGATORS.test('notebooksbilliger.de'), false);
});

test('spoof words appended to any known name never keep or raise the classification', () => {
  for (const e of RETAILER_TABLE) for (const n of e.names) for (const w of ['Official', 'Authorised', 'Authorized', 'Genuine', 'Store', 'Official Store']) {
    assert.equal(classifyRetailer(`${n} ${w}`, 'samsung').sellerType, null, `${n} ${w}`);
    assert.equal(classifyRetailer(`${w} ${n}`, 'samsung').sellerType, null, `${w} ${n}`);
  }
});

test('lookalikes and trust words are flagged with a reason, still unknown', () => {
  const a = classifyRetailer('Croma Official', 'samsung'); assert.ok(a.spoofSignals.includes('trust-claim word')); assert.match(a.note, /not upgraded/);
  assert.ok(classifyRetailer('Cromaa').spoofSignals.includes('lookalike'));
  assert.ok(classifyRetailer('Аmazon').spoofSignals.includes('mixed-script'));
  assert.equal(classifyRetailer('Samsung Accessories Hub', 'samsung').lookalikeOf, 'samsung');
  assert.deepEqual(classifyRetailer('Random Deals 77', 'samsung').spoofSignals, []);
});

test('every table name classifies, in range, with inferred true and no policy wording', () => {
  assert.match(LAST_REVIEWED, /^\d{4}-\d{2}-\d{2}$/);
  const KINDS = ['marketplace', 'retailer', 'cross_border', 'wholesale', 'resale', 'refurb'], POLICY = /(\d+\s*-?\s*days?|refund|warranty|guarantee|money.back|returns?\b)/i;
  for (const e of RETAILER_TABLE) {
    assert.ok(KINDS.includes(e.kind), e.kind); assert.ok(e.countries.length && e.countries.every((c) => ['IN', 'US', 'GB', 'AE', 'DE'].includes(c)));
    for (const n of e.names) {
      const r = classifyRetailer(n);
      assert.ok(r.sellerType, n); assert.equal(r.inferred, true, n); assert.ok(r.note, n); assert.ok(!POLICY.test(r.note), `${n}: ${r.note}`);
      assert.equal(r.returnDays, undefined); assert.equal(r.warrantyValidInDest, undefined);
    }
  }
});

test('result carries the review date and the shipsFrom hint only for cross-border and wholesale', () => {
  assert.equal(classifyRetailer('Croma').reviewed, LAST_REVIEWED);
  assert.equal(classifyRetailer('Temu').shipsFrom, 'CN'); assert.equal(classifyRetailer('Croma').shipsFrom, undefined);
  assert.equal(classifyRetailer('StockX').authenticity, "Platform's own claim. Not verified by Landed.");
  assert.match(classifyRetailer('eBay - star-electronics_de').note, /Third-party seller/);
});
