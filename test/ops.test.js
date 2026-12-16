// Operations: paid-call budget, deadline, partial results, retry rules, circuit breaker, rate cache, quota races, validation, leaks.
// FIXTURES: every key, product, price and shop here is MADE UP. No network: globalThis.fetch is replaced and restored in finally.
import test from 'node:test';
import assert from 'node:assert/strict';
import { route } from '../lib/router.js';
import { searchSerp, resolveDirect, paidFetch, callCtx, breakerState, tripBreaker, breakerSeconds } from '../lib/live.js';
import { getRates, resetRatesCache, SAMPLE_RATES } from '../lib/fx.js';
import { memoryStore } from '../lib/store.js';
import { compareOffers } from '../lib/compare.js';
import { recordPaidCalls, paidReport } from '../lib/analytics.js';
import { signToken } from '../lib/plans.js';

const KEY = 'fake-ops-serp-key-not-real';
const ENV = { FREE_TRIALS_PER_NETWORK: '100000' /* every simulated user shares one /24 here */, SOURCE_MODE: 'live', LINK_CHECK: '0', SERPAPI_KEY: KEY, LIVE_ALLOW_MEMORY: '1', APP_SECRET: 'fake-ops-app-secret-not-real', ADMIN_TOKEN: 'fake-ops-admin-token-long',
  FREE_ACCOUNT_SEARCHES: '100000', FREE_ACCOUNT_IP_DAILY: '100000', FREE_DAILY_SEARCHES: '100000', ACCOUNT_DAILY_SEARCHES: '100000', MAX_FRESH_PER_MONTH: '100000' };

const ok = (j) => ({ ok: true, status: 200, json: async () => j });
const fail = (status) => ({ ok: false, status, json: async () => ({}) });
const never = () => new Promise(() => {});
let linkSeq = 0;
const item = (title, price, source, api = true) => ({ title, extracted_price: price, source, link: `https://www.google.com/shopping/p/${++linkSeq}`,
  ...(api ? { serpapi_immersive_product_api: `https://serpapi.com/search.json?engine=google_immersive_product&page_token=T${linkSeq}` } : {}) });
const FE = () => ({ shopping_results: [item('Samsung Galaxy S24 FE 256GB', 38999, 'Croma'), item('Samsung Galaxy S24 FE 256GB', 39999, 'Reliance Digital'), item('Samsung Galaxy S24 FE 256GB', 40500, 'Vijay Sales')] });

// gl -> fixture | status number | function. Lookups return a matching store. Anything else (FX) fails, so sample rates are used.
function mock(gl = {}, { lookup = true } = {}) {
  const calls = [];
  const fn = async (url) => {
    const u = new URL(String(url)); calls.push(u);
    if (u.hostname !== 'serpapi.com') return fail(503);
    if (u.searchParams.get('engine') === 'google_immersive_product') return lookup ? ok({ product_results: { stores: [{ name: 'Croma', link: 'https://www.croma.example/p/1', extracted_price: 38500, shipping: 'Free' }] } }) : fail(404);
    const f = gl[u.searchParams.get('gl')];
    if (typeof f === 'function') return f(u);
    if (typeof f === 'number') return fail(f);
    return ok(f || { shopping_results: [] });
  };
  return { fn, calls, paid: () => calls.filter((u) => u.hostname === 'serpapi.com').length, searches: () => calls.filter((u) => u.searchParams.get('engine') === 'google_shopping') };
}

let seq = 0;
const acctTok = (email, real = true) => signToken({ kind: 'acct', email, real, exp: Date.now() + 1e9 }, ENV.APP_SECRET);
async function call(path, body, { m = mock(), env = {}, acct = 'anon', headers = {}, method = 'POST' } = {}) {
  const n = ++seq, h = { 'x-forwarded-for': `198.19.${n >> 8}.${n & 255}`, ...headers };
  if (acct !== 'anon') h.authorization = 'Bearer ' + acct;
  const real = globalThis.fetch; globalThis.fetch = m.fn;
  try {
    const r = await route(new Request('http://localhost/api/' + path, { method, headers: h, body: method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }), { ...ENV, ...env });
    const text = await r.text();
    return { status: r.status, type: r.headers.get('content-type'), text, j: text ? JSON.parse(text) : null, m };
  } finally { globalThis.fetch = real; }
}
const compare = (q, o = {}) => call('compare', { query: q, dest: 'IN', fresh: o.fresh ?? true, ...(o.body || {}) }, o);

// ---------------------------------------------------------------- budget
test('callCtx: defaults are 12 calls and 20 seconds; env overrides are clamped', () => {
  const t = 1000, c = callCtx({}, t);
  assert.deepEqual([c.max, c.deadline - t], [12, 20000]);
  assert.equal(callCtx({ LIVE_MAX_CALLS: '5', LIVE_DEADLINE_MS: '3000' }, t).max, 5);
  assert.equal(callCtx({ LIVE_MAX_CALLS: '100000' }).max, 100); assert.equal(callCtx({ LIVE_MAX_CALLS: 'abc' }).max, 12);
  assert.equal(callCtx({ LIVE_DEADLINE_MS: '999999' }, t).deadline - t, 60000);
});

test('budget: 5 markets with 2 extra queries (15 jobs) make exactly 12 calls, and every market still gets its base query', async () => {
  const m = mock({ in: FE(), us: FE(), uk: FE(), ae: FE(), de: FE() }), env = { SERPAPI_KEY: KEY, LIVE_EXTRA_QUERIES: 'refurbished,renewed' }, ctx = callCtx(env);
  const r = await searchSerp('samsung galaxy s24 fe', ['IN', 'US', 'GB', 'AE', 'DE'], env, m.fn, undefined, 'samsung', ctx);
  assert.equal(m.paid(), 12); assert.equal(ctx.calls, 12); assert.equal(ctx.skipped, 3);
  assert.ok(r.coverage.every((c) => c.ok));
  assert.equal(m.searches().filter((u) => u.searchParams.get('q') === 'samsung galaxy s24 fe').length, 5);
});

test('budget: a tight cap skips whole markets and says so in coverage', async () => {
  const m = mock({ in: FE(), us: FE() }), env = { SERPAPI_KEY: KEY, LIVE_MAX_CALLS: '2' };
  const r = await searchSerp('x', ['IN', 'US', 'GB', 'AE'], env, m.fn, undefined, null, callCtx(env));
  assert.equal(m.paid(), 2);
  assert.deepEqual(r.coverage.map((c) => c.ok), [true, true, false, false]); assert.match(r.coverage[2].error, /budget/);
});

test('budget: lookups share it, so an exhausted budget makes no lookup call', async () => {
  const ctx = callCtx({ LIVE_MAX_CALLS: '1' }); ctx.take();
  let n = 0;
  const r = await resolveDirect({ retailerName: 'Croma', productApi: 'https://serpapi.com/search.json?page_token=A' }, { SERPAPI_KEY: KEY }, async () => { n++; return ok({}); }, ctx);
  assert.equal(r, null); assert.equal(n, 0);
});

test('budget end to end: LIVE_MAX_CALLS=3 caps searches plus lookups for one comparison', async () => {
  const m = mock({ in: FE(), us: FE(), uk: FE(), ae: FE() });
  const { status } = await compare('Samsung Galaxy S24 FE 256GB', { m, acct: acctTok('ops-budget@example.test'), env: { LIVE_MAX_CALLS: '3' } });
  assert.equal(status, 200); assert.equal(m.paid(), 3);
});

test('budget end to end: default settings never exceed 12 paid calls even with extras, 5 markets and lookups', async () => {
  const m = mock({ in: FE(), us: FE(), uk: FE(), ae: FE(), de: FE() });
  const { status } = await compare('Samsung Galaxy S24 FE 256GB', { m, acct: acctTok('ops-budget2@example.test'), env: { LIVE_MARKETS: 'IN,US,GB,AE,DE', LIVE_EXTRA_QUERIES: 'refurbished,renewed' } });
  assert.equal(status, 200); assert.ok(m.paid() <= 12, String(m.paid()));
});

// ---------------------------------------------------------------- retry rules
const one = async (responses, env = {}) => {
  let i = 0; const ctx = callCtx(env);
  const r = await paidFetch('https://serpapi.com/search.json?q=x', ctx, async () => { const x = responses[Math.min(i++, responses.length - 1)]; if (x instanceof Error) throw x; return x; });
  return { r, n: i, ctx };
};
test('retry: a 5xx is retried once and the second answer is used', async () => {
  const { r, n, ctx } = await one([fail(502), ok({ shopping_results: [] })]);
  assert.equal(r.ok, true); assert.equal(n, 2); assert.equal(ctx.retries, 1); assert.equal(ctx.calls, 2);
});
test('retry: a network error is retried once', async () => {
  const { r, n } = await one([new TypeError('fetch failed'), ok({})]);
  assert.equal(r.ok, true); assert.equal(n, 2);
});
test('retry: a persistent 5xx gives up after one retry', async () => {
  const { r, n } = await one([fail(500)]);
  assert.equal(r.ok, false); assert.equal(n, 2); assert.match(r.error, /returned 500/);
});
test('retry: 4xx is never retried', async () => {
  const { r, n } = await one([fail(404), ok({})]);
  assert.equal(r.ok, false); assert.equal(n, 1);
});
test('retry: plan limit (429) and key rejection (401, 403) are never retried and are remembered as a trip', async () => {
  for (const [s, trip] of [[429, 'limit'], [401, 'key'], [403, 'key']]) {
    const { r, n, ctx } = await one([fail(s), ok({})]);
    assert.deepEqual([r.ok, n, r.trip, ctx.trip], [false, 1, trip, trip]);
  }
});
test('retry: a timeout is not retried (the deadline matters more)', async () => {
  const { r, n } = await one([Object.assign(new Error('t'), { name: 'TimeoutError' }), ok({})]);
  assert.equal(r.ok, false); assert.equal(n, 1); assert.match(r.error, /in time/);
});
test('retry: a retry is a paid call, so it needs budget too', async () => {
  const { r, n } = await one([fail(500), ok({})], { LIVE_MAX_CALLS: '1' });
  assert.equal(r.ok, false); assert.equal(n, 1);
});
test('a plan-limit message inside a 200 is a trip; "no results" inside a 200 is an empty answer', async () => {
  const a = await one([ok({ error: 'Your account has run out of searches.' })]);
  assert.deepEqual([a.r.ok, a.r.trip], [false, 'limit']);
  const b = await one([ok({ error: "Google hasn't returned any results for this query." })]);
  assert.equal(b.r.ok, true);
});

// ---------------------------------------------------------------- deadline and partial results
test('deadline: a market that never answers cannot hang the comparison', async () => {
  const env = { SERPAPI_KEY: KEY, LIVE_DEADLINE_MS: '300' }, t = Date.now();
  const r = await searchSerp('x', ['IN'], env, never, undefined, null, callCtx(env));
  assert.ok(Date.now() - t < 2000); assert.equal(r.coverage[0].ok, false); assert.match(r.coverage[0].error, /in time/);
});
test('deadline: a body that never finishes is also cut off', async () => {
  const env = { SERPAPI_KEY: KEY, LIVE_DEADLINE_MS: '300' };
  const r = await searchSerp('x', ['IN'], env, async () => ({ ok: true, status: 200, json: never }), undefined, null, callCtx(env));
  assert.match(r.coverage[0].error, /in time/);
});
test('partial results: one slow market and one failing market, the others still rank', async () => {
  const m = mock({ in: FE(), us: () => never(), uk: 500, ae: { shopping_results: [] } });
  const t = Date.now();
  const { status, j } = await compare('Samsung Galaxy S24 FE 256GB', { m, acct: acctTok('ops-partial@example.test'), env: { LIVE_DEADLINE_MS: '1500' } });
  assert.ok(Date.now() - t < 5000);
  assert.equal(status, 200); assert.ok(j.winner);
  assert.deepEqual(j.coverage.map((c) => [c.market, c.ok]), [['IN', true], ['US', false], ['GB', false], ['AE', true]]);
  assert.match(j.coverage[1].error, /in time/); assert.match(j.coverage[2].error, /returned 500/);
});

// ---------------------------------------------------------------- circuit breaker
test('breaker: a 429 next to successful markets is a burst, not a trip', async () => {
  const m = mock({ in: FE(), us: 429 }), ctx = callCtx({});
  await searchSerp('x', ['IN', 'US'], { SERPAPI_KEY: KEY }, m.fn, undefined, null, ctx);
  assert.equal(ctx.breaker, null);
});
test('breaker: every market refused opens it, and no later call is made in that comparison', async () => {
  const m = mock({ in: 429, us: 429 }), ctx = callCtx({});
  await searchSerp('x', ['IN', 'US'], { SERPAPI_KEY: KEY }, m.fn, undefined, null, ctx);
  assert.deepEqual([ctx.breaker, ctx.paused], ['limit', true]);
  assert.equal(await resolveDirect({ retailerName: 'A', productApi: 'https://serpapi.com/x' }, { SERPAPI_KEY: KEY }, m.fn, ctx), null);
  assert.equal(m.paid(), 2);
});
test('breaker state: stored for LIVE_BREAKER_SECONDS, then closes by itself', async () => {
  let t = Date.parse('2026-12-16T10:00:00Z'); const s = memoryStore(() => t), env = { SERPAPI_KEY: KEY, LIVE_BREAKER_SECONDS: '120' };
  assert.equal(await breakerState(s, env, t), null);
  await tripBreaker(s, env, 'key', t);
  assert.equal((await breakerState(s, env, t)).reason, 'key');
  assert.equal(await breakerState(s, { SERPAPI_KEY: 'fake-other-key' }, t), null); // a new key starts closed
  t += 121000; assert.equal(await breakerState(s, env, t), null);
  assert.deepEqual([breakerSeconds({}), breakerSeconds({ LIVE_BREAKER_SECONDS: '1' }), breakerSeconds({ LIVE_BREAKER_SECONDS: '99999' })], [300, 30, 3600]);
});
test('breaker end to end: key rejected everywhere gives a clear paused answer, then no calls at all until it closes', async () => {
  const env = { SERPAPI_KEY: 'fake-ops-key-breaker-1' };
  const first = await compare('Google Pixel 9 256GB', { m: mock({ in: 401, us: 401, uk: 401, ae: 401 }), env });
  assert.equal(first.status, 503); assert.equal(first.j.paused, true); assert.ok(first.j.retryAfter > 0); assert.match(first.j.error, /paused/);
  const m2 = mock({ in: FE() });
  const second = await compare('Samsung Galaxy S24 FE 256GB', { m: m2, env });
  assert.equal(second.status, 503); assert.equal(second.j.paused, true); assert.equal(m2.paid(), 0);
  const other = await compare('Samsung Galaxy S24 FE 256GB', { m: mock({ in: FE() }), env: { SERPAPI_KEY: 'fake-ops-key-breaker-2' } });
  assert.equal(other.status, 200); // a rotated key is not paused
});
test('breaker: cached results are still served while paused', async () => {
  const env = { SERPAPI_KEY: 'fake-ops-key-breaker-3', LIVE_MARKETS: 'IN' };
  assert.equal((await compare('Samsung Galaxy S24 FE 256GB', { m: mock({ in: FE() }), env, acct: acctTok('ops-brk3@example.test') })).status, 200);
  assert.equal((await compare('OnePlus 12 256GB', { m: mock({ in: 429 }), env })).status, 503);
  const m = mock({ in: FE() });
  const hit = await compare('Samsung Galaxy S24 FE 256GB', { m, env, fresh: false, acct: acctTok('ops-brk3b@example.test') });
  assert.equal(hit.status, 200); assert.equal(hit.j.cacheHit, true); assert.equal(m.paid(), 0);
});
test('breaker: a paused search does not use up a free account search', async () => {
  const env = { SERPAPI_KEY: 'fake-ops-key-breaker-4', FREE_ACCOUNT_SEARCHES: '2' }, tok = acctTok('ops-brk4@example.test');
  assert.equal((await compare('Google Pixel 9 256GB', { m: mock({ in: 429, us: 429, uk: 429, ae: 429 }), env, acct: tok })).status, 503);
  assert.equal((await compare('Google Pixel 9 256GB', { m: mock(), env, acct: tok })).status, 503);
  const env2 = { ...env, SERPAPI_KEY: 'fake-ops-key-breaker-5' };
  const a = await compare('Samsung Galaxy S24 FE 256GB', { m: mock({ in: FE() }), env: env2, acct: tok });
  assert.deepEqual(a.j.usage, { used: 1, limit: 2, plan: 'Free account' });
});

test('a failed lookup is not cached as "no page": the next comparison tries it again', async () => {
  const env = { LIVE_MARKETS: 'IN', SERPAPI_KEY: 'fake-ops-key-lookup' }, q = 'Samsung Galaxy S24 FE 256GB', fx = FE();
  const looks = (m) => m.calls.filter((u) => u.searchParams.get('engine') === 'google_immersive_product').length;
  const down = mock({ in: fx }); down.fn = ((inner) => async (url) => (new URL(url).searchParams.get('engine') === 'google_immersive_product' ? fail(503) : inner(url)))(down.fn);
  const wrap = { fn: async (url) => { down.calls.push(new URL(url)); return down.fn(url); }, calls: down.calls };
  await compare(q, { m: wrap, env, acct: acctTok('ops-look1@example.test') });
  const m2 = mock({ in: fx }); const r = await compare(q, { m: m2, env, acct: acctTok('ops-look2@example.test'), fresh: false });
  assert.ok(looks(m2) >= 1); assert.equal(r.j.winner.offer.directLink, true);
});

// ---------------------------------------------------------------- owner-only counters
test('paid calls are counted for the owner, and never appear in a user response', async () => {
  const before = (await call('stats?days=1', null, { method: 'GET', headers: { authorization: 'Bearer ' + ENV.ADMIN_TOKEN } })).j.paidCalls;
  const m = mock({ in: FE(), us: FE() });
  const r = await compare('Samsung Galaxy S24 FE 256GB', { m, acct: acctTok('ops-count@example.test'), env: { LIVE_MARKETS: 'IN,US' } });
  assert.ok(!/paidCalls|"calls"|budget/.test(r.text));
  const after = (await call('stats?days=1', null, { method: 'GET', headers: { authorization: 'Bearer ' + ENV.ADMIN_TOKEN } })).j.paidCalls;
  assert.equal(after.calls - before.calls, m.paid()); assert.equal(after.comparisons - before.comparisons, 1);
  assert.equal((await call('stats?days=1', null, { method: 'GET' })).status, 404); // owner only
});
test('paid-call report: totals, average and a per-comparison histogram', async () => {
  const s = memoryStore(), now = Date.parse('2026-12-16T10:00:00Z');
  await recordPaidCalls(s, { calls: 4 }, now); await recordPaidCalls(s, { calls: 12, skipped: 3, retries: 1, breaker: 'limit' }, now); await recordPaidCalls(s, { calls: 0 }, now);
  const r = await paidReport(s, 1, now);
  assert.deepEqual(r, { calls: 16, comparisons: 2, retries: 1, budgetHit: 1, breakerTrips: 1, perComparison: { 4: 1, 12: 1 }, avgPerComparison: 8 });
});

// ---------------------------------------------------------------- caching correctness
test('cache key: changing the markets or the extra queries is a different search', async () => {
  const tok = acctTok('ops-cache@example.test');
  await compare('Xiaomi 14 512GB', { m: mock({ in: FE() }), acct: tok, env: { LIVE_MARKETS: 'IN' } });
  const m1 = mock({ in: FE() }); const a = await compare('Xiaomi 14 512GB', { m: m1, acct: tok, fresh: false, env: { LIVE_MARKETS: 'IN,US' } });
  assert.equal(a.status, 200); assert.ok(m1.searches().length >= 2); // a cache hit would make no call
  const m2 = mock({ in: FE() }); const b = await compare('Xiaomi 14 512GB', { m: m2, acct: tok, fresh: false, env: { LIVE_MARKETS: 'IN', LIVE_EXTRA_QUERIES: 'refurbished' } });
  assert.equal(b.status, 200); assert.ok(m2.searches().length >= 1);
  const m3 = mock({ in: FE() }); await compare('Xiaomi 14 512GB', { m: m3, acct: tok, fresh: false, env: { LIVE_MARKETS: 'IN' } });
  assert.equal(m3.searches().length, 0); // same settings: the cached search is reused
});
test('cache key: nothing user-specific, so another visitor gets the cached listings free', async () => {
  const env = { LIVE_MARKETS: 'IN' };
  await compare('Samsung Galaxy S24 FE 256GB', { m: mock({ in: FE() }), acct: acctTok('ops-c1@example.test'), env });
  const m = mock({ in: FE() }); const r = await compare('Samsung Galaxy S24 FE 256GB', { m, fresh: false, env });
  assert.equal(r.j.cacheHit, true); assert.equal(m.searches().length, 0);
});
test('free account: a cache hit still counts and is still checked, and the third is refused before any paid call', async () => {
  const tok = acctTok('ops-free@example.test'), env = { FREE_ACCOUNT_SEARCHES: '2', LIVE_MARKETS: 'IN' };
  const a = await compare('Samsung Galaxy S24 FE 256GB', { m: mock({ in: FE() }), acct: tok, env });
  const b = await compare('Samsung Galaxy S24 FE 256GB', { m: mock({ in: FE() }), acct: tok, env, fresh: false });
  assert.equal(b.j.cacheHit, true); assert.deepEqual([a.j.usage.used, b.j.usage.used], [1, 2]);
  const m = mock({ in: FE() }); const c = await compare('Samsung Galaxy S24 FE 256GB', { m, acct: tok, env, fresh: false });
  assert.equal(c.status, 402); assert.equal(m.paid(), 0);
});
test('free account: a search with no results gives its reservation back', async () => {
  const tok = acctTok('ops-refund@example.test'), env = { FREE_ACCOUNT_SEARCHES: '2', LIVE_MARKETS: 'IN' };
  assert.equal((await compare('Nothing Phone 9 256GB', { m: mock(), acct: tok, env })).j.noMatch, true);
  assert.equal((await compare('Samsung Galaxy S24 FE 256GB', { m: mock({ in: FE() }), acct: tok, env })).j.usage.used, 1);
});
test('free account: 6 parallel requests cannot pass the 2-search quota or double count', async () => {
  const tok = acctTok('ops-race@example.test'), env = { FREE_ACCOUNT_SEARCHES: '2', LIVE_MARKETS: 'IN' };
  const rs = await Promise.all([1, 2, 3, 4, 5, 6].map(() => compare('Samsung Galaxy S24 FE 256GB', { m: mock({ in: FE() }), acct: tok, env })));
  const won = rs.filter((r) => r.status === 200);
  assert.equal(won.length, 2, rs.map((r) => r.status).join(',')); assert.ok(rs.filter((r) => r.status === 402).length === 4);
  assert.deepEqual(won.map((r) => r.j.usage.used).sort(), [1, 2]);
});

// ---------------------------------------------------------------- exchange rates
test('fx: cached for an hour, shared by concurrent callers, and the date label comes from the answer', async () => {
  resetRatesCache();
  let n = 0; const f = async () => { n++; return ok({ date: '2026-12-15', rates: { INR: 86.1, EUR: 0.95, GBP: 0.79 } }); };
  const t = Date.now();
  const [a, b] = await Promise.all([getRates(f, t), getRates(f, t)]);
  assert.equal(n, 1); assert.equal(a, b); assert.deepEqual([a.date, a.live, a.rates.INR, a.rates.AED], ['2026-12-15', true, 86.1, 3.6725]); assert.ok(a.fetchedAt);
  await getRates(f, t + 30 * 60000); assert.equal(n, 1);
  await getRates(f, t + 61 * 60000); assert.equal(n, 2);
  resetRatesCache();
});
test('fx: an unusable answer falls back to labelled sample rates, retried after a minute, never cached as live', async () => {
  resetRatesCache();
  let n = 0; const f = async () => { n++; return ok({ shopping_results: [] }); };
  const t = Date.now();
  assert.equal(await getRates(f, t), SAMPLE_RATES); await getRates(f, t + 30000); assert.equal(n, 1);
  await getRates(f, t + 61000); assert.equal(n, 2);
  resetRatesCache();
});

// ---------------------------------------------------------------- input and error hygiene
test('validation: prototype names, wrong types and malformed items get a 400 with one error shape, never a 500', async () => {
  const cases = [
    { query: 'x', dest: '__proto__' }, { query: 'x', dest: 'constructor' }, { query: 'x', dest: ['IN'] }, { query: 42, dest: 'IN' }, { query: { a: 1 }, dest: 'IN' },
    { dest: 'IN', offers: { a: 1 } }, { dest: 'IN', offers: [null] }, { dest: 'IN', offers: ['x'] },
    { dest: 'IN', offers: [{ url: 'https://a.example/x', price: 1, currency: 'USD', country: '__proto__' }] },
    { dest: 'IN', offers: [{ url: 'https://a.example/x', price: 1e300, currency: 'USD', country: 'US' }] },
    { dest: 'IN', offers: [{ url: 'https://a.example/x', price: 'Infinity', currency: 'USD', country: 'US' }] },
    { dest: 'IN', offers: [{ url: 'https://a.example/x', price: 10, returnDays: 'soon', currency: 'USD', country: 'US' }] },
    { dest: 'IN', offers: [{ url: 'https://a.example/' + 'x'.repeat(3000), price: 10, currency: 'USD', country: 'US' }] },
  ];
  for (const b of cases) {
    const r = await call('compare', b);
    assert.equal(r.status, 400, JSON.stringify(b)); assert.match(r.type, /json/); assert.equal(typeof r.j.error, 'string');
  }
  assert.equal((await call('compare', '[1,2]')).status, 400);
  const odd = await call('compare', { dest: 'US', offers: [{ url: 'https://a.example/x', price: 10, currency: 'USD', country: 'US', sellerType: '__proto__' }] }, { acct: acctTok('ops-val@example.test') });
  assert.equal(odd.status, 200); assert.equal([odd.j.winner, ...odd.j.held].filter(Boolean)[0].offer.sellerType, null); // unknown seller types become "not stated"
  const n = { n: 0 }, m = { fn: async () => { n.n++; return ok({}); } };
  const plan = await call('checkout', { plan: '__proto__', terms: true }, { m, acct: acctTok('ops-plan@example.test'), env: { STRIPE_SECRET_KEY: 'sk_test_FAKEOPSPLAN1234567' } });
  assert.equal(plan.status, 400); assert.equal(n.n, 0); // never sent to the payment provider
  assert.equal((await call('resolve', { type: 'name', value: { x: 1 } })).status, 200); // coerced to text, harmless
});
test('stats: odd day counts are clamped, not crashed', async () => {
  for (const d of ['-5', 'abc', '1e9']) assert.equal((await call('stats?days=' + d, null, { method: 'GET', headers: { authorization: 'Bearer ' + ENV.ADMIN_TOKEN } })).status, 200);
});
test('leaks: an upstream error that quotes the key is scrubbed before it reaches the browser', async () => {
  const stripeKey = 'sk_test_FAKEOPSFAKEOPS123456';
  const m = { fn: async () => ({ ok: false, status: 401, json: async () => ({ error: { message: `Invalid API Key provided: ${stripeKey} api_key=${KEY}` } }) }) };
  const r = await call('checkout', { plan: 'day', terms: true }, { m, acct: acctTok('ops-leak@example.test'), env: { STRIPE_SECRET_KEY: stripeKey } });
  assert.equal(r.status, 502); assert.ok(!r.text.includes(stripeKey) && !r.text.includes(KEY));
});
test('leaks: an unexpected error is logged through safeLog, scrubbed, and answered with a generic 500', async () => {
  const logged = [], orig = console.error; console.error = (...a) => logged.push(a.join(' '));
  try {
    const m = { fn: async () => { throw new Error(`feed down https://feed.example/?api_key=${KEY} token ${ENV.APP_SECRET}`); } };
    const r = await call('compare', { query: 'anything', dest: 'IN' }, { m, env: { SOURCE_MODE: 'feed', OFFERS_FEED_URL: 'https://feed.example/offers.json' } });
    assert.equal(r.status, 500); assert.deepEqual(r.j, { error: 'Something went wrong. Try again.' });
    const log = logged.join('\n');
    assert.match(log, /unexpected error/); assert.ok(!log.includes(KEY) && !log.includes(ENV.APP_SECRET));
  } finally { console.error = orig; }
});
test('leaks: breaker and budget answers carry no key, URL or internal address', async () => {
  const r = await compare('Google Pixel 9 256GB', { m: mock({ in: 403, us: 403, uk: 403, ae: 403 }), env: { SERPAPI_KEY: 'fake-ops-key-breaker-6' } });
  assert.equal(r.status, 503); assert.ok(!/fake-ops-key|serpapi|page_token|api_key/.test(r.text));
  const b = await compare('Samsung Galaxy S24 FE 256GB', { m: mock({ in: FE() }), acct: acctTok('ops-leak2@example.test'), env: { LIVE_MAX_CALLS: '1' } });
  assert.equal(b.status, 200); assert.ok(!/fake-ops|page_token|productApi|api_key/.test(b.text));
});

// ---------------------------------------------------------------- performance
test('performance: 400 offers rank in well under a second, with the same tie-break as a stable sort', () => {
  const R = { USD: 1, INR: 85, EUR: 0.92, GBP: 0.78, AED: 3.6725 }, C = { IN: 'INR', US: 'USD', GB: 'GBP', AE: 'AED', DE: 'EUR' }, cs = Object.keys(C);
  const offers = Array.from({ length: 400 }, (_, i) => ({ id: 'o' + i, retailerName: 'Shop ' + i, url: `https://shop${i}.example/p`, country: cs[i % 5], currency: C[cs[i % 5]],
    price: 100 + (i % 50), shipping: 5, sellerType: ['authorised_retailer', 'marketplace_unverified', 'brand_official'][i % 3], returnDays: 30, warrantyValidInDest: true, buyerProtection: true, rating: null, shipsToDest: true, source: 'live' }));
  const savings = Array.from({ length: 30 }, (_, i) => ({ host: `shop${i}.example`, kind: 'coupon', percent: 5, source: 'feed' }));
  compareOffers(offers, 'IN', R, { savings }); // warm up
  const t = performance.now(); const r = compareOffers(offers, 'IN', R, { savings }); const ms = performance.now() - t;
  assert.ok(ms < 1000, `${ms}ms`);
  assert.equal(r.winner.offer.id, 'o0'); // equal totals: the first offer wins, as before
  // every offer is accounted for: ranked, held, or counted as hidden (rupee prices far below the median), out of stock or forwarder-only
  const q = r.quality;
  assert.equal(r.others.length + r.held.length + 1 + q.hidden + q.outOfStock + q.forwarderOnly, 400);
});
