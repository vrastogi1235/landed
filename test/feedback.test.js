import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryStore } from '../lib/store.js';
import { rate, summary } from '../lib/feedback.js';
import { route } from '../lib/router.js';
import { signToken } from '../lib/plans.js';

test('ratings: one per account, 1 to 5 only, hidden until 10 real ratings, average is exact', async () => {
  const s = memoryStore();
  await assert.rejects(rate(s, 'a@x.co', 6), /1 to 5/); await assert.rejects(rate(s, 'a@x.co', 4.5), /1 to 5/);
  await rate(s, 'a@x.co', 5);
  await assert.rejects(rate(s, 'a@x.co', 1), /already rated/);
  assert.equal(await summary(s), null);
  for (let i = 0; i < 8; i++) await rate(s, `u${i}@x.co`, 4);
  assert.equal(await summary(s), null); // 9 ratings, still hidden
  await rate(s, 'last@x.co', 3);
  assert.deepEqual(await summary(s), { avg: 4, count: 10 }); // (5 + 8*4 + 3) / 10
  assert.ok(!JSON.stringify([...Object.keys(s)]).includes('@'));
});

test('the API refuses ratings from unverified demo accounts and when no durable store exists', async () => {
  const env = { APP_SECRET: 'secret-secret-secret' };
  const mk = (real) => signToken({ kind: 'acct', email: 'a@x.co', real, exp: Date.now() + 1e9 }, env.APP_SECRET);
  const go = (tok) => route(new Request('http://x/api/feedback', { method: 'POST', headers: { authorization: 'Bearer ' + tok, 'x-forwarded-for': '203.0.113.5' }, body: JSON.stringify({ stars: 5 }) }), env);
  assert.equal((await go(mk(false))).status, 403);
  assert.equal((await go(mk(true))).status, 403); // memory store is not durable
  assert.equal((await route(new Request('http://x/api/feedback', { method: 'POST', body: '{"stars":5}' }), env)).status, 403);
});

test('with no price source connected the API says so instead of inventing results', async () => {
  const r = await route(new Request('http://x/api/compare', { method: 'POST', body: JSON.stringify({ query: 'anything', dest: 'IN' }) }), { SOURCE_MODE: 'none' });
  const j = await r.json();
  assert.equal(j.unavailable, true); assert.ok(!j.winner && !j.others);
});
