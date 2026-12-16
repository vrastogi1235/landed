import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSerp, searchSerp, finalizeForDest, buildQuery, marketsFor } from '../lib/live.js';
import { parseProduct } from '../lib/product.js';
import { recordPoint, readHistory, summarise } from '../lib/pricehist.js';
import { memoryStore } from '../lib/store.js';
import { scoreTrust } from '../lib/trust.js';
import { route } from '../lib/router.js';

// FIXTURES: shaped like a shopping API's response, made up for tests only. Nothing here is ever shown to a visitor.
const IN = { shopping_results: [
  { title: 'Samsung Galaxy S25 5G (Navy, 12GB, 256GB Storage)', price: '₹72,999', extracted_price: 72999, source: 'Amazon.in', link: 'https://www.amazon.in/dp/B0AAAAAAAA' },
  { title: 'SAMSUNG Galaxy S25 256GB Navy', extracted_price: 74500, source: 'Croma', link: 'https://www.croma.com/galaxy-s25', delivery: 'Free delivery' },
  { title: 'Samsung Galaxy S25 Ultra 256GB', extracted_price: 119999, source: 'Amazon.in', link: 'https://www.amazon.in/dp/B0BBBBBBBB' },
  { title: 'Samsung Galaxy S25 512GB Navy', extracted_price: 84999, source: 'Samsung', link: 'https://www.samsung.com/in/s25' },
  { title: 'Back Cover for Samsung Galaxy S25 256GB', extracted_price: 399, source: 'Amazon.in', link: 'https://www.amazon.in/dp/B0CCCCCCCC' },
  { title: 'Samsung Galaxy S25 256GB Navy', extracted_price: 70000, source: 'Some Shop', link: 'javascript:alert(1)' },
  { title: 'Samsung Galaxy S25 256GB', extracted_price: 52000, source: 'Cashify', link: 'https://www.cashify.in/s25-256' },
  { title: 'Samsung Galaxy S25 256GB Renewed', extracted_price: 55000, source: 'Amazon.in', link: 'https://www.amazon.in/dp/B0EEEEEEEE' },
  { title: 'Samsung Galaxy S25 256GB pre-owned', extracted_price: 48000, source: 'Random Phones', link: 'https://example.test/rp' },
] };
const US = { shopping_results: [
  { title: 'Samsung Galaxy S25 256GB Navy', extracted_price: 799.99, source: 'Best Buy', link: 'https://www.bestbuy.com/s25' },
  { title: 'Samsung Galaxy S25 256GB Navy', extracted_price: 779, source: 'Amazon.com', link: 'https://www.amazon.com/dp/B0DDDDDDDD' },
] };
const GB = { shopping_results: [{ title: 'Samsung Galaxy S25 256GB Navy', extracted_price: 699, source: 'Currys', link: 'https://www.currys.co.uk/s25' }] };

const mockSerp = (failAE = true) => async (url) => {
  const u = new URL(url);
  assert.equal(u.searchParams.get('engine'), 'google_shopping'); assert.ok(u.searchParams.get('api_key'));
  const gl = u.searchParams.get('gl');
  if (gl === 'ae' && failAE) return { ok: false, status: 429, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => ({ in: IN, us: US, uk: GB }[gl] || { shopping_results: [] }) };
};

test('parser: keeps valid listings, drops bad links, never treats missing shipping as free', () => {
  const l = parseSerp(IN, 'IN', 'samsung', 'T');
  assert.equal(l.length, 8); // javascript: link dropped
  const croma = l.find((x) => x.retailerName === 'Croma'), amazon = l.find((x) => x.retailerName === 'Amazon.in');
  assert.deepEqual([croma.shippingKnown, amazon.shippingKnown, amazon.currency, amazon.source], [true, false, 'INR', 'live']);
  assert.equal(l.find((x) => x.retailerName === 'Samsung').sellerType, 'brand_official');
  assert.equal(amazon.sellerType, 'marketplace_unverified'); assert.ok(amazon.sellerInferred);
});

test('adapter: one call per market, key sent as a parameter, failures reported per market and never leak the key', async () => {
  const r = await searchSerp('samsung galaxy s25 256GB', ['IN', 'US', 'GB', 'AE'], { SERPAPI_KEY: 'SECRETKEY' }, mockSerp(), () => 'NOW', 'samsung');
  assert.deepEqual(r.coverage.map((c) => [c.market, c.ok, c.count]), [['IN', true, 8], ['US', true, 2], ['GB', true, 1], ['AE', false, 0]]);
  assert.match(r.coverage[3].error, /plan limit/); assert.ok(!JSON.stringify(r).includes('SECRETKEY'));
  const down = await searchSerp('x', ['IN'], { SERPAPI_KEY: 'SECRETKEY' }, async () => { throw new Error('boom https://serpapi.com/?api_key=SECRETKEY'); });
  assert.ok(!JSON.stringify(down).includes('SECRETKEY')); assert.equal(down.coverage[0].ok, false);
  assert.deepEqual(marketsFor({ LIVE_MARKETS: 'in, us, xx' }), ['IN', 'US']);
  assert.equal(buildQuery(parseProduct('Samsung Galaxy S25 Ultra 5G Titanium 12GB 512GB')), 'samsung galaxy s25 ultra');
});

test('inference: local purchase from a known seller carries the local warranty; imports never do', () => {
  const l = parseSerp(IN, 'IN', 'samsung', 'T')[0];
  const local = finalizeForDest(l, 'IN'), abroad = finalizeForDest({ ...l, country: 'US', shipsFrom: null }, 'IN'); // shipsFrom cleared: Amazon.in in rupees is otherwise recognised as Indian stock
  assert.deepEqual([local.shipsToDest, local.warrantyValidInDest, local.warrantyInferred], [true, true, true]);
  assert.deepEqual([abroad.shipsToDest, abroad.warrantyValidInDest], [null, null]);
  assert.equal(scoreTrust(local, { imported: false }).verdict, 'trusted');
  const t = scoreTrust({ ...abroad, sellerType: 'authorised_retailer', buyerProtection: true }, { imported: true });
  assert.equal(t.verdict, 'caution'); assert.ok(t.capped); // good seller, but warranty unknown for an import
});

test('end to end: exact model ranked, imports held with a reason, variants kept separate, no Amazon tag on API prices', async () => {
  const real = globalThis.fetch; globalThis.fetch = mockSerp();
  try {
    const env = { SOURCE_MODE: 'live', LINK_CHECK: '0', SERPAPI_KEY: 'k', LIVE_ALLOW_MEMORY: '1', AMAZON_TAG_IN: 'mine-21' };
    const S = (body) => route(new Request('http://x/api/compare', { method: 'POST', headers: { 'x-forwarded-for': '198.51.100.31', authorization: 'Bearer ' + signAcct(env) }, body: JSON.stringify(body) }), env);
    const res = await S({ query: 'Samsung Galaxy S25 256GB Navy', dest: 'IN' });
    assert.equal(res.status, 200);
    const j = await res.json();
    assert.equal(j.mode, 'live'); assert.ok(j.checkedAt);
    assert.equal(j.winner.offer.retailerName, 'Amazon.in'); assert.equal(j.winner.offer.price, 72999);
    assert.equal(j.winner.link.affiliate, false); assert.match(j.winner.link.reason, /Product Advertising API/); // live Amazon price: no Associates tag
    // Best Buy delivers only within the US (verified, lib/shipping-coverage.js): never ranked or held for India, counted as forwarder-only
    assert.deepEqual([...j.others, ...j.held].map((r) => r.offer.retailerName).sort(), ['Amazon.com', 'Croma', 'Currys']);
    assert.equal(j.quality.forwarderOnly, 1); assert.ok(j.forwarderOnly.every((r) => r.offer.retailerName === 'Best Buy' && !r.landed));
    assert.ok(j.held.every((r) => r.heldReason)); // every import explains why it is not a candidate
    assert.ok(j.others.every((r) => r.offer.country === 'IN'));
    assert.deepEqual(j.groups.variants.map((v) => v.label).sort(), ['512GB', 'Galaxy S25 Ultra'].sort());
    assert.equal(j.groups.ignored, 1); // the case
    assert.equal(j.newCount, 5);
    assert.deepEqual(j.coverage.map((c) => c.ok), [true, true, true, false]);
    assert.ok(j.cheaperButHeld === null || j.cheaperButHeld.heldReason);
  } finally { globalThis.fetch = real; }
});

test('no storage given: asks which size and never mixes prices; unknown product says exactly what was and was not found', async () => {
  const real = globalThis.fetch; globalThis.fetch = mockSerp();
  try {
    const env = { SOURCE_MODE: 'live', LINK_CHECK: '0', SERPAPI_KEY: 'k', LIVE_ALLOW_MEMORY: '1' };
    const go = (q) => route(new Request('http://x/api/compare', { method: 'POST', headers: { 'x-forwarded-for': '198.51.100.32' }, body: JSON.stringify({ query: q, dest: 'IN' }) }), env).then((r) => r.json());
    const v = await go('Samsung Galaxy S25');
    assert.equal(v.needsVariant, true); assert.deepEqual(v.options.map((o) => o.label), ['256GB', '512GB']);
    assert.ok(v.options[0].query.endsWith('256GB')); assert.ok(!v.winner);
    let calls = 0; const inner = globalThis.fetch; globalThis.fetch = async (...a) => { if (String(a[0]).includes('serpapi.com')) calls++; return inner(...a); };
    const picked = await go('Samsung Galaxy S25 256GB'); // choosing a size must not trigger new paid searches
    assert.equal(calls, 0); assert.ok(picked.winner);
    globalThis.fetch = inner;
    const none = await go('Samsung Galaxy S25 1TB');
    assert.equal(none.noMatch, true); assert.equal(none.exactNone, true);
  } finally { globalThis.fetch = real; }
});

test('a paid source refuses to run without a shared store unless the owner explicitly accepts that', async () => {
  const r = await route(new Request('http://x/api/compare', { method: 'POST', headers: { 'x-forwarded-for': '198.51.100.33' }, body: JSON.stringify({ query: 'Samsung Galaxy S25 256GB', dest: 'IN' }) }), { SOURCE_MODE: 'live', LINK_CHECK: '0', SERPAPI_KEY: 'k' });
  assert.equal(r.status, 503);
  assert.equal((await route(new Request('http://x/api/compare', { method: 'POST', body: JSON.stringify({ query: 'x', dest: 'IN' }) }), { SOURCE_MODE: 'live' })).status, 501); // no key at all
});

test('price history: our own record only, one point a day, nothing drawn before 2 days, no verdict before 5', async () => {
  const s = { ...memoryStore(), durable: true }, D = (n) => Date.parse('2026-12-01T10:00:00Z') + n * 86400000;
  assert.equal(summarise(await readHistory(s, 'k', 'IN'), 100), null);
  await recordPoint(s, 'k', 'IN', { price: 100, currency: 'INR', shop: 'A' }, D(0));
  await recordPoint(s, 'k', 'IN', { price: 90, currency: 'INR', shop: 'B' }, D(0)); // same day: keeps the lower
  assert.equal(summarise(await readHistory(s, 'k', 'IN'), 90), null); // one day: nothing to draw
  for (const [i, p] of [[1, 100], [2, 110], [3, 100], [4, 100]]) await recordPoint(s, 'k', 'IN', { price: p, currency: 'INR', shop: 'A' }, D(i));
  const h = summarise(await readHistory(s, 'k', 'IN'), 80);
  assert.deepEqual([h.days, h.low, h.high, h.median, h.since, h.verdict], [5, 90, 110, 100, '2026-12-01', 'below']);
  assert.equal(summarise(await readHistory(s, 'k', 'IN'), 100).verdict, 'typical'); assert.equal(summarise(await readHistory(s, 'k', 'IN'), 120).verdict, 'above');
  const mem = memoryStore(); await recordPoint(mem, 'k', 'IN', { price: 5, currency: 'INR' }); assert.equal(await readHistory(mem, 'k', 'IN'), null); // not durable: never pretend
});

import { signToken } from '../lib/plans.js';
function signAcct(env) { return signToken({ kind: 'acct', email: 'live@x.co', real: true, exp: Date.now() + 1e9 }, env.APP_SECRET || 'landed-demo-insecure-secret'); }

test('refurbished and used are ranked on their own, labelled, and never mixed into the new ranking', async () => {
  const real = globalThis.fetch; globalThis.fetch = mockSerp();
  try {
    const env = { SOURCE_MODE: 'live', LINK_CHECK: '0', SERPAPI_KEY: 'k', LIVE_ALLOW_MEMORY: '1' };
    const S = (headers = {}) => route(new Request('http://x/api/compare', { method: 'POST', headers: { 'x-forwarded-for': '198.51.100.41', ...headers }, body: JSON.stringify({ query: 'Samsung Galaxy S25 256GB', dest: 'IN' }) }), env).then((r) => r.json());
    const j = await S({ authorization: 'Bearer ' + signAcct(env) });
    assert.equal(j.winner.offer.condition, 'new'); assert.ok([j.winner, ...j.others].every((r) => r.offer.condition === 'new'));
    assert.deepEqual(Object.keys(j.alt).sort(), ['refurbished', 'used']);
    assert.equal(j.alt.refurbished.winner.offer.retailerName, 'Cashify'); assert.equal(j.alt.refurbished.winner.offer.condition, 'refurbished');
    assert.equal(j.alt.refurbished.winner.offer.sellerType, 'resale_platform'); assert.match(j.alt.refurbished.winner.offer.authenticity, /Not verified by Landed/);
    assert.deepEqual(j.alt.refurbished.others.map((r) => r.offer.retailerName), ['Amazon.in']); // ranked cheapest first inside its own condition
    assert.equal(j.alt.used.count, 1); assert.equal(j.alt.used.winner, null); // unknown seller: shown, but not a candidate
    assert.equal(j.cheapestAny.condition, 'refurbished'); assert.equal(j.cheapestAny.retailerName, 'Cashify'); assert.equal(j.cheapestAny.savingVsNew, 20999);
    assert.equal(j.category, 'phone'); assert.ok(j.specialists.find((x) => x.name === 'Cashify').seen);
    const anon = await S(); // signed out: counts only, no refurbished or used listings
    assert.equal(anon.alt, null); assert.deepEqual(anon.altCounts, { refurbished: 2, used: 1 });
  } finally { globalThis.fetch = real; }
});

import { pickSource } from '../lib/sources.js';
test('adding the search API key is enough to go live, with no second setting', () => {
  assert.equal(pickSource({ SOURCE_MODE: 'none', SERPAPI_KEY: 'k' }).id, 'live');
  assert.equal(pickSource({ SERPAPI_KEY: 'k' }).id, 'live');
  assert.equal(pickSource({ SOURCE_MODE: 'none' }).id, 'none');
  assert.equal(pickSource({ SOURCE_MODE: 'demo', SERPAPI_KEY: 'k' }).id, 'demo'); // an explicit choice still wins
});
