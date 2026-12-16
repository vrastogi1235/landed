import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { route } from '../lib/router.js';
import { signToken, stripeParams, PLANS, peekToken, verifyToken } from '../lib/plans.js';

const ENV = { SOURCE_MODE: 'demo', METER_DEMO: '1', APP_SECRET: 'billing-secret-billing-secret', STRIPE_SECRET_KEY: 'sk_test_FAKEBILLING123456', SUPABASE_URL: 'https://p.supabase.co', SUPABASE_ANON_KEY: 'k' };
const DAY = 86400000;
const acct = () => signToken({ kind: 'acct', email: 'bill@x.co', real: true, exp: Date.now() + 1e9 }, ENV.APP_SECRET);
const pass = (extra = {}) => signToken({ plan: 'week', sid: 'cs_test_bill1', exp: Date.now() + 5 * DAY, ...extra }, ENV.APP_SECRET);
const call = (path, { method = 'GET', headers = {}, body, env = ENV } = {}) => route(new Request('http://x/api/' + path, { method, headers: { 'x-forwarded-for': '198.51.100.120', ...headers }, body: body ? JSON.stringify(body) : undefined }), env);

test('checkout: auto-renew is a real subscription with the right interval, and off by default', () => {
  const on = stripeParams('week', { successUrl: 's', cancelUrl: 'c', meta: { buyer: 'b1' }, autoRenew: true });
  assert.deepEqual([on.get('mode'), on.get('line_items[0][price_data][recurring][interval]'), on.get('subscription_data[metadata][plan]'), on.get('subscription_data[metadata][buyer]')], ['subscription', 'week', 'week', 'b1']);
  assert.equal(stripeParams('day', { successUrl: 's', cancelUrl: 'c', autoRenew: true }).get('line_items[0][price_data][recurring][interval]'), 'day');
  const off = stripeParams('week', { successUrl: 's', cancelUrl: 'c' });
  assert.deepEqual([off.get('mode'), off.get('line_items[0][price_data][recurring][interval]')], ['payment', null]);
});

const stripeMock = (sessionObj, subObj) => async (url, opts) => {
  const u = String(url);
  if (u.includes('/checkout/sessions/')) return { ok: true, json: async () => sessionObj };
  if (u.includes('/subscriptions/')) { if (opts?.method === 'POST') { stripeMock.last = { url: u, body: String(opts.body) }; return { ok: true, json: async () => ({ ...subObj, cancel_at_period_end: String(opts.body).includes('cancel_at_period_end=true') }) }; } return { ok: true, json: async () => subObj }; }
  return { ok: false, status: 500, json: async () => ({}) };
};

test('a renewing pass follows the subscription: each paid renewal extends access; an ended subscription is refused', async () => {
  const real = globalThis.fetch;
  try {
    const periodEnd = Math.floor((Date.now() + 6 * DAY) / 1000), sess = { id: 'cs_test_sub1', mode: 'subscription', subscription: 'sub_ABC123', payment_status: 'paid', created: Math.floor(Date.now() / 1000), metadata: { plan: 'week' }, amount_total: 499 };
    globalThis.fetch = stripeMock(sess, { id: 'sub_ABC123', status: 'active', cancel_at_period_end: false, current_period_end: periodEnd });
    const j = await (await call('session?id=cs_test_sub1')).json();
    assert.deepEqual([j.recurring, j.autoRenew, j.exp], [true, true, periodEnd * 1000 + 6 * 3600000]);
    const t = verifyToken(j.token, ENV.APP_SECRET);
    assert.deepEqual([t.sub, t.per, t.sid], ['sub_ABC123', periodEnd, 'cs_test_sub1']);
    // newer Stripe versions keep the period on the item
    globalThis.fetch = stripeMock(sess, { id: 'sub_ABC123', status: 'active', cancel_at_period_end: true, items: { data: [{ current_period_end: periodEnd }] } });
    const k = await (await call('session?id=cs_test_sub1')).json(); assert.deepEqual([k.autoRenew, k.exp], [false, periodEnd * 1000 + 6 * 3600000]);
    globalThis.fetch = stripeMock(sess, { id: 'sub_ABC123', status: 'canceled', current_period_end: periodEnd });
    assert.equal((await call('session?id=cs_test_sub1')).status, 402);
    globalThis.fetch = stripeMock({ ...sess, subscription: '../../v1/customers' }, {});
    assert.equal((await call('session?id=cs_test_sub1')).status, 200); // a malformed id is never used to build a Stripe URL: it falls back to a one-time pass
  } finally { globalThis.fetch = real; }
});

test('a renewing pass gets a fresh search quota every period, and a one-time pass keeps its single quota', async () => {
  const search = (tok, q) => call('compare', { method: 'POST', headers: { 'x-plan-token': tok }, body: { query: q, dest: 'IN' } });
  const p1 = pass({ sid: 'cs_test_per', sub: 'sub_X1', per: 1000 }), p2 = pass({ sid: 'cs_test_per', sub: 'sub_X1', per: 2000 });
  for (let i = 0; i < 30; i++) assert.equal((await search(p1, 'aurora per1 ' + i)).status, 200);
  assert.equal((await search(p1, 'aurora per1 over')).status, 429); // period 1 used up
  assert.equal((await search(p2, 'aurora per2 first')).status, 200); // the renewed period starts fresh
});

test('billing page data: days left, status, searches, and renewal flags come from the signed pass', async () => {
  const get = async (p) => (await (await call('billing', { headers: { 'x-plan-token': p } })).json()).pass;
  const a = await get(pass({ exp: Date.now() + 5 * DAY - 1000 }));
  assert.deepEqual([a.name, a.cents, a.searches, a.daysLeft, a.status, a.recurring, a.autoRenew], ['Weekly pass', 499, 30, 5, 'active', false, null]);
  assert.equal((await get(pass({ exp: Date.now() + 20 * 3600000 }))).status, 'expiring');
  const gone = await get(pass({ exp: Date.now() - 2 * DAY }));
  assert.deepEqual([gone.status, gone.daysLeft], ['expired', 0]); // an ended pass is still shown, so it can be renewed
  assert.equal((await (await call('billing', { headers: { 'x-plan-token': 'forged.token' } })).json()).pass, null); // forged: no plan shown
  assert.equal((await (await call('billing')).json()).pass, null);
  assert.ok(peekToken(pass(), ENV.APP_SECRET) && !peekToken(pass(), 'other-secret'));
});

test('billing for a renewing pass reads Stripe for the renewal date and auto-renew state', async () => {
  const real = globalThis.fetch;
  try {
    const per = Math.floor((Date.now() + 3 * DAY) / 1000);
    globalThis.fetch = stripeMock({}, { id: 'sub_B1', status: 'active', cancel_at_period_end: false, current_period_end: per });
    const tok = pass({ sub: 'sub_B1', per, exp: per * 1000 + 6 * 3600000 });
    const p = (await (await call('billing', { headers: { 'x-plan-token': tok } })).json()).pass;
    assert.deepEqual([p.recurring, p.autoRenew, p.endsAt, p.daysLeft], [true, true, per * 1000, 3]);
    globalThis.fetch = stripeMock({}, { id: 'sub_B1', status: 'active', cancel_at_period_end: true, current_period_end: per });
    assert.equal((await (await call('billing', { headers: { 'x-plan-token': tok } })).json()).pass.autoRenew, false);
  } finally { globalThis.fetch = real; }
});

test('turning auto-renew off or on: needs the account and a renewing pass, sends the exact change to Stripe', async () => {
  const real = globalThis.fetch;
  try {
    const per = Math.floor((Date.now() + 3 * DAY) / 1000), tok = pass({ sub: 'sub_B2', per });
    globalThis.fetch = stripeMock({}, { id: 'sub_B2', status: 'active', current_period_end: per });
    const go = (on, h = { authorization: 'Bearer ' + acct(), 'x-plan-token': tok }) => call('autorenew', { method: 'POST', headers: h, body: { on } });
    const off = await go(false); assert.equal(off.status, 200); assert.equal((await off.json()).autoRenew, false);
    assert.ok(stripeMock.last.url.endsWith('/subscriptions/sub_B2') && stripeMock.last.body === 'cancel_at_period_end=true');
    assert.equal((await (await go(true)).json()).autoRenew, true); assert.equal(stripeMock.last.body, 'cancel_at_period_end=false');
    assert.equal((await go(false, { 'x-plan-token': tok })).status, 401); // not signed in
    assert.equal((await go(false, { authorization: 'Bearer ' + acct(), 'x-plan-token': pass() })).status, 400); // a one-time pass has nothing to switch
    assert.equal((await go('yes')).status, 400);
    assert.equal((await go(false, { authorization: 'Bearer ' + acct(), 'x-plan-token': pass({ sub: 'sub_X', per }).replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')) })).status, 400); // tampered pass
  } finally { globalThis.fetch = real; }
});

test('the billing page is a real page: no inline script, no server text injected as HTML, linked from the site', () => {
  const html = readFileSync('public/billing.html', 'utf8'), js = readFileSync('public/billing.js', 'utf8');
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(html)); assert.ok(!/innerHTML|insertAdjacentHTML|eval\(/.test(js));
  assert.ok(readFileSync('public/index.html', 'utf8').includes('/billing.html')); assert.ok(readFileSync('public/app.js', 'utf8').includes('Opening secure checkout'));
  assert.ok(!/Opening Stripe/.test(readFileSync('public/app.js', 'utf8')));
  assert.deepEqual(Object.values(PLANS).map((p) => p.recurring), ['day', 'week']);
});

test('checkout always creates a renewing subscription, and the page says so before payment', async () => {
  const real = globalThis.fetch; let sent = null;
  try {
    globalThis.fetch = async (url, o) => { if (String(url).includes('checkout/sessions')) { sent = new URLSearchParams(String(o.body)); return { ok: true, json: async () => ({ id: 'cs_test_x', url: 'https://checkout.stripe.com/c/pay/cs_test_x' }) }; } return { ok: false, status: 500, json: async () => ({}) }; };
    for (const plan of ['day', 'week']) {
      sent = null;
      const r = await call('checkout', { method: 'POST', headers: { authorization: 'Bearer ' + acct() }, body: { plan, terms: true } });
      assert.equal(r.status, 200); assert.equal(sent.get('mode'), 'subscription');
      assert.equal(sent.get('line_items[0][price_data][recurring][interval]'), plan);
    }
  } finally { globalThis.fetch = real; }
  const pricing = readFileSync('public/pricing.html', 'utf8'), terms = readFileSync('public/terms.html', 'utf8'), app = readFileSync('public/app.js', 'utf8');
  assert.match(pricing, /Passes renew automatically/); assert.doesNotMatch(pricing, /do not renew/); assert.doesNotMatch(pricing, /id="autoRenew"/);
  assert.match(terms, /does not renew/); assert.match(terms, /renews at the end of each period/); assert.match(terms, /Billing page/);
  assert.match(app, /Renews every/); assert.doesNotMatch(app, /<small> once<\/small>/);
});

test('affiliate disclosure stays visible: footer statement on the main pages, a short label on each earning link, no owner-only text shown to users', () => {
  for (const f of ['index', 'how-it-works', 'faq', 'pricing', 'import']) assert.match(readFileSync(`public/${f}.html`, 'utf8'), /As an Amazon Associate we earn from qualifying purchases/, f);
  const app = readFileSync('public/app.js', 'utf8');
  assert.match(app, /Affiliate link/); assert.doesNotMatch(app, /esc\(L\.reason\)/); // the "no tag set" owner note must never reach a visitor
  assert.match(app, /rel="\$\{L\.affiliate \? 'sponsored '/);
});

test('plans never promise photo search unless it is switched on', () => {
  const app = readFileSync('public/app.js', 'utf8');
  assert.match(app, /status\.vision \? '<li>Photo search included<\/li>' : ''/);
  assert.match(app, /label\.photo[\s\S]{0,80}hidden = !status\.vision/);
});
