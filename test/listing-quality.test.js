// Listing quality (lib/listing-quality.js): fake shops, look-alike links, replica and wrong-item titles, price outliers,
// stock from search text and from the seller page, and the invariants on what may reach winner and others. No network.
// FIXTURES: every shop, listing, price and link below is made up. Nothing here is a real listing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stockFromText, stockFromHtml, urlProblems, assessListing, titleProblem, splitHost } from '../lib/listing-quality.js';
import { compareOffers } from '../lib/compare.js';
import { applyLinkResults, checkLink, linkCache } from '../lib/linkcheck.js';
import { parseSerp, resolveDirect } from '../lib/live.js';
import { route } from '../lib/router.js';
import { signToken } from '../lib/plans.js';
import { ENV, compareLive } from './fixtures/harness.js';
import { S25, SETS } from './fixtures/serp-listings.js';

// ---------------------------------------------------------------- stock text, many languages
const TEXT = [
  ['Out of stock', 'out'], ['Currently unavailable.', 'out'], ['SOLD OUT', 'out'], ['Temporarily out of stock', 'out'], ['Temporarily unavailable', 'out'], ['This item is no longer available', 'out'],
  ['Nicht auf Lager', 'out'], ['Derzeit nicht verfügbar', 'out'], ['Ausverkauft', 'out'], ['स्टॉक में नहीं है', 'out'], ['आउट ऑफ स्टॉक', 'out'], ['غير متوفر حاليا', 'out'], ['نفدت الكمية', 'out'],
  ['Pre-order now', 'preorder'], ['Preorder', 'preorder'], ['Backorder: ships in 3 weeks', 'preorder'], ['Back order', 'preorder'], ['Jetzt vorbestellen', 'preorder'], ['प्री-ऑर्डर करें', 'preorder'], ['طلب مسبق', 'preorder'],
  ['In stock', 'in'], ['Only 3 left in stock', 'in'], ['Auf Lager', 'in'], ['متوفر', 'in'], ['स्टॉक में', 'in'],
  ['Free delivery', 'unknown'], ['Delivery not available to your area', 'unknown'], ['', 'unknown'],
];
for (const [t, want] of TEXT) test(`stock text "${t}" is ${want}`, () => assert.equal(stockFromText(t), want));
test('stock text: no text at all is unknown, never in stock; arrays and missing fields are fine', () => {
  assert.equal(stockFromText(), 'unknown'); assert.equal(stockFromText(undefined, null, []), 'unknown');
  assert.equal(stockFromText(['Free delivery', 'Sold out']), 'out');
});

// ---------------------------------------------------------------- stock from the seller page
const ld = (o) => `<html><head><script type="application/ld+json">${typeof o === 'string' ? o : JSON.stringify(o)}</script></head><body>x</body></html>`;
const PAGES = [
  ['JSON-LD https schema OutOfStock', ld({ '@type': 'Product', offers: { '@type': 'Offer', availability: 'https://schema.org/OutOfStock' } }), 'out'],
  ['JSON-LD http schema InStock', ld({ '@type': 'Product', offers: { availability: 'http://schema.org/InStock' } }), 'in'],
  ['JSON-LD bare SoldOut', ld({ offers: [{ availability: 'SoldOut' }] }), 'out'],
  ['JSON-LD Discontinued', ld({ offers: { availability: 'https://schema.org/Discontinued' } }), 'out'],
  ['JSON-LD PreOrder', ld({ offers: { availability: 'https://schema.org/PreOrder' } }), 'preorder'],
  ['JSON-LD BackOrder', ld({ offers: { availability: 'https://schema.org/BackOrder' } }), 'preorder'],
  ['JSON-LD LimitedAvailability', ld({ offers: { availability: 'https://schema.org/LimitedAvailability' } }), 'in'],
  ['JSON-LD availability as an object', ld({ offers: { availability: { '@id': 'https://schema.org/OutOfStock' } } }), 'out'],
  ['JSON-LD inside @graph', ld({ '@graph': [{ '@type': 'WebPage' }, { '@type': 'Product', offers: { availability: 'InStock' } }] }), 'in'],
  ['JSON-LD offers that disagree (another size in stock)', ld({ offers: [{ availability: 'InStock' }, { availability: 'OutOfStock' }] }), 'unknown'],
  ['malformed JSON-LD still read for its availability', ld('{ "@type": "Product", "offers": { "availability": "https://schema.org/OutOfStock", } ,,'), 'out'],
  ['malformed JSON-LD with nothing usable', ld('{ not json at all'), 'unknown'],
  ['og:availability instock', '<meta property="og:availability" content="instock">', 'in'],
  ['product:availability out of stock', '<meta property="product:availability" content="out of stock" />', 'out'],
  ['og:availability preorder', '<meta content="preorder" property="og:availability">', 'preorder'],
  ['visible availability box (Amazon style)', '<div id="availability" class="a-section"><span class="a-color-price">Currently unavailable.</span></div>', 'out'],
  ['visible stock-status box in German', '<p class="stock-status">Auf Lager</p>', 'in'],
  ['"sold out" elsewhere on the page says nothing', '<div class="related">Sold out</div><p>Galaxy S25</p>', 'unknown'],
  ['no availability anywhere', '<html><title>Galaxy S25</title><body>Buy now</body></html>', 'unknown'],
  ['empty body', '', 'unknown'],
];
for (const [name, html, want] of PAGES) test(`page stock: ${name} -> ${want}`, () => assert.equal(stockFromHtml(html), want));

test('link check with readStock makes one GET (not HEAD) and reads stock from that same page; default stays HEAD with no stock', async () => {
  const calls = [];
  const fetchFn = async (url, o) => { calls.push(o.method); return { status: 200, headers: {}, body: ld({ offers: { availability: 'https://schema.org/OutOfStock' } }) }; };
  const resolve = async () => [{ address: '93.184.216.34', family: 4 }];
  const r = await checkLink('https://shop.example.com/p/123', { fetchFn, resolve, readStock: true });
  assert.deepEqual([r.status, r.stock, calls], ['ok', 'out', ['GET']]);
  calls.length = 0;
  const h = await checkLink('https://shop.example.com/p/123', { fetchFn: async (u, o) => { calls.push(o.method); return { status: 200, headers: {} }; }, resolve });
  assert.deepEqual([h.status, h.stock, calls], ['ok', 'unknown', ['HEAD']]);
  const priv = await checkLink('https://shop.example.com/p/1', { fetchFn, resolve: async () => [{ address: '10.0.0.5', family: 4 }], readStock: true });
  assert.equal(priv.status, 'unknown'); assert.match(priv.reason, /private address/); // SSRF protection unchanged
});

// ---------------------------------------------------------------- web addresses
const BAD_URLS = [
  ['https://walmart-deals-in.com/p/1', 'lookalike-domain'], ['https://amazon.in.verify-offer.net/dp/B0X', 'lookalike-domain'], ['https://flipkart-sale.shop/item', 'lookalike-domain'],
  ['https://xn--mazon-3ve.com/dp/1', 'lookalike-domain'], ['https://www.xn--flpkart-n2a.com/p', 'lookalike-domain'], ['https://amazonoffers.com/item/2', 'lookalike-domain'], ['https://officialapple-store.com/iphone', 'lookalike-domain'],
  ['https://bit.ly/3abcd', 'suspicious-link'], ['https://tinyurl.com/xyz', 'suspicious-link'], ['https://93.184.216.34/p/1', 'suspicious-link'], ['https://best-phones.xyz/p/1', 'suspicious-link'], ['https://megasale.top/iphone', 'suspicious-link'],
  ['https://cheap-deals.example.com/amazon.in/dp/1', 'lookalike-domain'], ['https://deals.co.in/walmart/ip/1', 'lookalike-domain'],
];
for (const [u, want] of BAD_URLS) test(`suspicious address ${u} -> ${want}`, () => assert.ok(urlProblems(u, { brand: 'apple' }).some((p) => p.reason === want), JSON.stringify(urlProblems(u))));
const GOOD_URLS = ['https://www.amazon.in/dp/B0ABC', 'https://www.amazon.co.uk/dp/B0', 'https://www.flipkart.com/p/itm1', 'https://dl.flipkart.com/s/x', 'https://www.walmart.com/ip/123', 'https://www.bestbuy.com/site/x.p', 'https://www.croma.com/samsung-galaxy-s25/p/1', 'https://www.lifestylestores.com/in/en/p', 'https://www.net-a-porter.com/en-in/shop/product/1', 'https://www.samsung.com/in/smartphones/', 'https://croma.example/p/1', 'https://www.google.com/shopping/product/1'];
for (const u of GOOD_URLS) test(`ordinary address ${u} has no problems`, () => assert.deepEqual(urlProblems(u, { retailerName: '' }), []));
test('a listing that says Amazon.in but links elsewhere is a mismatch; the real domain is fine', () => {
  assert.ok(urlProblems('https://shop-deals.com/dp/1', { retailerName: 'Amazon.in' }).some((p) => /says Amazon\.in/.test(p.detail)));
  assert.deepEqual(urlProblems('https://www.amazon.in/dp/1', { retailerName: 'Amazon.in' }), []);
  assert.deepEqual(splitHost('shop.amazon.co.uk'), { reg: 'amazon.co.uk', sld: 'amazon', tld: 'uk', sub: ['shop'] });
});

// ---------------------------------------------------------------- seller authenticity and titles
const L = (o) => ({ title: 'Samsung Galaxy S25 256GB', retailerName: 'Croma', sellerType: 'authorised_retailer', url: 'https://www.croma.com/p/1', directLink: true, source: 'live', ...o });
test('known retailer, marketplace, marketplace sub-seller and brand store pass', () => {
  for (const o of [L({}), L({ retailerName: 'Amazon.in', sellerType: 'marketplace_unverified', url: 'https://www.amazon.in/dp/1' }), L({ retailerName: 'eBay - gadgetz', sellerType: 'marketplace_unverified', url: 'https://www.ebay.com/itm/1' }), L({ retailerName: 'Samsung', sellerType: 'brand_official', url: 'https://www.samsung.com/in/x' })]) assert.equal(assessListing(o, { brand: 'samsung' }).hide, false, o.retailerName);
});
test('unknown standalone shop is flagged unverified (shown held, not hidden); its sub-seller form with an unknown head too', () => {
  const q = assessListing(L({ retailerName: 'Mobile Bazaar Hub', sellerType: null, url: 'https://mobilebazaarhub.com/p' })); assert.deepEqual([q.hide, q.unverified], [false, true]);
  assert.equal(assessListing(L({ retailerName: 'ShopX - gadgetz', sellerType: null, url: 'https://shopx.com/p' })).unverified, true);
});
test('the brand\'s own domain counts as the brand store even under an odd shop name', () => {
  assert.equal(assessListing(L({ retailerName: 'Nothing Store', sellerType: null, url: 'https://in.nothing.tech/products/phone-3' }), { brand: 'nothing' }).hide, false);
});
test('shop names that are look-alike web addresses are hidden', () => {
  assert.equal(assessListing(L({ retailerName: 'walmart-deals-in.com', sellerType: null, url: 'https://www.google.com/shopping/1', directLink: false })).reason, 'lookalike-domain');
  assert.equal(assessListing(L({ retailerName: 'amazon.in.verify-offer.net', sellerType: null, url: 'https://www.google.com/x', directLink: false })).reason, 'lookalike-domain');
  assert.equal(assessListing(L({ retailerName: 'Amazon.in', sellerType: 'marketplace_unverified', url: 'https://amazon.in.verify-offer.net/dp/1' })).reason, 'lookalike-domain'); // a known name does not excuse a fake link
});
const REPLICA_TITLES = ['Apple iPhone 16 Replica 128GB', 'iPhone 16 First Copy', 'Nike Air Force 1 Master Copy', 'AAA Quality Rolex Submariner', 'Jordan 1 7A quality', 'Inspired by Dior Sauvage 100ml'];
for (const t of REPLICA_TITLES) test(`replica title is hidden: ${t}`, () => assert.equal(assessListing(L({ title: t })).reason, 'replica'));
test('replica word in the seller name is hidden; AAA batteries are not a replica', () => {
  assert.equal(assessListing(L({ retailerName: 'First Copy Store', sellerType: null })).reason, 'replica');
  assert.equal(titleProblem('Duracell AAA Batteries 8 Pack'), null); assert.equal(titleProblem('100% original, not fake'), null);
});
const WRONG = ['iPhone 16 Pro Max Empty Box Only', 'Galaxy S25 Box Only', 'iPhone 16 Dummy Display Phone', 'Galaxy S25 Display Model', 'iPhone 15 for parts not working', 'iPhone 16 iCloud Locked', 'Galaxy S25 Blacklisted', 'Pixel 9 Bad ESN', 'Skin for iPhone 16 Pro carbon'];
for (const t of WRONG) test(`wrong-item title is hidden: ${t}`, () => assert.equal(assessListing(L({ title: t })).reason, 'wrong-item'));
test('typed-in and demo offers are never hidden', () => {
  assert.equal(assessListing(L({ source: 'user', sellerType: null, retailerName: 'My Local Shop' })).hide, false);
  assert.equal(assessListing(L({ source: 'demo', title: 'Box only' })).hide, false);
});

// ---------------------------------------------------------------- prices, stock and counts inside compareOffers
const R = { USD: 1, INR: 85, EUR: 0.92, GBP: 0.78, AED: 3.6725 };
const off = (id, price, o = {}) => ({ id, title: 'Samsung Galaxy S25 256GB', retailerName: 'Shop ' + id, url: `https://${id}.example/p`, directLink: true, country: 'IN', currency: 'INR', price, shipping: 0, shippingKnown: true,
  sellerType: 'authorised_retailer', returnDays: 30, warrantyValidInDest: true, buyerProtection: true, rating: null, shipsToDest: true, source: 'live', ...o });
const counted = (r) => [r.winner, ...r.others, ...r.held].filter(Boolean).length + r.quality.hidden + r.quality.outOfStock + r.quality.forwarderOnly;

test('price outliers: below 40% of the model median is hidden, below 60% held, established sellers keep sale prices', () => {
  const base = [80000, 81000, 79000, 80500].map((p, i) => off('n' + i, p));
  const r = compareOffers([...base, off('scam', 25000, { sellerType: 'marketplace_unverified' }), off('low', 45000, { sellerType: 'marketplace_unverified' }), off('sale', 30000, { sellerType: 'brand_official' })], 'IN', R);
  assert.equal(r.quality.hiddenReasons['implausible-price'], 1); assert.ok(!JSON.stringify([r.winner, r.others, r.held]).includes('"id":"scam"'));
  assert.match(r.held.find((x) => x.offer.id === 'low').heldReason, /typical price/);
  assert.equal(r.winner.offer.id, 'sale'); assert.equal(counted(r), 7);
});
test('too few peers: no outlier call (fewer than 4 prices)', () => {
  const r = compareOffers([off('a', 80000), off('b', 81000), off('c', 20000, { sellerType: 'marketplace_unverified' })], 'IN', R);
  assert.equal(r.quality.hidden, 0);
});
test('out of stock from the search text: removed, counted, and the next in-stock offer wins', () => {
  const r = compareOffers([off('a', 70000, { stock: 'out' }), off('b', 72000, { stock: 'in' }), off('c', 73000)], 'IN', R);
  assert.equal(r.winner.offer.id, 'b'); assert.equal(r.quality.outOfStock, 1); assert.equal(counted(r), 3);
});
test('pre-order is held with a label and never the winner', () => {
  const r = compareOffers([off('a', 70000, { stock: 'preorder' }), off('b', 72000)], 'IN', R);
  assert.equal(r.winner.offer.id, 'b'); const p = r.held.find((x) => x.offer.id === 'a');
  assert.equal(p.stock, 'preorder'); assert.match(p.heldReason, /Pre-order/); assert.equal(r.quality.preorder, 1);
});
test('the seller page says the winner is out of stock: replaced by the next offer, counted, and the reason given', () => {
  const r0 = compareOffers([off('a', 70000), off('b', 72000), off('c', 73000)], 'IN', R);
  const r = applyLinkResults(r0, { a: { status: 'ok', reason: 'reachable', stock: 'out' }, b: { status: 'ok', reason: 'reachable', stock: 'preorder' }, c: { status: 'ok', reason: 'reachable', stock: 'in' } });
  assert.equal(r.winner.offer.id, 'c'); assert.equal(r.winner.stock, 'in'); assert.equal(r.quality.outOfStock, 1);
  assert.equal(r.held.find((x) => x.offer.id === 'b').stock, 'preorder'); assert.ok(![r.winner, ...r.others, ...r.held].some((x) => x.offer.id === 'a'));
  assert.match(r.linkRerank.reason, /out of stock at Shop a, so Shop c is shown/); assert.equal(counted(r), 3);
});
test('a page with no stock information changes nothing', () => {
  const r0 = compareOffers([off('a', 70000), off('b', 72000)], 'IN', R);
  const r = applyLinkResults(r0, { a: { status: 'ok', reason: 'reachable', stock: 'unknown' } });
  assert.equal(r.winner.offer.id, 'a'); assert.equal(r.winner.stock, 'unknown');
});

// ---------------------------------------------------------------- search-source text reaches the offer
test('SerpApi delivery, tag and extensions text sets stock; the store lookup reads details_and_offers', async () => {
  const l = parseSerp({ shopping_results: [{ title: 'a', extracted_price: 10, source: 'Croma', link: 'https://croma.example/1', delivery: 'Out of stock' }, { title: 'b', extracted_price: 10, source: 'Croma', link: 'https://croma.example/2', extensions: ['Pre-order'] }, { title: 'c', extracted_price: 10, source: 'Croma', link: 'https://croma.example/3', tag: 'In stock' }, { title: 'd', extracted_price: 10, source: 'Croma', link: 'https://croma.example/4' }] }, 'IN', null, 'T');
  assert.deepEqual(l.map((x) => x.stock), ['out', 'preorder', 'in', 'unknown']);
  const d = await resolveDirect({ retailerName: 'Croma', productApi: 'https://serpapi.com/search.json?engine=google_immersive_product&page_token=x' }, { SERPAPI_KEY: 'k' },
    async () => ({ ok: true, json: async () => ({ product_results: { stores: [{ name: 'Croma', link: 'https://www.croma.com/p/1', extracted_price: 9, details_and_offers: ['Free delivery', 'Currently unavailable'] }] } }) }));
  assert.equal(d.stock, 'out');
});

// ---------------------------------------------------------------- end to end, with the real router
let seq = 0;
async function liveRaw(query, byGl, { dest = 'IN', env = {} } = {}) {
  const real = globalThis.fetch, n = ++seq;
  globalThis.fetch = async (url) => { const u = new URL(String(url)); if (u.hostname !== 'serpapi.com') return { ok: false, status: 503, json: async () => ({}) }; return { ok: true, status: 200, json: async () => ({ shopping_results: byGl[u.searchParams.get('gl')] || [] }) }; };
  const h = { 'x-forwarded-for': `198.19.200.${n}`, authorization: 'Bearer ' + signToken({ kind: 'acct', email: `lq${n}@example.test`, real: true, exp: Date.now() + 1e9 }, ENV.APP_SECRET) };
  try { return await (await route(new Request('http://localhost/api/compare', { method: 'POST', headers: h, body: JSON.stringify({ query, dest, fresh: true }) }), { ...ENV, ...env })).json(); } finally { globalThis.fetch = real; }
}
const item = (title, price, source, o = {}) => ({ title, extracted_price: price, source, link: `https://${source.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.example/p/${price}`, ...o });

test('end to end: an out-of-stock first winner is replaced by the next in-stock offer, and every listing is counted', async () => {
  const t = 'Sony WH-1000XM5 Wireless Headphones Black';
  const j = await liveRaw('Sony WH-1000XM5', { in: [item(t, 24990, 'Croma', { delivery: 'Out of stock' }), item(t, 26990, 'Vijay Sales'), item(t, 27990, 'Reliance Digital'), item(t, 19990, 'Gadget Galaxy Deals'), item(t + ' Replica', 23990, 'Amazon.in')] });
  assert.equal(j.winner.offer.retailerName, 'Vijay Sales');
  assert.deepEqual([j.quality.outOfStock, j.quality.hidden, j.quality.unverifiedShops], [1, 1, 1]); assert.deepEqual(j.quality.hiddenReasons, { replica: 1 });
  assert.ok(j.held.find((r) => r.offer.retailerName === 'Gadget Galaxy Deals').unverifiedShop); // cheaper, but an unverified shop is never the winner
  assert.equal(1 + j.others.length + j.held.length + j.quality.hidden + j.quality.outOfStock + j.quality.forwarderOnly, j.newCount);
  assert.deepEqual(j.hidden, []); assert.ok(j.stockCheck && j.stockCheck.winnerChecked === false); // LINK_CHECK=0 in tests: stock not confirmed, said plainly
});

test('end to end: the owner sees the hidden list (SHOW_HIDDEN=1), visitors only the counts', async () => {
  const t = 'Sony WH-1000XM5 Wireless Headphones Black';
  const j = await liveRaw('Sony WH-1000XM5', { in: [item(t, 26990, 'Vijay Sales'), item(t, 19990, 'walmart-deals-in.com')] }, { env: { SHOW_HIDDEN: '1' } });
  assert.equal(j.hidden.length, 1); assert.equal(j.hidden[0].hiddenReason, 'lookalike-domain'); assert.ok(j.hidden[0].hiddenDetail);
});

// The invariant, over the whole matching matrix and the S25 set with imports: nothing hidden, out of stock, forwarder-only or
// with unconfirmed delivery is ever in winner or others, and every listing is accounted for.
const RUNS = [['Samsung Galaxy S25 256GB', S25], ...Object.entries(SETS).map(([k, rows]) => [rows[0][0], { in: rows }])];
for (const [q, gl] of RUNS) {
  test(`invariant: "${q}" never ranks a forwarder-only, hidden, out-of-stock or unconfirmed-delivery offer`, async () => {
    const j = await compareLive(q, gl);
    if (!j.winner && !j.held) return; // a question or a no-match page: nothing ranked
    const ranked = [j.winner, ...(j.others || [])].filter(Boolean);
    for (const r of ranked) {
      assert.notEqual(r.stock, 'out'); assert.notEqual(r.stock, 'preorder');
      assert.ok(r.offer.country === j.dest || r.offer.shipsToDest === true || r.deliveryConfirmed === true, `${r.offer.retailerName} delivery not confirmed`);
      assert.ok(r.offer.sellerType, `${r.offer.retailerName}: unverified shop ranked`);
    }
    const forwarded = new Set((j.forwarderOnly || []).map((r) => r.offer.id));
    assert.ok(!ranked.some((r) => forwarded.has(r.offer.id)) && !(j.held || []).some((r) => forwarded.has(r.offer.id)));
    assert.equal(ranked.length + j.held.length + j.quality.hidden + j.quality.outOfStock + j.quality.forwarderOnly, j.newCount, 'every listing counted once');
  });
}

test('S25 for India: US-only Best Buy, Walmart and the Samsung US store are not ranked; noon and Sharaf DG are not ranked', async () => {
  const j = await compareLive('Samsung Galaxy S25 256GB', S25);
  const ranked = [j.winner, ...j.others].map((r) => r.offer.retailerName);
  for (const s of ['Best Buy', 'Walmart', 'noon', 'Sharaf DG', 'Argos', 'Currys']) assert.ok(!ranked.includes(s), s);
  assert.ok(j.quality.forwarderOnly >= 2); // Best Buy and noon at least (verified "no" for India)
});

// ---------------------------------------------------------------- "from" prices, the owner view, and the import page
test('the "which storage?" question never quotes a from-price from a hidden shop or a shop that does not deliver here', async () => {
  const j = await compareLive('Samsung Galaxy S25', { in: [['Samsung Galaxy S25 5G 128GB Navy', 60000, 'Phone Bazaar Hub'], ['Samsung Galaxy S25 5G 128GB Navy', 74999, 'Croma'], ['Samsung Galaxy S25 5G 256GB Navy', 80999, 'Croma']],
    us: [['Samsung Galaxy S25 256GB Navy', 500, 'Best Buy']] });
  assert.equal(j.needsVariant, true);
  for (const o of j.options) assert.ok(!['Phone Bazaar Hub', 'Best Buy'].includes(o.from.shop), o.label + ' from ' + o.from.shop);
  assert.ok(j.options.every((o) => o.from.shop === 'Croma'));
});
test('the variants block never quotes a from-price from a hidden or forwarder-only shop', async () => {
  const j = await compareLive('Samsung Galaxy S25 256GB', S25);
  for (const v of [...j.groups.variants, ...j.groups.colours]) assert.ok(!['Best Buy', 'Walmart'].includes(v.from.shop), v.label);
});
test('the owner sees hidden listings with the admin token as the bearer (no SHOW_HIDDEN needed)', async () => {
  const real = globalThis.fetch, t = 'Sony WH-1000XM5 Wireless Headphones Black', TOKEN = 'owner-admin-token-for-tests-0123456789';
  globalThis.fetch = async (url) => { const u = new URL(String(url)); return u.hostname !== 'serpapi.com' ? { ok: false, status: 503, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ shopping_results: u.searchParams.get('gl') === 'in' ? [item(t, 26990, 'Vijay Sales'), item(t, 19990, 'amazon-offers-in.com')] : [] }) }; };
  try {
    const res = await route(new Request('http://localhost/api/compare', { method: 'POST', headers: { 'x-forwarded-for': '198.19.201.1', authorization: 'Bearer ' + TOKEN }, body: JSON.stringify({ query: 'Sony WH-1000XM5', dest: 'IN', fresh: true }) }), { ...ENV, ADMIN_TOKEN: TOKEN });
    const j = await res.json();
    assert.equal(j.hidden.length, 1); assert.equal(j.hidden[0].offer.retailerName, 'amazon-offers-in.com'); assert.equal(j.hidden[0].hiddenReason, 'lookalike-domain'); assert.equal(j.gated, undefined);
  } finally { globalThis.fetch = real; }
});
test('import page: the verdict never uses Walmart (forwarder-only) or an unconfirmed eBay import as the import option', async () => {
  const { importVerdict, bestByCountry } = await import('../public/import-model.js');
  const t = 'Sony WH-1000XM5 Wireless Headphones Black';
  const j = await compareLive('Sony WH-1000XM5', { in: [[t, 29990, 'Croma']], us: [[t, 200, 'Walmart'], [t, 210, 'eBay']] });
  const v = importVerdict(j, 'IN');
  assert.notEqual(v.imported?.offer.retailerName, 'eBay'); assert.ok(!JSON.stringify(v).includes('Walmart'));
  if (v.cheaperUntrusted) assert.match(v.cheaperUntrusted.reason, /^Delivery to you not confirmed/);
  assert.ok(!bestByCountry(j, 'IN').some((it) => it.row.offer.retailerName === 'Walmart'));
});

test('unverified shops (missing from our table) are held with a reason, never the winner or in others, and counted', () => {
  const r = compareOffers([off('u1', 70000, { sellerType: null, retailerName: 'Imagine Store X' }), off('u2', 71000, { sellerType: null, retailerName: 'Maple Shop X' })], 'IN', R);
  assert.equal(r.winner, null); assert.deepEqual(r.others, []); assert.equal(r.held.length, 2);
  assert.ok(r.held.every((h) => h.unverifiedShop && /not in our verified list/.test(h.heldReason)));
  assert.deepEqual([r.quality.unverifiedShops, r.quality.hidden], [2, 0]);
  const mixed = compareOffers([off('u', 60000, { sellerType: null, retailerName: 'Cheap Unknown' }), off('k', 72000)], 'IN', R);
  assert.equal(mixed.winner.offer.id, 'k'); assert.equal(mixed.cheaperButHeld.offer.id, 'u');
});
