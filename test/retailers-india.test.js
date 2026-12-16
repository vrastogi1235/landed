import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyRetailer, RETAILER_TABLE, LAST_REVIEWED } from '../lib/retailers.js';
import { assessListing } from '../lib/listing-quality.js';
import { scoreTrust } from '../lib/trust.js';
import { compareOffers } from '../lib/compare.js';
import { finalizeForDest } from '../lib/live.js';
import { compareLive } from './fixtures/harness.js';
import { IPHONE17_IN, S25_IN_EXTRA } from './fixtures/serp-listings.js';

// India shop labels from the owner's live "iPhone 17" test and the 2026-12-16 review (docs/RETAILER-KNOWLEDGE.md).
const AR = 'authorised_retailer', MU = 'marketplace_unverified', MT = 'marketplace_third_party', RP = 'resale_platform', BO = 'brand_official';

const CASES = [
  // Apple Premium Partners / Premium Resellers, as their own sites and Google labels write them
  ['Imagine Apple Premium Reseller', 'apple', AR], ['imagineonline.store', 'apple', AR], ['Imagine Online Store', 'apple', AR], ['Imagine', 'apple', AR],
  ['Maple Store', 'apple', AR], ['maplestore.in', 'apple', AR], ['Maple - Apple Premium Reseller', 'apple', AR], ['Maple Apple Premium Reseller', 'apple', AR],
  ['Unicorn', 'apple', AR], ['Unicorn Apple Premium Partner', 'apple', AR], ['Aptronix', 'apple', AR], ['iPlanet', 'apple', AR],
  // Large Indian electronics retailers (already known, re-checked) and the new ones
  ['Croma', 'apple', AR], ['Reliance Digital', 'apple', AR], ['Vijay Sales', 'apple', AR], ['Poorvika Mobiles', 'samsung', AR], ['Poorvika', 'samsung', AR],
  ['Sangeetha Mobiles', 'samsung', AR], ['Girias', 'samsung', AR], ['Bajaj Electronics', 'samsung', AR], ['Aditya Vision', 'samsung', AR], ['adityavision.in', 'samsung', AR],
  ['Lenskart', null, AR], ['Lenskart.com', null, AR],
  // Quick commerce and grocery: marketplaces, the cautious type
  ['Zepto', 'apple', MU], ['zepto.com', 'apple', MU], ['Blinkit', 'apple', MU], ['blinkit.com', 'apple', MU], ['Swiggy Instamart', 'apple', MU], ['Instamart', 'apple', MU],
  ['BigBasket', null, MU], ['bigbasket.com', null, MU], ['JioMart', null, MU],
  // Marketplaces
  ['Amazon.in', 'apple', MU], ['Amazon India', 'apple', MU], ['Flipkart', 'google', MU], ['Tata CLiQ', 'apple', MU], ['Meesho', null, MU], ['Snapdeal', null, MU],
  ['Myntra', null, MU], ['Ajio', null, MU],
  // Fashion, home and lifestyle retailers already in the table
  ['Nykaa', null, AR], ['Pepperfry', null, AR], ['Urban Ladder', null, AR], ['Decathlon India', null, AR], ['Shoppers Stop', null, AR], ['Lifestyle', null, AR],
  ['Westside', null, AR], ['Pantaloons', null, AR],
  // Refurbished and resale
  ['Cashify', 'apple', RP], ['Budli', 'apple', RP], ['budli.in', 'apple', RP], ['Yaantra', 'apple', RP],
  // Cross-border reseller
  ['desertcart.in', 'apple', MT], ['Desertcart', 'apple', MT], ['Desertcart India', 'apple', MT],
  // Brand-owned stores: only when the name equals the brand
  ['Apple', 'apple', BO], ['Apple India', 'apple', BO], ['Samsung India', 'samsung', BO], ['OnePlus', 'oneplus', BO], ['OnePlus India', 'oneplus', BO],
  ['Xiaomi India', 'xiaomi', BO], ['Sony India', 'sony', BO], ['Dell India', 'dell', BO], ['HP India', 'hp', BO], ['Lenovo India', 'lenovo', BO], ['Asus India', 'asus', BO],
  // Could not verify: stays unknown
  ['BytePe', 'apple', null], ['bytepe.com', 'apple', null], ['Circle HQ', 'apple', null], ['Circle', 'apple', null],
  // Spoofs and lookalikes of the new names
  ['Imagine-Apple-Premium-Reseller-Deals.com', 'apple', null], ['Imagine Apple Premium Reseller Official', 'apple', null], ['Official Imagine Apple Premium Reseller', 'apple', null],
  ['Imagine Apple Premium Reseller Deals', 'apple', null], ['Imagine Store', 'apple', null], ['Maple Store Official', 'apple', null], ['Maple', 'apple', null],
  ['Maple Store Deals Hub', 'apple', null], ['Unicorn Apple Premium Partner Store', 'apple', null], ['Apple Premium Reseller', 'apple', null],
  ['Apple Authorised Reseller India', 'apple', null], ['Authorised Apple Premium Reseller', 'apple', null], ['Zeptoo', 'apple', null], ['Zepto Official', 'apple', null],
  ['Blinklt', 'apple', null], ['Blinkit Deals', 'apple', null], ['Instamart Store', 'apple', null], ['Desertcart Official', 'apple', null], ['Lenskart Outlet', null, null],
  ['Aditya Vision Deals', 'samsung', null], ['Budli Genuine', 'apple', null], ['Apple Store India', 'apple', null], ['Croma Apple Premium Reseller', 'apple', null],
];

for (const [name, brand, want] of CASES) {
  test(`India: classify "${name}" (brand ${brand}) -> ${want}`, () => {
    const r = classifyRetailer(name, brand);
    assert.equal(r.sellerType, want);
    assert.equal(r.inferred, want !== null);
    if (want === null) assert.equal(r.buyerProtection, null);
  });
}

test('at least 80 India shop-name cases', () => assert.ok(CASES.length >= 80, String(CASES.length)));

test('every entry added in this review has an official source URL and the date it was read', () => {
  const added = RETAILER_TABLE.filter((e) => e.source || e.read);
  assert.ok(added.length >= 12, String(added.length));
  for (const e of added) {
    assert.match(e.source, /^https:\/\//, e.names[0]);
    assert.match(e.read, /^\d{4}-\d{2}-\d{2}$/, e.names[0]);
    assert.ok(e.read <= LAST_REVIEWED, e.names[0]);
  }
});

test('unverified names from the owner list are not in the table', () => {
  const all = new Set(RETAILER_TABLE.flatMap((e) => e.names));
  for (const n of ['bytepe', 'circle hq', 'circle', 'maple', 'apple', 'apple india', 'apple premium reseller']) assert.ok(!all.has(n), n);
});

test('desertcart is a cross-border reseller shipped from the UAE, not China and not authorised', () => {
  const r = classifyRetailer('desertcart.in', 'apple');
  assert.equal(r.platformKind, 'cross_border'); assert.equal(r.shipsFrom, 'AE'); assert.match(r.note, /not a brand-authorised seller/);
  assert.doesNotMatch(r.note, /China/);
  assert.equal(classifyRetailer('Temu').shipsFrom, 'CN', 'other cross-border rows keep CN');
});

test('the lookalike web-address name is hidden, never matched to Imagine', () => {
  const offer = { source: 'live', title: 'Apple iPhone 17 256GB', retailerName: 'Imagine-Apple-Premium-Reseller-Deals.com', url: 'https://x.example/p/1', sellerType: null };
  const q = assessListing(offer, { brand: 'apple' });
  assert.equal(q.hide, true); assert.equal(q.reason, 'lookalike-domain');
  assert.notEqual(classifyRetailer(offer.retailerName, 'apple').sellerType, AR);
});

// ---- trust numbers: a domestic authorised retailer with unknown return, protection and rating data
const live = (name, price, country = 'IN') => finalizeForDest({ title: 'Apple iPhone 17 256GB', retailerName: name, url: 'https://shop.example/p', country, price, currency: 'INR',
  shipping: 0, ...(() => { const c = classifyRetailer(name, 'apple'); return { sellerType: c.sellerType, sellerInferred: c.inferred, buyerProtection: c.buyerProtection, shipsFrom: c.shipsFrom || null }; })(),
  returnDays: null, warrantyValidInDest: null, shipsToDest: null, rating: null, source: 'live' }, 'IN');

test('domestic authorised retailer: 55% of the checklist known, score 100, trusted', () => {
  const t = scoreTrust(live('Imagine Apple Premium Reseller', 82900), { imported: false });
  assert.equal(t.coverage, 55); assert.equal(t.score, 100); assert.equal(t.verdict, 'trusted');
  for (const id of ['returns', 'protection', 'rating']) assert.equal(t.reasons.find((r) => r.id === id).status, 'unknown', id);
});

test('without the local-warranty inference the same seller is only 35% known and stays unverified (unknown is never counted as known)', () => {
  const t = scoreTrust({ ...live('Croma', 81490), warrantyValidInDest: null }, { imported: false });
  assert.equal(t.coverage, 35); assert.equal(t.verdict, 'unverified');
});

test('an unverified shop has 5% coverage and is unverified', () => {
  const t = scoreTrust(live('BytePe', 79900), { imported: false });
  assert.equal(t.coverage, 5); assert.equal(t.verdict, 'unverified');
});

test('desertcart is treated as an import from the UAE: warranty unknown, unverified on trust', () => {
  const o = live('desertcart.in', 70000);
  assert.equal(o.country, 'AE'); assert.equal(o.warrantyValidInDest, null);
  const t = scoreTrust(o, { imported: true });
  assert.equal(t.coverage, 35); assert.equal(t.verdict, 'unverified');
});

test('desertcart cannot beat a domestic authorised seller even when far cheaper', () => {
  const R = { USD: 1, INR: 85, AED: 3.6725 };
  const c = compareOffers([live('Croma', 81490), live('desertcart.in', 60000), live('Maple Store', 82900), live('Vijay Sales', 81990)], 'IN', R);
  assert.equal(c.winner.offer.retailerName, 'Croma');
  assert.ok(![c.winner, ...c.others].some((r) => r.offer.retailerName === 'desertcart.in'));
});

// ---- the owner's fixtures through the real router
const names = (rows) => (rows || []).map((r) => r.offer?.retailerName ?? r.retailerName);

test('iPhone 17 India: a verified authorised seller wins; unverified, cross-border and lookalike names do not', async () => {
  const r = await compareLive('iPhone 17 256GB', { in: IPHONE17_IN });
  assert.ok(r.winner, 'there is a winner');
  assert.equal(r.winner.trust.verdict, 'trusted');
  assert.ok(['authorised_retailer', 'brand_official'].includes(r.winner.offer.sellerType), r.winner.offer.sellerType);
  const ranked = names([r.winner, ...r.others]);
  for (const n of ['Imagine Apple Premium Reseller', 'Maple Store', 'Unicorn', 'Aptronix', 'iPlanet', 'Apple India', 'Zepto', 'Blinkit', 'Swiggy Instamart']) assert.ok(ranked.includes(n), n);
  for (const n of ['BytePe', 'Circle HQ', 'desertcart.in', 'Imagine-Apple-Premium-Reseller-Deals.com']) assert.ok(!ranked.includes(n), n);
  const held = r.held.filter((h) => ['BytePe', 'Circle HQ'].includes(h.offer.retailerName));
  assert.equal(held.length, 2); for (const h of held) { assert.equal(h.unverifiedShop, true); assert.equal(h.trust.verdict, 'unverified'); }
  assert.equal(r.quality.hiddenReasons['lookalike-domain'], 1);
});

test('S25 India with the owner names: verified seller wins, BytePe and desertcart are held', async () => {
  const r = await compareLive('Samsung Galaxy S25 256GB', { in: S25_IN_EXTRA });
  assert.equal(r.winner.trust.verdict, 'trusted');
  const ranked = names([r.winner, ...r.others]);
  assert.ok(ranked.includes('Aditya Vision')); assert.ok(ranked.includes('Zepto'));
  assert.ok(!ranked.includes('BytePe')); assert.ok(!ranked.includes('desertcart.in'));
  assert.ok(names(r.held).includes('BytePe')); assert.ok(names(r.held).includes('desertcart.in'));
});

test('the real web addresses of the added shops are not hidden as lookalikes or suspicious links', () => {
  const L = [['Imagine Apple Premium Reseller', 'https://www.imagineonline.store/products/iphone-17'], ['imagineonline.store', 'https://www.imagineonline.store/p/1'],
    ['Unicorn Apple Premium Partner', 'https://shop.unicornstore.in/products/iphone-17'], ['Maple Store', 'https://www.maplestore.in/products/iphone-17'], ['maplestore.in', 'https://www.maplestore.in/p/1'],
    ['Aptronix', 'https://aptronixindia.com/products/iphone-17'], ['iPlanet', 'https://www.iplanet.one/products/iphone-17'], ['Zepto', 'https://www.zeptonow.com/pn/iphone-17/pvid/1'],
    ['Zepto', 'https://www.zepto.com/pn/iphone-17/pvid/1'], ['Blinkit', 'https://blinkit.com/prn/iphone-17/prid/1'], ['Swiggy Instamart', 'https://www.swiggy.com/instamart/item/1'],
    ['BigBasket', 'https://www.bigbasket.com/pd/1/'], ['bigbasket.com', 'https://www.bigbasket.com/pd/1/'], ['desertcart.in', 'https://www.desertcart.in/products/1-apple-iphone-17'],
    ['Budli', 'https://buy.budli.in/products/iphone-17'], ['Yaantra', 'https://www.yaantra.com/iphone-17'], ['Aditya Vision', 'https://www.adityavision.in/iphone-17'], ['Lenskart', 'https://www.lenskart.com/p/1.html']];
  for (const [n, url] of L) {
    const q = assessListing({ source: 'live', title: 'Apple iPhone 17 256GB', retailerName: n, url, sellerType: classifyRetailer(n, 'apple').sellerType }, { brand: 'apple' });
    assert.equal(q.hide, false, `${n} ${url} ${q.reason}`); assert.ok(!q.unverified, n);
  }
});

test('quick-commerce rows leave buyer protection unknown (no terms were read); older marketplaces keep the inferred value', () => {
  for (const n of ['Zepto', 'Blinkit', 'Swiggy Instamart', 'BigBasket']) {
    assert.equal(classifyRetailer(n).buyerProtection, null, n);
    const t = scoreTrust(live(n, 82900), { imported: false });
    assert.equal(t.reasons.find((r) => r.id === 'protection').status, 'unknown', n); assert.equal(t.coverage, 55, n); assert.equal(t.verdict, 'trusted', n);
  }
  assert.equal(classifyRetailer('Flipkart').buyerProtection, true);
});

test('Maple pre-owned or open-box listings never reach the new-product winner or others', async () => {
  const rows = [['Apple iPhone 17 256GB Black', 82900, 'Croma'], ['Apple iPhone 17 256GB Black', 82900, 'Vijay Sales'], ['Apple iPhone 17 256GB Black', 82900, 'Reliance Digital'],
    ['Apple iPhone 17 256GB Black Pre-Owned', 69900, 'Maple Store'], ['Apple iPhone 17 256GB Black Open Box', 74900, 'Maple Store']];
  const r = await compareLive('iPhone 17 256GB', { in: rows });
  assert.ok(r.winner);
  for (const x of [r.winner, ...r.others]) assert.doesNotMatch(x.offer.title, /pre-owned|open box/i);
});

import { classifyRetailer as classifyDuty } from '../lib/retailers.js';
import { landedCost as landedDuty } from '../lib/landed.js';
test('desertcart: its own prices already include import duty, so Landed does not add duty or tax on top', () => {
  const c = classifyDuty('desertcart'); assert.equal(c.dutiesIncluded, true);
  assert.notEqual(classifyDuty('Croma').dutiesIncluded, true);
  const lc = landedDuty({ price: 78900, currency: 'INR', shipping: 0, country: 'AE', dutiesIncluded: true }, 'IN', { USD: 1, INR: 85, EUR: 0.92, GBP: 0.78, AED: 3.6725 });
  assert.equal(lc.total, 78900); // not about 1,03,343
});
