import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanOrder, cleanAddress, trackingUrl, orderHandlers, STATUSES } from '../lib/orders.js';

const ENV = { SUPABASE_URL: 'https://p.supabase.co', SUPABASE_ANON_KEY: 'anon' };
const UID = '11111111-2222-4333-8444-555555555555';
const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
const mk = (acctOk = true) => orderHandlers({ json, body: async (r) => r.json(), throttle: async () => {}, requireAccount: () => (acctOk ? { real: true } : null), token: () => (acctOk ? 'user.jwt.tok' : null) });
const req = (path, method = 'GET', b) => new Request('http://x/api/' + path, { method, headers: { 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
const rej = async (p) => { try { await p; return null; } catch (e) { return e; } };

test('order input is validated: https links only, sane totals, known statuses, tracking characters', () => {
  assert.throws(() => cleanOrder({ title: '' }), /required/);
  assert.throws(() => cleanOrder({ title: 'x', url: 'javascript:alert(1)' }), /https/);
  assert.throws(() => cleanOrder({ title: 'x', url: 'http://shop.test/a' }), /https/);
  assert.throws(() => cleanOrder({ title: 'x', landed_total: -5 }), /positive/);
  assert.throws(() => cleanOrder({ title: 'x', status: 'refunded' }), /Unknown status/);
  assert.throws(() => cleanOrder({ title: 'x', tracking_no: '1Z"><script>' }), /letters, digits/);
  assert.throws(() => cleanOrder({ title: 'x', carrier: 'evilpost' }), /Unknown carrier/);
  assert.throws(() => cleanOrder({ title: 'x'.repeat(201) }), /too long/);
  const ok = cleanOrder({ title: ' Dyson V8 \n', url: 'https://shop.test/p', landed_total: '12999.456', currency: 'inr', dest: 'in', status: 'placed', carrier: 'dhl', tracking_no: 'JD0146000', user_id: 'attacker', id: 'x' });
  assert.deepEqual(ok, { title: 'Dyson V8', seller: null, url: 'https://shop.test/p', landed_total: 12999.46, currency: 'INR', dest: 'IN', status: 'placed', carrier: 'dhl', tracking_no: 'JD0146000' });
  assert.ok(!('user_id' in ok) && !('id' in ok)); // the owner is set by the database from the token, never by the caller
  assert.deepEqual(STATUSES.length, 7);
});

test('tracking links only ever use the carrier page and an encoded number', () => {
  assert.equal(trackingUrl('dhl', 'JD0146000'), 'https://www.dhl.com/global-en/home/tracking.html?tracking-id=JD0146000');
  assert.equal(trackingUrl('other', 'JD0146000'), null);
  assert.equal(trackingUrl('dhl', '../../x'), null);
  assert.equal(trackingUrl('nope', 'JD0146000'), null);
});

test('address input is validated and trimmed', () => {
  assert.throws(() => cleanAddress({ name: 'A', line1: 'b', city: 'c', postal: '1', country: 'India' }), /2-letter/);
  assert.throws(() => cleanAddress({ name: '', line1: 'b', city: 'c', postal: '1', country: 'IN' }), /required/);
  assert.throws(() => cleanAddress({ name: 'A', line1: 'b', city: 'c', postal: '1', country: 'IN', phone: '<b>' }), /Phone/);
  assert.equal(cleanAddress({ name: ' Asha Rao ', line1: '12 MG Road', city: 'Pune', postal: '411001', country: 'in', phone: '+91 98765 43210' }).country, 'IN');
});

test('orders talk to the database with the USER token, create a timeline event, and never leak raw database errors', async () => {
  const real = globalThis.fetch, calls = [];
  try {
    globalThis.fetch = async (url, o) => {
      calls.push({ url: String(url), method: o.method, auth: o.headers.authorization, key: o.headers.apikey, body: o.body });
      if (String(url).includes('/orders') && o.method === 'POST') return json([{ id: UID, title: 'Dyson', status: 'planned', carrier: null }], 201);
      return json([], 201);
    };
    const h = mk();
    const r = await h.orders(req('orders', 'POST', { title: 'Dyson', user_id: 'attacker' }), ENV);
    const j = await r.json(); assert.equal(j.order.label, 'Planned');
    assert.ok(calls.every((c) => c.auth === 'Bearer user.jwt.tok' && c.key === 'anon'));
    assert.ok(!calls[0].body.includes('attacker'));
    assert.ok(calls[1].url.endsWith('/order_events') && JSON.parse(calls[1].body).order_id === UID);

    globalThis.fetch = async () => json({ message: 'relation "orders" internal detail', code: '42P01' }, 404);
    assert.match((await rej(h.orders(req('orders'), ENV))).message, /not set up yet/);
    globalThis.fetch = async () => json({ message: 'password authentication failed for user secret_db_user' }, 500);
    const e = await rej(h.orders(req('orders'), ENV)); assert.doesNotMatch(e.message, /secret_db_user|password/); assert.equal(e.status, 502);
    globalThis.fetch = async () => json({}, 401); assert.equal((await rej(h.orders(req('orders'), ENV))).status, 401);
  } finally { globalThis.fetch = real; }
});

test('updating an order: a status change writes a timeline event, tracking gets a carrier link, bad ids are refused', async () => {
  const real = globalThis.fetch, calls = [];
  try {
    globalThis.fetch = async (url, o) => {
      calls.push({ url: String(url), method: o.method, body: o.body });
      if (o.method === 'GET') return json([{ id: UID, status: 'placed' }]);
      if (o.method === 'PATCH') return json([{ id: UID, status: 'shipped', carrier: 'dhl', tracking_no: 'JD0146000' }]);
      return json([], 201);
    };
    const h = mk();
    const j = await (await h.order(req('order?id=' + UID, 'POST', { status: 'shipped', carrier: 'dhl', tracking_no: 'JD0146000', note: 'Left Dubai' }), ENV)).json();
    assert.equal(j.order.trackUrl, 'https://www.dhl.com/global-en/home/tracking.html?tracking-id=JD0146000');
    const ev = calls.find((c) => c.url.endsWith('/order_events')); assert.deepEqual([JSON.parse(ev.body).status, JSON.parse(ev.body).note], ['shipped', 'Left Dubai']);
    assert.equal((await rej(h.order(req('order?id=1;drop table orders', 'POST', { status: 'shipped' }), ENV))).status, 400);
    const none = calls.length; await h.order(req('order?id=' + UID, 'POST', { notes: 'same status' }), ENV); // no status change and no note: no event
    assert.equal(calls.slice(none).filter((c) => c.url.endsWith('/order_events')).length, 0);
  } finally { globalThis.fetch = real; }
});

test('orders need a verified signed-in account, and the database being switched on', async () => {
  assert.equal((await rej(mk(false).orders(req('orders'), ENV))).status, 401);
  assert.equal((await rej(mk().orders(req('orders'), {}))).status, 503);
  assert.equal((await rej(mk().addresses(req('addresses', 'PUT'), ENV))).status, 405);
});

test('addresses: capped at five per account, delete needs a real id', async () => {
  const real = globalThis.fetch;
  try {
    globalThis.fetch = async (u, o) => (o.method === 'GET' ? json(Array.from({ length: 5 }, (_, i) => ({ id: String(i) }))) : json([{ id: UID }], 201));
    const h = mk();
    assert.match((await rej(h.addresses(req('addresses', 'POST', { name: 'A', line1: 'b', city: 'c', postal: '1', country: 'IN' }), ENV))).message, /up to 5/);
    assert.equal((await rej(h.addresses(req('addresses?id=nope', 'DELETE'), ENV))).status, 400);
  } finally { globalThis.fetch = real; }
});

import { importQuote, ORIGINS } from '../lib/importguide.js';
import { SAMPLE_RATES } from '../lib/fx.js';
const RATES = SAMPLE_RATES;

test('import to India: breakdown adds duty and IGST on top, says it is an estimate, and never claims Landed does the import', () => {
  const q = importQuote({ price: 100, currency: 'USD', shipping: 20, origin: 'US', category: 'audio' }, RATES);
  const keys = q.landed.lines.map((l) => l.key);
  assert.deepEqual(keys, ['goods', 'shipping', 'duty', 'tax']);
  assert.ok(q.landed.total > q.landed.lines[0].amount + q.landed.lines[1].amount);
  assert.ok(q.extraOverItem > 0 && q.extraPercent > 0);
  assert.equal(q.weDoItForYou, false); assert.match(q.weDoItNote, /does not buy, ship, forward or clear/);
  assert.match(q.disclaimer, /not a customs ruling/);
  assert.ok(q.landed.lines.find((l) => l.key === 'duty').note.length > 10);
  for (const o of Object.keys(ORIGINS)) assert.ok(importQuote({ price: 50, currency: 'USD', origin: o }, RATES).landed.imported);
});

test('import quote refuses nonsense input', () => {
  for (const b of [{ price: 0, origin: 'US' }, { price: -1, origin: 'US' }, { price: 10, origin: 'FR' }, { price: 10, currency: 'XXX', origin: 'US' }, { price: 10, shipping: -2, origin: 'US' }, { price: 10, origin: 'US', category: 'weapons' }, { price: 'abc', origin: 'US' }])
    assert.throws(() => importQuote(b, RATES), (e) => e.status === 400);
});

import { route } from '../lib/router.js';
test('through the real router: import cost works without an account, orders refuse anonymous callers, no raw errors', async () => {
  const E = { SOURCE_MODE: 'none', APP_SECRET: 'orders-secret-orders-secret', SUPABASE_URL: '', SUPABASE_ANON_KEY: '' };
  const post = (p, b) => route(new Request('http://x/api/' + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.77' }, body: JSON.stringify(b) }), E);
  const ok = await post('importcost', { price: 200, currency: 'USD', shipping: 15, origin: 'AE', category: 'audio' });
  assert.equal(ok.status, 200); const j = await ok.json(); assert.equal(j.weDoItForYou, false); assert.ok(j.landed.total > 0);
  assert.equal((await post('importcost', { price: -1, origin: 'US' })).status, 400);
  assert.equal((await route(new Request('http://x/api/importcost'), E)).status, 405);
  for (const p of ['orders', 'addresses']) assert.equal((await route(new Request('http://x/api/' + p, { headers: { 'x-forwarded-for': '198.51.100.78' } }), E)).status, 401);
});
