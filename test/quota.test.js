import test from 'node:test';
import assert from 'node:assert/strict';
import { route } from '../lib/router.js';
import { signToken } from '../lib/plans.js';

const ENV = { SOURCE_MODE: 'demo', METER_DEMO: '1', APP_SECRET: 'quota-secret-quota-secret' };
const acct = (email, real = true) => signToken({ kind: 'acct', email, real, exp: Date.now() + 1e9 }, ENV.APP_SECRET);
const S = (q, headers, env = ENV, extra = {}) => route(new Request('http://x/api/compare', { method: 'POST', headers: { 'x-forwarded-for': '198.51.100.51', ...headers }, body: JSON.stringify({ query: q, dest: 'IN', ...extra }) }), env);

test('a verified account gets exactly 2 free searches for the life of the account, then is asked to buy a pass', async () => {
  const h = { authorization: 'Bearer ' + acct('quota-a@x.co') };
  const a = await S('aurora free1', h), b = await S('aurora free2', h);
  assert.deepEqual([a.status, b.status], [200, 200]);
  const ja = await a.json(), jb = await b.json();
  assert.deepEqual([ja.usage.used, ja.usage.limit, jb.usage.used, jb.usage.plan], [1, 2, 2, 'Free account']);
  const c = await S('aurora free3', h);
  assert.equal(c.status, 402); const jc = await c.json();
  assert.equal(jc.needsPlan, true); assert.match(jc.error, /2 free searches.*pass/);
  assert.equal((await S('aurora free1', h)).status, 402); // repeating a cached search does not get around it
});

test('the limit belongs to the account, not the browser or the network', async () => {
  const hB = { authorization: 'Bearer ' + acct('quota-b@x.co') };
  assert.equal((await S('aurora b1', hB)).status, 200); // a different account has its own 2
  const hA = { authorization: 'Bearer ' + acct('quota-a@x.co') };
  assert.equal((await S('aurora other-ip', { ...hA, 'x-forwarded-for': '203.0.113.99' })).status, 402); // same account, new device and IP: still out
});

test('a pass holder is not held to the free limit, and own-offer comparisons never use it', async () => {
  const hA = { authorization: 'Bearer ' + acct('quota-a@x.co'), 'x-plan-token': signToken({ plan: 'day', sid: 'cs_test_quotapass', exp: Date.now() + 1e9 }, ENV.APP_SECRET) };
  assert.equal((await S('aurora paid1', hA)).status, 200);
  const hC = { authorization: 'Bearer ' + acct('quota-c@x.co') };
  const own = [{ url: 'https://a.test/x', price: 100, currency: 'USD', country: 'US' }];
  for (let i = 0; i < 4; i++) assert.equal((await S('mine', hC, ENV, { offers: own })).status, 200);
  assert.equal((await S('aurora c1', hC)).status, 200); // still has both free searches
});

test('unverified accounts do not get the account quota, and the network brake slows mass sign-ups', async () => {
  const env = { ...ENV, FREE_ACCOUNT_IP_DAILY: '2' };
  const ip = { 'x-forwarded-for': '198.51.100.77' };
  const r1 = await S('aurora ip1', { ...ip, authorization: 'Bearer ' + acct('quota-d1@x.co') }, env);
  const r2 = await S('aurora ip2', { ...ip, authorization: 'Bearer ' + acct('quota-d2@x.co') }, env);
  const r3 = await S('aurora ip3', { ...ip, authorization: 'Bearer ' + acct('quota-d3@x.co') }, env);
  assert.deepEqual([r1.status, r2.status, r3.status], [200, 200, 429]); assert.match((await r3.json()).error, /new accounts/);
  const anon = await S('aurora anon1', { 'x-forwarded-for': '198.51.100.78', authorization: 'Bearer ' + acct('quota-e@x.co', false) });
  assert.equal(anon.status, 200); assert.notEqual((await anon.json()).usage?.plan, 'Free account'); // unverified: no account quota, only the daily network limit
});
