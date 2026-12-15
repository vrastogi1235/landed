import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryStore } from '../lib/store.js';
import { refCode, ensureCode, recordJoin, recordOrder, referralStats, percentFor, REF_RE } from '../lib/referral.js';
import { cleanEvent, record, report, deviceFromUA, sourceOf, adminOk } from '../lib/analytics.js';
import { route } from '../lib/router.js';
import { signToken } from '../lib/plans.js';

test('pass quotas are enforced: day pass 10 searches, then a clear refusal; no account needed to see full results', async () => {
  const env = { METER_DEMO: '1', SOURCE_MODE: 'demo', APP_SECRET: 'quota-secret-quota-secret' };
  const tok = signToken({ plan: 'day', sid: 'cs_test_quota1', exp: Date.now() + 1e9 }, env.APP_SECRET);
  const go = (q) => route(new Request('http://x/api/compare', { method: 'POST', headers: { 'x-plan-token': tok, 'x-forwarded-for': '203.0.113.77' }, body: JSON.stringify({ query: q, dest: 'IN' }) }), env);
  let last;
  for (let i = 1; i <= 10; i++) { last = await go('aurora quota ' + i); assert.equal(last.status, 200, 'search ' + i); }
  const j = await last.json();
  assert.deepEqual([j.usage.used, j.usage.limit, j.gated], [10, 10, undefined]);
  const over = await go('aurora quota 11');
  assert.equal(over.status, 429); assert.match((await over.json()).error, /all 10 searches/);
  assert.equal((await go('aurora quota 3')).status, 200); // repeats come from cache and are free
});

test('referral: code is stable and well formed; credit only after a paid order; once per buyer and per session; never self', async () => {
  const s = memoryStore(), secret = 'sec', code = refCode('Ref@x.co', secret);
  assert.match(code, REF_RE); assert.equal(code, refCode('ref@x.co', secret)); assert.notEqual(code, refCode('other@x.co', secret));
  assert.equal(await ensureCode(s, 'ref@x.co', secret), code);
  assert.equal(await recordJoin(s, code, 'ref@x.co', secret), false); // cannot refer yourself
  assert.equal(await recordJoin(s, code, 'friend@x.co', secret), true);
  assert.equal(await recordJoin(s, code, 'friend@x.co', secret), false); // once
  assert.equal(await recordJoin(s, 'AAAAAAAA', 'z@x.co', secret), false); // unknown code
  assert.deepEqual(await referralStats(s, code), { joins: 1, orders: 0, creditCents: 0 }); // joined, no order yet, no money
  assert.equal(await recordOrder(s, { code, buyer: 'b1', sid: 'cs1', cents: 499, percent: 20 }), 100);
  assert.equal(await recordOrder(s, { code, buyer: 'b1', sid: 'cs2', cents: 499, percent: 20 }), 0); // same buyer again
  assert.equal(await recordOrder(s, { code, buyer: 'b2', sid: 'cs1', cents: 499, percent: 20 }), 0); // same session replayed
  assert.equal(await recordOrder(s, { code: 'AAAAAAAA', buyer: 'b3', sid: 'cs3', cents: 499, percent: 20 }), 0);
  assert.deepEqual(await referralStats(s, code), { joins: 1, orders: 1, creditCents: 100 });
  assert.equal(percentFor({}), 20); assert.equal(percentFor({ REFERRAL_PERCENT: '90' }), 50);
});

test('referral API is closed to unverified accounts and when no shared store exists', async () => {
  const env = { APP_SECRET: 'r-secret-r-secret-r' };
  const tok = (real) => signToken({ kind: 'acct', email: 'a@x.co', real, exp: Date.now() + 1e9 }, env.APP_SECRET);
  for (const real of [false, true]) assert.equal((await route(new Request('http://x/api/referral', { headers: { authorization: 'Bearer ' + tok(real) } }), env)).status, 403);
});

test('analytics: device, source and buckets come from allow-lists; junk is dropped; nothing personal is stored', async () => {
  const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1';
  assert.deepEqual(deviceFromUA(ua), { dev: 'mobile', os: 'iOS', br: 'Safari' });
  assert.equal(deviceFromUA('Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537').br, 'Chrome');
  assert.equal(sourceOf('www.google.co.in', '', false), 'google'); assert.equal(sourceOf('', '', false), 'direct');
  assert.equal(sourceOf('evil.example', '', false), 'other'); assert.equal(sourceOf('', '', true), 'referral');
  assert.equal(cleanEvent({ t: '__proto__' }, ua, 'IN', ['day']), null);
  const e = cleanEvent({ t: 'search', w: 390, ms: 1500, res: 'ok', plan: 'day', email: 'a@b.co', q: 'secret product', evil: 'x' }, ua, 'IN', ['day', 'week']);
  assert.deepEqual(e.dims, { ev: 'search', dev: 'mobile', os: 'iOS', br: 'Safari', src: 'direct', cc: 'IN', scr: 'phone under 480px', lat: '1 to 2s', res: 'ok', plan: 'day' });
  assert.equal(cleanEvent({ t: 'view', res: 'hax', plan: 'nope', load: -5 }, ua, 'zz', []).dims.cc, 'unknown');
  const s = memoryStore(), now = Date.parse('2026-12-15T10:00:00Z');
  await record(s, e, now); await record(s, cleanEvent({ t: 'search', ms: 500 }, ua, 'IN', []), now);
  const r = await report(s, 1, now);
  assert.equal(r.dims.ev.search, 2); assert.equal(r.dims.dev.mobile, 2); assert.equal(r.avgSearchWaitMs, 1000);
  assert.ok(!JSON.stringify(r).includes('secret product') && !JSON.stringify(r).includes('a@b.co'));
});

test('stats are private: no token, wrong token or a short token all get 404; events honour Do Not Track', async () => {
  const env = { ADMIN_TOKEN: 'a-long-admin-token-123' };
  assert.equal(adminOk(new Request('http://x', { headers: { authorization: 'Bearer a-long-admin-token-123' } }), env), true);
  assert.equal(adminOk(new Request('http://x', { headers: { authorization: 'Bearer a-long-admin-token-124' } }), env), false);
  assert.equal(adminOk(new Request('http://x', { headers: { authorization: 'Bearer short' } }), { ADMIN_TOKEN: 'short' }), false);
  assert.equal((await route(new Request('http://x/api/stats'), env)).status, 404);
  assert.equal((await route(new Request('http://x/api/stats', { headers: { authorization: 'Bearer wrong' } }), env)).status, 404);
  assert.equal((await route(new Request('http://x/api/stats', { headers: { authorization: 'Bearer a-long-admin-token-123' } }), env)).status, 200);
  assert.equal((await route(new Request('http://x/api/event', { method: 'POST', headers: { dnt: '1' }, body: '{"t":"view"}' }), {})).status, 204);
});
