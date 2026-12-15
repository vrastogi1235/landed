import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryStore, upstashStore, anonId } from '../lib/store.js';
import { meter, cached, limitsFor } from '../lib/limits.js';
import { route } from '../lib/router.js';

test('memory store counts, expires, and never keeps a raw ip in the id', async () => {
  let t = 1000; const s = memoryStore(() => t);
  assert.equal(await s.incr('k', 10), 1); assert.equal(await s.incr('k', 10), 2);
  t += 11000; assert.equal(await s.incr('k', 10), 1);
  assert.ok(!anonId('203.0.113.9', 'salt').includes('203')); assert.equal(anonId('a', 's'), anonId('a', 's')); assert.notEqual(anonId('a', 's'), anonId('b', 's'));
});

test('meter: daily limit differs for anon and account, monthly ceiling stops everyone, photos have their own bucket', async () => {
  const L = { anon: 2, account: 3, monthly: 5, photosDaily: 1 }, now = Date.parse('2026-12-15T10:00:00Z');
  const s = memoryStore(() => now);
  assert.equal((await meter(s, { id: 'a', signedIn: false, limits: L, now })).ok, true);
  assert.equal((await meter(s, { id: 'a', signedIn: false, limits: L, now })).ok, true);
  const third = await meter(s, { id: 'a', signedIn: false, limits: L, now });
  assert.deepEqual([third.ok, third.reason, third.limit], [false, 'daily', 2]);
  assert.equal((await meter(s, { id: 'u', signedIn: true, limits: L, now })).limit, 3);
  assert.equal((await meter(s, { id: 'p', signedIn: true, limits: L, now, kind: 'photo' })).ok, true);
  assert.equal((await meter(s, { id: 'p', signedIn: true, limits: L, now, kind: 'photo' })).ok, false);
  const s2 = memoryStore(() => now); let r;
  for (const id of ['1', '2', '3', '4', '5', '6']) r = await meter(s2, { id, signedIn: false, limits: L, now });
  assert.deepEqual([r.ok, r.reason], [false, 'monthly']);
  assert.equal((await meter(s2, { id: '9', signedIn: false, limits: L, now: Date.parse('2027-01-02T00:00:00Z') })).ok, true);
});

test('cache: second identical call is a hit and does not run the source again', async () => {
  const s = memoryStore(); let calls = 0;
  const fn = async () => { calls++; return { offers: [1] }; };
  assert.equal((await cached(s, 'k', 60, fn)).hit, false);
  const b = await cached(s, 'k', 60, fn);
  assert.deepEqual([b.hit, b.value, calls], [true, { offers: [1] }, 1]);
});

test('upstash store speaks the REST command format and sets expiry on first increment', async () => {
  const seen = []; let n = 0;
  const f = async (url, o) => { seen.push(JSON.parse(o.body)); return { ok: true, json: async () => ({ result: ++n === 1 ? 1 : 'OK' }) }; };
  const s = upstashStore('https://x.upstash.io', 'tok', f);
  assert.equal(await s.incr('k', 60), 1);
  assert.deepEqual(seen, [['INCR', 'k'], ['EXPIRE', 'k', 60]]);
  await assert.rejects(upstashStore('u', 't', async () => ({ ok: false, status: 500, json: async () => ({ error: 'bad' }) })).get('k'), /Store error/);
});

test('limits read env with safe defaults', () => {
  assert.deepEqual(limitsFor({}), { anon: 2, freeAccount: 2, freeAccountIpDaily: 6, account: 100, monthly: 2000, photosDaily: 30 });
  assert.equal(limitsFor({ FREE_DAILY_SEARCHES: '2' }).anon, 2);
});

test('end to end: anonymous searches hit the daily cap, repeats come from cache and are free', async () => {
  const env = { METER_DEMO: '1', FREE_DAILY_SEARCHES: '2', SOURCE_MODE: 'demo' };
  const call = (q) => route(new Request('http://x/api/compare', { method: 'POST', headers: { 'x-forwarded-for': '198.51.100.7' }, body: JSON.stringify({ query: q, dest: 'IN' }) }), env);
  const a = await call('aurora one'), b = await call('aurora two'), again = await call('aurora one'), c = await call('aurora three');
  assert.deepEqual([a.status, b.status, again.status, c.status], [200, 200, 200, 429]);
  const ja = await a.json(), jr = await again.json();
  assert.deepEqual([ja.usage.used, ja.cacheHit, jr.cacheHit, jr.usage], [1, false, true, null]);
  assert.match((await c.json()).error, /free account/);
});
