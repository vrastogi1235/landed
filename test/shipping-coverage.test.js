// Shipping coverage table (lib/shipping-coverage.js) and the delivery rule in lib/compare.js. No network.
// FIXTURES: every listing, price and link below is made up. Nothing here is a real listing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shipCoverage, coverageTable, COVERAGE, DESTS, LAST_REVIEWED, forwarderNote } from '../lib/shipping-coverage.js';
import { compareOffers } from '../lib/compare.js';
import { compareLive } from './fixtures/harness.js';

const at = (retailerName, country) => ({ retailerName, country });
const R = { USD: 1, INR: 85, EUR: 0.92, GBP: 0.78, AED: 3.6725 };

// ---------------------------------------------------------------- verified "home country only" shops
const HOME_ONLY = [['Walmart', 'US'], ['Walmart.com', 'US'], ['Target', 'US'], ['Best Buy', 'US'], ['Costco', 'US'], ['Kohl\'s', 'US'], ['Apple', 'US'], ['Apple', 'AE'], ['Flipkart', 'IN'], ['Argos', 'GB'], ['noon', 'AE']];
for (const [shop, origin] of HOME_ONLY) for (const dest of DESTS.filter((d) => d !== origin)) {
  test(`${shop} (${origin}) does not deliver to ${dest}`, () => {
    const c = shipCoverage(at(shop, origin), dest);
    assert.equal(c.value, 'no'); assert.equal(c.verified, true); assert.match(c.source, /^https:\/\//);
  });
}

test('domestic is always fine and never consults the table', () => {
  for (const [shop, origin] of [...HOME_ONLY, ['Some Unknown Shop', 'IN'], ['eBay', 'US']]) {
    const c = shipCoverage(at(shop, origin), origin);
    assert.equal(c.value, 'yes'); assert.equal(c.domestic, true);
  }
});

test('eBay is partial (seller-dependent) from every eBay country, including "eBay - shopname" sub-sellers', () => {
  for (const o of ['US', 'GB', 'DE']) for (const d of DESTS.filter((x) => x !== o)) assert.equal(shipCoverage(at('eBay', o), d).value, 'partial', `${o}->${d}`);
  assert.equal(shipCoverage(at('eBay - gadgetworld', 'US'), 'IN').value, 'partial');
});

test('a Walmart marketplace seller follows Walmart delivery: no for India', () => {
  assert.equal(shipCoverage(at('Walmart - HotDeals', 'US'), 'IN').value, 'no');
});

test('partial values: B&H and Newegg to India, Amazon.com to India', () => {
  assert.equal(shipCoverage(at('B&H Photo', 'US'), 'IN').value, 'partial');
  assert.equal(shipCoverage(at('Newegg', 'US'), 'IN').value, 'partial');
  assert.equal(shipCoverage(at('Amazon.com', 'US'), 'IN').value, 'partial');
});

test('an unverified "no" is never acted on: it reads as unknown', () => {
  for (const [s, o] of [['Home Depot', 'US'], ['Lowe\'s', 'US'], ['Currys', 'GB']]) assert.equal(shipCoverage(at(s, o), 'IN').value, 'unknown');
});

test('unknown retailers and unknown origins are unknown, never guessed', () => {
  assert.equal(shipCoverage(at('Micro Center', 'US'), 'IN').value, 'unknown');
  assert.equal(shipCoverage(at('Walmart', 'CN'), 'IN').value, 'unknown'); // the table is keyed by origin too
  assert.equal(shipCoverage(at('AliExpress', 'CN'), 'IN').value, 'unknown');
  assert.equal(shipCoverage(at('Temu', 'CN'), 'IN').value, 'unknown');
  assert.equal(shipCoverage(at('Amazon.in', 'IN'), 'GB').value, 'unknown');
});

test('the table is well formed: dated, sourced, valid values, and covers the known retailers', () => {
  assert.match(LAST_REVIEWED, /^\d{4}-\d\d-\d\d$/);
  for (const r of COVERAGE) { assert.ok(r.source && r.checked, r.names[0]); assert.equal(typeof r.verified, 'boolean'); for (const d of DESTS) assert.ok(['yes', 'no', 'partial', 'unknown'].includes(r.ships[d])); }
  const t = coverageTable();
  assert.ok(t.length >= 60, String(t.length));
  assert.ok(t.filter((r) => r.verified).length >= 10);
  assert.ok(t.every((r) => r.verified || !Object.entries(r.ships).some(([d, v]) => d !== r.origin && v === 'yes')), 'no unverified cross-border yes');
});

test('the forwarder note says where the shop delivers and how to get it here', () => {
  assert.equal(forwarderNote(shipCoverage(at('Best Buy', 'US'), 'IN'), 'IN'), 'This shop only delivers within the United States. To get it to India you would send it to a parcel forwarder first.');
  assert.match(forwarderNote(shipCoverage(at('Walmart', 'US'), 'IN'), 'IN'), /United States \(and Mexico\)/);
  assert.doesNotMatch(forwarderNote(shipCoverage(at('Walmart', 'US'), 'GB'), 'GB'), /\u2014/);
});

// ---------------------------------------------------------------- the rule in compareOffers
const imp = (id, retailerName, price, o = {}) => ({ id, retailerName, url: `https://${id}.example/p`, country: 'US', currency: 'USD', price, shipping: 0, shippingKnown: true, sellerType: 'authorised_retailer', returnDays: 30, warrantyValidInDest: true, buyerProtection: true, rating: null, shipsToDest: null, source: 'live', ...o });
const local = (id, price) => ({ id, retailerName: 'Croma', url: `https://${id}.example/p`, country: 'IN', currency: 'INR', price, shipping: 0, shippingKnown: true, sellerType: 'authorised_retailer', returnDays: 30, warrantyValidInDest: true, buyerProtection: true, rating: null, shipsToDest: true, source: 'live' });

for (const shop of ['Walmart', 'Best Buy', 'Target', 'Costco', 'Kohl\'s', 'Apple']) {
  test(`${shop} is never ranked, held or the winner for India, even with every other box ticked`, () => {
    const r = compareOffers([imp('x', shop, 100, { shipsToDest: true }), local('c', 40000)], 'IN', R);
    const all = [r.winner, ...r.others, ...r.held].filter(Boolean);
    assert.ok(!all.some((x) => x.offer.retailerName === shop));
    assert.equal(r.quality.forwarderOnly, 1); assert.equal(r.winner.offer.id, 'c');
  });
}

test('forwarder lane: shown when cheaper than the best direct option, without a landed total; hidden when not useful but counted', () => {
  const cheap = compareOffers([imp('w', 'Walmart', 100), local('c', 40000)], 'IN', R);
  assert.equal(cheap.forwarderOnly.length, 1); const f = cheap.forwarderOnly[0];
  assert.equal(f.landed, undefined); assert.equal(f.price, 100); assert.equal(f.currency, 'USD'); assert.equal(f.forwarderUrl, '/ship-to-me.html');
  assert.match(f.note, /only delivers within the United States \(and Mexico\)\. To get it to India/); assert.match(f.feesNote, /forwarder fees/);
  const dear = compareOffers([imp('w', 'Walmart', 1000), local('c', 40000)], 'IN', R);
  assert.equal(dear.forwarderOnly.length, 0); assert.equal(dear.quality.forwarderOnly, 1);
  const forced = compareOffers([imp('w', 'Walmart', 1000), local('c', 40000)], 'IN', R, { env: { FORWARDER_LANE: '1' } });
  assert.equal(forced.forwarderOnly.length, 1);
});

test('partial and unknown imports stay held, labelled "Delivery to you not confirmed", never counted as available', () => {
  const r = compareOffers([imp('e', 'eBay', 100), imp('m', 'Micro Center', 110), local('c', 40000)], 'IN', R);
  assert.equal(r.winner.offer.id, 'c'); assert.equal(r.others.length, 0);
  for (const h of r.held) { assert.equal(h.deliveryConfirmed, false); assert.match(h.heldReason, /^Delivery to you not confirmed/); }
  assert.match(r.held.find((h) => h.offer.id === 'e').heldReason, /only for some items or sellers/);
  assert.equal(r.quality.unconfirmedDelivery, 2);
});

test('end to end (India): Walmart, Best Buy and Target from the US search are never ranked, held or crowned', async () => {
  const gl = { in: [['Sony WH-1000XM5 Wireless Headphones Black', 29990, 'Croma']], us: [['Sony WH-1000XM5 Wireless Headphones Black', 248, 'Walmart'], ['Sony WH-1000XM5 Wireless Headphones Black', 279, 'Best Buy'], ['Sony WH-1000XM5 Wireless Headphones Black', 299, 'Target'], ['Sony WH-1000XM5 Wireless Headphones Black', 289, 'eBay']] };
  const j = await compareLive('Sony WH-1000XM5', gl);
  const shown = [j.winner, ...j.others, ...j.held].filter(Boolean).map((r) => r.offer.retailerName);
  for (const s of ['Walmart', 'Best Buy', 'Target']) assert.ok(!shown.includes(s), s);
  assert.equal(j.winner.offer.retailerName, 'Croma'); assert.equal(j.quality.forwarderOnly, 3);
  assert.ok(j.held.find((r) => r.offer.retailerName === 'eBay').deliveryConfirmed === false);
  assert.ok(j.forwarderOnly.every((r) => r.forwarderUrl === '/ship-to-me.html' && !r.landed && !r.trust));
});

test('end to end (US buyer): Walmart is domestic and can win', async () => {
  const j = await compareLive('Sony WH-1000XM5', { us: [['Sony WH-1000XM5 Wireless Headphones Black', 248, 'Walmart'], ['Sony WH-1000XM5 Wireless Headphones Black', 279, 'Best Buy']] }, { dest: 'US' });
  assert.equal(j.winner.offer.retailerName, 'Walmart'); assert.equal(j.quality.forwarderOnly, 0);
});

test('signed-out visitors never get the forwarder lane or hidden listings', async () => {
  const j = await compareLive('Sony WH-1000XM5', { in: [['Sony WH-1000XM5 Wireless Headphones Black', 29990, 'Croma']], us: [['Sony WH-1000XM5 Wireless Headphones Black', 248, 'Walmart']] }, { signedIn: false });
  assert.deepEqual(j.forwarderOnly, []); assert.deepEqual(j.hidden, []); assert.equal(j.locked.forwarderOnly, 1);
});
