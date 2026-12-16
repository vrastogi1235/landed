import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createPaymentLink, verifyCallback, claimPayment, assertRazorpayKeys, razorpayConfigured } from '../lib/razorpay.js';
import { PLANS } from '../lib/plans.js';

const ENV = { RAZORPAY_KEY_ID: 'rzp_test_AbCdEf123456', RAZORPAY_KEY_SECRET: 'SECRETSECRETSECRET1234' };
const sign = (q, secret = ENV.RAZORPAY_KEY_SECRET) => createHmac('sha256', secret).update(`${q.razorpay_payment_link_id}|${q.razorpay_payment_link_reference_id}|${q.razorpay_payment_link_status}|${q.razorpay_payment_id}`).digest('hex');
const cb = (over = {}) => { const q = { razorpay_payment_id: 'pay_ABC123', razorpay_payment_link_id: 'plink_XYZ789', razorpay_payment_link_reference_id: 'ld_aabbccddeeff001122', razorpay_payment_link_status: 'paid', ...over }; return { ...q, razorpay_signature: over.razorpay_signature ?? sign(q) }; };
const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
const rej = async (p) => { try { await p; return null; } catch (e) { return e; } };

test('margin: both passes cover their worst-case search cost after GST and fees, with the prices in rupees', () => {
  const FX = 92.1, WORST = 0.175 * FX, GST = 1.18, FEE = 0.036;
  for (const id of ['day', 'week']) {
    const p = PLANS[id], net = (p.paise / 100 / GST) * (1 - FEE), cost = p.searches * WORST;
    assert.ok(net >= cost, `${id}: net Rs ${net.toFixed(0)} must cover worst case Rs ${cost.toFixed(0)}`);
    assert.ok(Number.isInteger(p.paise) && p.paise % 100 === 0);
  }
  assert.deepEqual([PLANS.day.paise, PLANS.week.paise, PLANS.day.searches, PLANS.week.searches], [17900, 59900, 8, 30]);
});

test('keys: test keys only unless PAYMENTS_LIVE=1; missing or malformed keys are refused with a plain message', () => {
  assert.equal(razorpayConfigured(ENV), true); assert.equal(razorpayConfigured({}), false);
  assert.doesNotThrow(() => assertRazorpayKeys(ENV));
  assert.match(assertThrows(() => assertRazorpayKeys({})).message, /not switched on/);
  assert.match(assertThrows(() => assertRazorpayKeys({ ...ENV, RAZORPAY_KEY_ID: 'rzp_live_AbCdEf123456' })).message, /Refusing a live/);
  assert.doesNotThrow(() => assertRazorpayKeys({ ...ENV, RAZORPAY_KEY_ID: 'rzp_live_AbCdEf123456', PAYMENTS_LIVE: '1' }));
  assert.match(assertThrows(() => assertRazorpayKeys({ ...ENV, RAZORPAY_KEY_ID: 'nonsense' })).message, /format/);
});
function assertThrows(f) { try { f(); } catch (e) { return e; } assert.fail('expected a throw'); }

test('creating a payment link: exact rupee amount in paise, 30 minute expiry, callback to our pricing page, notes carry the plan, secret only in the auth header', async () => {
  let seen;
  const f = async (url, o) => { seen = { url: String(url), o, body: JSON.parse(o.body) }; return json({ id: 'plink_XYZ789', short_url: 'https://rzp.io/i/abc123' }, 200); };
  const r = await createPaymentLink({ env: ENV, planId: 'week', siteUrl: 'https://landed-wheat.vercel.app/', buyer: 'u1', fetchFn: f, now: 1_800_000_000_000 });
  assert.equal(seen.url, 'https://api.razorpay.com/v1/payment_links');
  assert.equal(seen.body.amount, 59900); assert.equal(seen.body.currency, 'INR'); assert.equal(seen.body.accept_partial, false);
  assert.equal(seen.body.expire_by, 1_800_000_000 + 1800); assert.equal(seen.body.callback_url, 'https://landed-wheat.vercel.app/pricing.html');
  assert.deepEqual(seen.body.notes, { plan: 'week', buyer: 'u1' }); assert.match(seen.body.reference_id, /^ld_[0-9a-f]{18}$/);
  assert.match(seen.o.headers.authorization, /^Basic /); assert.ok(!JSON.stringify(seen.body).includes(ENV.RAZORPAY_KEY_SECRET));
  assert.equal(r.url, 'https://rzp.io/i/abc123'); assert.equal(r.reference, seen.body.reference_id);
  assert.match((await rej(createPaymentLink({ env: ENV, planId: 'gold', siteUrl: 'https://x', fetchFn: f }))).message, /Unknown plan/);
  const bad = await rej(createPaymentLink({ env: ENV, planId: 'day', siteUrl: 'https://x', fetchFn: async () => json({ id: 'p', short_url: 'http://evil.test/pay' }) }));
  assert.match(bad.message, /did not return a payment page/); // never redirect a buyer to a non-Razorpay address
  const down = await rej(createPaymentLink({ env: ENV, planId: 'day', siteUrl: 'https://x', fetchFn: async () => json({ error: { description: 'Authentication failed' } }, 401) }));
  assert.equal(down.status, 502); assert.match(down.message, /^Razorpay: Authentication failed/);
});

test('callback signature: valid paid callback passes; any tampering, wrong secret, unpaid status or malformed id fails', () => {
  assert.equal(verifyCallback(cb(), ENV.RAZORPAY_KEY_SECRET), true);
  assert.equal(verifyCallback(cb(), 'another-secret'), false);
  assert.equal(verifyCallback({ ...cb(), razorpay_payment_id: 'pay_OTHER1' }, ENV.RAZORPAY_KEY_SECRET), false);
  assert.equal(verifyCallback({ ...cb(), razorpay_payment_link_reference_id: 'ld_other' }, ENV.RAZORPAY_KEY_SECRET), false);
  const unpaid = { razorpay_payment_id: 'pay_ABC123', razorpay_payment_link_id: 'plink_XYZ789', razorpay_payment_link_reference_id: 'ld_aabb', razorpay_payment_link_status: 'created' };
  assert.equal(verifyCallback({ ...unpaid, razorpay_signature: sign(unpaid) }, ENV.RAZORPAY_KEY_SECRET), false); // right signature, but not paid
  for (const k of ['razorpay_payment_id', 'razorpay_payment_link_id', 'razorpay_payment_link_reference_id', 'razorpay_payment_link_status', 'razorpay_signature']) assert.equal(verifyCallback({ ...cb(), [k]: undefined }, ENV.RAZORPAY_KEY_SECRET), false, k);
  const evil = { razorpay_payment_id: 'pay_A', razorpay_payment_link_id: '../../x', razorpay_payment_link_reference_id: 'ld_a', razorpay_payment_link_status: 'paid' };
  assert.equal(verifyCallback({ ...evil, razorpay_signature: sign(evil) }, ENV.RAZORPAY_KEY_SECRET), false); // ids must look like Razorpay ids
});

test('claiming a payment re-reads the link from Razorpay: paid, INR, the exact plan price and the same reference, or no pass', async () => {
  const link = (o = {}) => ({ id: 'plink_XYZ789', status: 'paid', currency: 'INR', amount: 59900, reference_id: 'ld_aabbccddeeff001122', created_at: 1_800_000_000, notes: { plan: 'week' }, ...o });
  const ok = await claimPayment(cb(), ENV, async (url) => { assert.ok(String(url).endsWith('/payment_links/plink_XYZ789')); return json(link()); });
  assert.deepEqual([ok.sid, ok.plan, ok.createdMs, ok.paymentId], ['plink_XYZ789', 'week', 1_800_000_000_000, 'pay_ABC123']);
  for (const [name, over] of [['unpaid', { status: 'created' }], ['usd', { currency: 'USD' }], ['cheap plan price', { amount: 100 }], ['other reference', { reference_id: 'ld_zzz' }], ['no plan', { notes: {} }], ['unknown plan', { notes: { plan: 'gold' } }]]) {
    const e = await rej(claimPayment(cb(), ENV, async () => json(link(over)))); assert.equal(e?.status, 402, name);
  }
  assert.equal((await rej(claimPayment(cb({ razorpay_signature: 'f'.repeat(64) }), ENV, async () => assert.fail('must not call Razorpay for a forged callback')))).status, 402);
  assert.equal((await rej(claimPayment(cb(), ENV, async () => json(link({ created_at: 'x' }))))).status, 502);
  // a day-pass price cannot be used to claim a weekly pass: the amount is checked against the plan in the notes
  assert.equal((await rej(claimPayment(cb(), ENV, async () => json(link({ amount: 17900 }))))).status, 402);
});

import { route } from '../lib/router.js';
import { signToken, verifyToken } from '../lib/plans.js';
const RENV = { ...ENV, SOURCE_MODE: 'demo', APP_SECRET: 'razor-secret-razor-secret', SITE_URL: 'https://landed-wheat.vercel.app' };
const acct = () => signToken({ kind: 'acct', email: 'pay@x.co', real: true, exp: Date.now() + 1e9 }, RENV.APP_SECRET);
const rcall = (path, { method = 'GET', body, env = RENV, ip = '198.51.100.200' } = {}) => route(new Request('http://x/api/' + path, { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, authorization: 'Bearer ' + acct() }, body: body ? JSON.stringify(body) : undefined }), env);

test('router: with Razorpay keys the status reports rupees and one-time, checkout returns Razorpay\'s page, no Stripe call is made', async () => {
  const real = globalThis.fetch; const urls = [];
  try {
    globalThis.fetch = async (url, o) => { urls.push(String(url)); return json({ id: 'plink_R1', short_url: 'https://rzp.io/i/zzz' }); };
    const st = await (await rcall('status')).json();
    assert.deepEqual([st.payments, st.provider, st.renews], [true, 'razorpay', false]);
    assert.deepEqual([st.plans.day.paise, st.plans.week.paise], [17900, 59900]);
    const r = await rcall('checkout', { method: 'POST', body: { plan: 'week', terms: true } });
    assert.equal(r.status, 200); assert.equal((await r.json()).url, 'https://rzp.io/i/zzz');
    assert.ok(urls.every((u) => u.startsWith('https://api.razorpay.com/')), urls.join());
    assert.equal((await rcall('checkout', { method: 'POST', body: { plan: 'week' } })).status, 400); // terms must be accepted
    const live = await rcall('checkout', { method: 'POST', body: { plan: 'week', terms: true }, env: { ...RENV, RAZORPAY_KEY_ID: 'rzp_live_AbCdEf123456' } });
    assert.equal(live.status, 503); assert.match((await live.json()).error, /Refusing a live/);
    const none = await (await rcall('status', { env: { SOURCE_MODE: 'demo', APP_SECRET: RENV.APP_SECRET } })).json(); assert.equal(none.payments, false);
  } finally { globalThis.fetch = real; }
});

test('router: a signed Razorpay return unlocks a one-time pass whose expiry derives from the link, and a forged one does not', async () => {
  const real = globalThis.fetch;
  try {
    const created = Math.floor(Date.now() / 1000) - 120;
    globalThis.fetch = async () => json({ id: 'plink_XYZ789', status: 'paid', currency: 'INR', amount: 17900, reference_id: 'ld_aabbccddeeff001122', created_at: created, notes: { plan: 'day' } });
    const q = new URLSearchParams(cb());
    const ok = await rcall('session?' + q.toString()); assert.equal(ok.status, 200);
    const j = await ok.json(); assert.deepEqual([j.plan, j.searches, j.recurring, j.exp], ['day', 8, false, created * 1000 + 86400000]);
    const t = verifyToken(j.token, RENV.APP_SECRET); assert.deepEqual([t.plan, t.sid, 'sub' in t], ['day', 'plink_XYZ789', false]);
    const forged = new URLSearchParams(cb({ razorpay_signature: 'a'.repeat(64) }));
    assert.equal((await rcall('session?' + forged.toString())).status, 402);
    // a pass whose period has already ended cannot be re-claimed
    globalThis.fetch = async () => json({ id: 'plink_XYZ789', status: 'paid', currency: 'INR', amount: 17900, reference_id: 'ld_aabbccddeeff001122', created_at: created - 3 * 86400, notes: { plan: 'day' } });
    assert.equal((await rcall('session?' + q.toString())).status, 402);
  } finally { globalThis.fetch = real; }
});
