import test from 'node:test';
import assert from 'node:assert/strict';
import { parseProduct, extractSize, sizesFound, matchListing, groupListings } from '../lib/product.js';
import { classifyRetailer } from '../lib/retailers.js';
import { resolveDirect, finalizeForDest, parseSerp } from '../lib/live.js';
import { route } from '../lib/router.js';
import { signToken } from '../lib/plans.js';

// FIXTURES shaped like the real API's responses (sneaker sizes, immersive product lookup). Test-only, never shown.
const L = (title, price, source = 'Culture Circle', extra = {}) => ({ title, price, currency: 'INR', retailerName: source, country: 'IN', url: 'https://www.google.com/x', ...extra });

test('sneaker sizes: parsed with their system, and only the asked size is ranked', () => {
  assert.deepEqual(extractSize('Converse Chuck 70 Low, UK 10.5'), { sys: 'uk', val: 10.5 });
  assert.deepEqual(extractSize('CHUCK 70 LOW { WHITE, 10'), { sys: null, val: 10 });
  assert.equal(extractSize('Converse Chuck 70'), null); // 70 is a model number, not a size
  const p = parseProduct('Converse Isabel Marant Chuck 70 Low Vanilla White UK 8');
  assert.deepEqual(p.size, { sys: 'uk', val: 8 }); assert.deepEqual(p.core, ['isabel', 'marant', 'chuck', '70', 'low']);
  assert.equal(matchListing(p, 'Converse Chuck 70 Low Isabel Marant Vanilla White, UK 8').group, 'exact');
  assert.equal(matchListing(p, 'Converse Chuck 70 Low Isabel Marant Vanilla White, UK 10.5').group, 'variant');
  assert.equal(matchListing(p, 'Converse Chuck 70 Low Isabel Marant Vanilla White, US 8').group, 'variant'); // a US 8 is not a UK 8
  const silent = matchListing(p, 'Converse Chuck 70 Low Isabel Marant Vanilla White'); // most shops list the model once and let you pick the size on the page
  assert.deepEqual([silent.group, silent.sizeUnconfirmed], ['exact', true]);
});

test('no size given: sizes found with their cheapest price, and duplicates collapse', () => {
  const p = parseProduct('converse isabel marant chuck 70 low');
  const ls = [L('Converse Chuck 70 Low Isabel Marant, UK 8', 49311), L('Converse Chuck 70 Low Isabel Marant, UK 10', 14308), L('Converse Chuck 70 Low Isabel Marant, UK 10', 15000, 'StockX'), L('Isabel Marant Converse Chuck 70 Low', 19661)];
  assert.deepEqual(sizesFound(ls, p).map((s) => [s.label, s.count, s.from.price]), [['UK 10', 2, 14308], ['UK 8', 1, 49311]]);
  const g = groupListings(parseProduct('converse isabel marant chuck 70 low uk 10'), [L('Converse Chuck 70 Low Isabel Marant, UK 10', 14308), L('Converse Chuck 70 Low Isabel Marant, UK 10', 14308)]);
  assert.equal(g.exact.length, 1);
});

test('Chinese marketplaces: cross-border imports are labelled and never trusted; wholesale is not a consumer price', () => {
  const a = classifyRetailer('AliExpress', 'converse'), t = classifyRetailer('Temu', 'converse'), w = classifyRetailer('Alibaba.com', 'converse');
  assert.deepEqual([a.sellerType, a.platformKind, a.shipsFrom], ['marketplace_third_party', 'cross_border', 'CN']); assert.match(a.note, /authenticity.*not verified/i);
  assert.equal(t.platformKind, 'cross_border'); assert.equal(w.platformKind, 'wholesale'); assert.match(w.note, /minimum order/);
  const o = finalizeForDest({ ...parseSerp({ shopping_results: [{ title: 'x', extracted_price: 10, source: 'AliExpress', link: 'https://aliexpress.com/i/1' }] }, 'IN', 'converse', 'T')[0] }, 'IN');
  assert.equal(o.country, 'CN'); assert.equal(o.shipsToDest, null); // found in the India search, but it ships from China: import rules apply
});

const IMM = { product_results: { stores: [{ name: 'Culture Circle', link: 'https://www.culture-circle.com/products/all/isabel-marant-x-converse-chuck-70-low-vanilla-white?srsl', extracted_price: 19661, shipping: 'Free', details_and_offers: ['Free delivery between Fri–Tue'] }] } };

test('direct product link: matched by seller name, shipping read, and the key is only ever sent to the search API host', async () => {
  const seen = [];
  const f = async (url) => { seen.push(url); return { ok: true, json: async () => IMM }; };
  const offer = { retailerName: 'Culture Circle', productApi: 'https://serpapi.com/search.json?engine=google_immersive_product&page_token=abc' };
  const r = await resolveDirect(offer, { SERPAPI_KEY: 'KEY1' }, f);
  assert.deepEqual([r.url.startsWith('https://www.culture-circle.com/products/'), r.price, r.shipping, r.shippingKnown], [true, 19661, 0, true]);
  assert.ok(seen[0].startsWith('https://serpapi.com/') && seen[0].includes('api_key=KEY1'));
  // a response that points the lookup at another host must never receive the key
  seen.length = 0;
  assert.equal(await resolveDirect({ ...offer, productApi: 'https://evil.test/steal?x=1' }, { SERPAPI_KEY: 'KEY1' }, f), null); assert.equal(seen.length, 0);
  assert.equal(await resolveDirect({ ...offer, retailerName: 'Somebody Else' }, { SERPAPI_KEY: 'K' }, async () => ({ ok: true, json: async () => ({ product_results: { stores: [{ name: 'A', link: 'https://a.test' }, { name: 'B', link: 'https://b.test' }] } }) })), null); // two stores, no name match: do not guess
  assert.equal(await resolveDirect(offer, { SERPAPI_KEY: 'K' }, async () => ({ ok: true, json: async () => ({ product_results: { stores: [{ name: 'Culture Circle', link: 'javascript:alert(1)' }] } }) })), null);
  assert.equal(await resolveDirect(offer, { SERPAPI_KEY: 'K' }, async () => { throw new Error('down'); }), null);
});

test('end to end: asks for the size, then ranks that size with direct links, and no internal address or key reaches the browser', async () => {
  const real = globalThis.fetch;
  const search = { shopping_results: [
    { title: 'Converse Chuck 70 Low Isabel Marant Vanilla White, UK 8', extracted_price: 49311, source: 'Superkicks', /* was 'Side Kicks', an unknown shop: now hidden, so it can no longer supply a size option's from-price */ product_link: 'https://www.google.com/a', serpapi_immersive_product_api: 'https://serpapi.com/search.json?engine=google_immersive_product&page_token=A' },
    { title: 'Converse Chuck 70 Low Isabel Marant Vanilla White, UK 10', extracted_price: 14308, source: 'Culture Circle', product_link: 'https://www.google.com/b', serpapi_immersive_product_api: 'https://serpapi.com/search.json?engine=google_immersive_product&page_token=B' },
    { title: 'Converse Chuck 70 Low Isabel Marant Vanilla White, UK 10', extracted_price: 16000, source: 'StockX', product_link: 'https://www.google.com/c', serpapi_immersive_product_api: 'https://serpapi.com/search.json?engine=google_immersive_product&page_token=C' },
  ] };
  let lookups = 0;
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    if (u.searchParams.get('engine') === 'google_immersive_product') { lookups++; return { ok: true, json: async () => ({ product_results: { stores: [{ ...IMM.product_results.stores[0], extracted_price: 13999 }] } }) }; }
    if (u.searchParams.get('engine') === 'google_shopping') return { ok: true, status: 200, json: async () => (u.searchParams.get('gl') === 'in' ? search : { shopping_results: [] }) };
    return { ok: false, status: 500, json: async () => ({}) };
  };
  try {
    const env = { SOURCE_MODE: 'live', LINK_CHECK: '0', SERPAPI_KEY: 'SUPERSECRETKEY', LIVE_ALLOW_MEMORY: '1', LIVE_MARKETS: 'IN' };
    const tok = signToken({ kind: 'acct', email: 'eng2@x.co', real: false, exp: Date.now() + 1e9 }, 'landed-demo-insecure-secret');
    const go = (q) => route(new Request('http://x/api/compare', { method: 'POST', headers: { 'x-forwarded-for': '198.51.100.61', authorization: 'Bearer ' + tok }, body: JSON.stringify({ query: q, dest: 'IN' }) }), env).then((r) => r.text());
    const ask = JSON.parse(await go('converse isabel marant chuck 70 low vanilla white'));
    assert.equal(ask.needsVariant, true); assert.equal(ask.variantKind, 'size'); assert.deepEqual(ask.options.map((o) => o.label), ['UK 10', 'UK 8']);
    const raw = await go('converse isabel marant chuck 70 low vanilla white UK 10');
    const j = JSON.parse(raw);
    assert.equal(j.winner.offer.retailerName, 'Culture Circle'); assert.equal(j.winner.offer.price, 13999); // price confirmed on the seller lookup
    assert.ok(j.winner.offer.url.startsWith('https://www.culture-circle.com/products/')); assert.equal(j.winner.offer.directLink, true); assert.equal(j.winner.offer.productPageChecked, true);
    assert.ok(lookups >= 1 && lookups <= 3);
    assert.ok(!raw.includes('SUPERSECRETKEY') && !raw.includes('page_token') && !raw.includes('productApi')); // nothing internal leaves the server
  } finally { globalThis.fetch = real; }
});

import { currencyOf } from '../lib/live.js';
test('currency comes from the price text; ambiguous prices are skipped, never mispriced', () => {
  assert.equal(currencyOf('₹49,311.07', 'IN'), 'INR'); assert.equal(currencyOf('$531.00', 'US'), 'USD'); assert.equal(currencyOf('US$531', 'IN'), 'USD');
  assert.equal(currencyOf('$531', 'IN'), null); assert.equal(currencyOf('AED 3,299', 'AE'), 'AED'); assert.equal(currencyOf('£417', 'US'), 'GBP'); assert.equal(currencyOf('free', 'IN'), null);
  const l = parseSerp({ shopping_results: [{ title: 'a', extracted_price: 531, price: '$531', source: 'X', link: 'https://x.test' }, { title: 'b', extracted_price: 500, price: '₹500', source: 'Y', link: 'https://y.test' }] }, 'IN', null, 'T');
  assert.deepEqual(l.map((x) => [x.price, x.currency]), [[500, 'INR']]);
});

import { compareOffers } from '../lib/compare.js';
test('a price far below its peers cannot win unless the seller is established; earbuds are not phones', () => {
  const R = { USD: 1, INR: 100, EUR: 0.9, GBP: 0.8, AED: 3.67 };
  const base = { url: 'https://s.test/p', country: 'US', currency: 'USD', shipping: 0, shippingKnown: true, returnDays: null, buyerProtection: true, warrantyValidInDest: true, rating: null, shipsToDest: true };
  const offers = [250, 255, 260, 265, 270].map((p, i) => ({ ...base, id: 'n' + i, price: p, retailerName: 'Shop ' + i, sellerType: 'authorised_retailer' }))
    .concat([{ ...base, id: 'low-mkt', price: 119, retailerName: 'Marketplace seller', sellerType: 'marketplace_unverified' }, { ...base, id: 'low-brand', price: 119, retailerName: 'Brand store', sellerType: 'brand_official' }]);
  const r = compareOffers(offers, 'US', R);
  assert.equal(r.winner.offer.id, 'low-brand'); // an established seller keeps its sale price
  const held = r.held.find((x) => x.offer.id === 'low-mkt');
  assert.ok(held && /typical price/.test(held.heldReason)); assert.ok(!r.others.some((x) => x.offer.id === 'low-mkt'));
  assert.equal(compareOffers(offers.slice(0, 4), 'US', R).winner.offer.id, 'n0'); // too few peers to call anything an outlier
  assert.equal(parseProduct('Xiaomi Redmi Buds 5').category, 'other'); assert.equal(parseProduct('Redmi Note 13 128GB').category, 'phone');
});

import { buildAffiliateLink } from '../lib/affiliate.js';
import { buildHelp } from '../lib/lookup.js';
test('affiliate: a default template covers every other shop, never Google pages, never non-https, and the owner controls Amazon on live prices', () => {
  const env = { AFFILIATE_DEFAULT_TEMPLATE: 'https://net.example/r?id=ME&url={encoded}', AMAZON_TAG_IN: 'me-21' };
  const r = buildAffiliateLink('https://www.culture-circle.com/products/all/x?gclid=1', env);
  assert.equal(r.affiliate, true); assert.equal(r.network, 'default');
  assert.equal(r.url, 'https://net.example/r?id=ME&url=' + encodeURIComponent('https://www.culture-circle.com/products/all/x?gclid=1')); assert.match(r.disclosure, /commission/);
  assert.equal(buildAffiliateLink('https://www.google.com/search?ibp=oshop', env).affiliate, false);
  assert.equal(buildAffiliateLink('http://plain.example/x', env).affiliate, false);
  assert.equal(buildAffiliateLink('https://a.test/x', { AFFILIATE_DEFAULT_TEMPLATE: 'http://insecure/{encoded}' }).affiliate, false); // a template must be https
  assert.equal(buildAffiliateLink('https://a.test/x', { AFFILIATE_DEFAULT_TEMPLATE: 'https://net.example/no-placeholder' }).affiliate, false);
  assert.equal(buildAffiliateLink('https://www.amazon.in/dp/B0ABCDEFGH', env).network, 'amazon'); // a specific rule beats the default
  assert.equal(buildAffiliateLink('https://a.test/x', {}).affiliate, false); // no ID, no commission, plain link
});

test('affiliate: the where-to-look links earn too, and Amazon links on live prices stay untagged unless the owner opts in', () => {
  const env = { AMAZON_TAG_IN: 'me-21', AFFILIATE_DEFAULT_TEMPLATE: 'https://net.example/r?id=ME&url={encoded}' };
  const links = buildHelp('converse chuck 70 low', 'IN', env).sections.flatMap((s) => s.links);
  assert.ok(links.find((l) => l.name === 'Amazon India').url.includes('tag=me-21'));
  const direct = links.filter((l) => !/google\./.test(new URL(l.url.startsWith('https://net.example') ? decodeURIComponent(l.url.split('url=')[1]) : l.url).hostname));
  const nonAmazon = direct.filter((l) => !/amazon\./.test(l.url.startsWith('https://net.example') ? decodeURIComponent(l.url.split('url=')[1]) : l.url) || /tag=me-21/.test(l.url));
  assert.ok(nonAmazon.length >= 6 && nonAmazon.every((l) => l.affiliate && l.disclosure)); // every shop link that can earn does: Flipkart, eBay, Noon, and Amazon India with its tag
  assert.ok(direct.filter((l) => /amazon\.(com|co\.uk|ae|de)/.test(l.url)).every((l) => !l.affiliate)); // Amazon countries without a tag stay plain: never wrapped by another network
  assert.ok(links.filter((l) => /google\./.test(new URL(l.url).hostname)).every((l) => !l.affiliate)); // Google's own pages cannot
  assert.equal(links.find((l) => l.name === 'Google Shopping').affiliate, false);
  const noIds = buildHelp('converse chuck 70 low', 'IN', {}).sections.flatMap((s) => s.links);
  assert.ok(noIds.every((l) => !l.affiliate && !/tag=|net\.example/.test(l.url))); // nothing is invented without IDs
});

import { compareOffers as cmp } from '../lib/compare.js';
test('affiliate on live Amazon prices: off by default, on only with AMAZON_TAG_ON_LIVE=1, and ranking never changes', () => {
  const R = { USD: 1, INR: 100, EUR: 0.9, GBP: 0.8, AED: 3.67 };
  const o = { id: 'a', url: 'https://www.amazon.in/dp/B0ABCDEFGH', country: 'IN', price: 1000, currency: 'INR', shipping: 0, shippingKnown: true, retailerName: 'Amazon.in', sellerType: 'marketplace_unverified', buyerProtection: true, warrantyValidInDest: true, rating: null, source: 'live', shipsToDest: true };
  const env = { AMAZON_TAG_IN: 'me-21' };
  const off = cmp([o], 'IN', R, { env }), on = cmp([o], 'IN', R, { env: { ...env, AMAZON_TAG_ON_LIVE: '1' } });
  assert.equal(off.winner.link.affiliate, false); assert.equal(on.winner.link.affiliate, true); assert.ok(on.winner.link.url.includes('tag=me-21'));
  assert.equal(off.winner.landed.total, on.winner.landed.total);
});

import { linkStats } from '../lib/analytics.js';
test('link stats count earning versus plain links and name the shops still going out plain', () => {
  const row = (host, aff) => ({ offer: { url: `https://www.${host}/p/1` }, link: { ok: true, affiliate: aff } });
  const s = linkStats({ winner: row('a.example', true), others: [row('b.example', false), row('b.example', false), row('c.example', false)], held: [row('a.example', true)], alt: { used: { winner: row('d.example', false), others: [], held: [] } } });
  assert.deepEqual([s.yes, s.no, s.hosts], [2, 4, [['b.example', 2], ['c.example', 1], ['d.example', 1]]]);
  assert.deepEqual(linkStats({ winner: null, others: [], held: [] }), { yes: 0, no: 0, hosts: [] });
});

import { scoreTrust as trustOf } from '../lib/trust.js';
test('marketplace buyer protection assumed from the name is labelled as inferred, and a stated one is not', () => {
  const base = { url: 'https://s.test', sellerType: 'marketplace_unverified', returnDays: null, warrantyValidInDest: true, rating: null };
  assert.match(trustOf({ ...base, buyerProtection: true, protectionInferred: true }).reasons.find((r) => r.id === 'protection').detail, /inferred from the marketplace/);
  assert.equal(trustOf({ ...base, buyerProtection: true }).reasons.find((r) => r.id === 'protection').detail, 'Buyer protection applies');
});
