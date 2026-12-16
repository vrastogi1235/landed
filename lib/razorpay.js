// Razorpay checkout for passes, in rupees. Uses Razorpay "Payment Links": we create a link on the server, the buyer pays on Razorpay's own
// hosted page (so no card data and no Razorpay script touch our pages, and the CSP does not change), and Razorpay sends the buyer back to
// our callback URL with a signed result. We verify that signature AND re-read the link from Razorpay before unlocking anything.
// SERVER ONLY: RAZORPAY_KEY_SECRET is read from env here, never sent to a browser, and registered with redact.js by the router.
// Test mode by default: a live key (rzp_live_) is refused unless the owner deliberately sets PAYMENTS_LIVE=1.
// This is a one-time payment: it does NOT renew. Recurring billing needs Razorpay Subscriptions (UPI Autopay / card mandates), not built.
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';
import { PLANS } from './plans.js';

const API = 'https://api.razorpay.com/v1/';
export const razorpayConfigured = (env) => !!(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);

export function assertRazorpayKeys(env) {
  if (!razorpayConfigured(env)) throw Object.assign(new Error('Payments are not switched on yet: the Razorpay keys are not set.'), { status: 503 });
  if (!/^rzp_(test|live)_[A-Za-z0-9]{6,}$/.test(env.RAZORPAY_KEY_ID)) throw Object.assign(new Error('RAZORPAY_KEY_ID has an unexpected format.'), { status: 503 });
  if (/^rzp_live_/.test(env.RAZORPAY_KEY_ID) && env.PAYMENTS_LIVE !== '1') throw Object.assign(new Error('Refusing a live Razorpay key: this build is in test mode. Set PAYMENTS_LIVE=1 only when you are ready to take real money.'), { status: 503 });
}

const auth = (env) => 'Basic ' + Buffer.from(env.RAZORPAY_KEY_ID + ':' + env.RAZORPAY_KEY_SECRET).toString('base64');
const fail = (m, status = 502) => Object.assign(new Error(m), { status });

async function call(env, method, path, body, fetchFn = fetch) {
  const r = await fetchFn(API + path, { method, headers: { authorization: auth(env), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000) });
  let j = null; try { j = await r.json(); } catch { /* not JSON */ }
  if (!r.ok) throw fail('Razorpay: ' + String(j?.error?.description || r.status).slice(0, 160)); // the description is Razorpay's own text, scrubbed again by the router
  return j;
}

// A fresh payment link for one pass. reference_id ties the callback to this purchase; notes carry the plan for the re-check.
export async function createPaymentLink({ env, planId, siteUrl, buyer = null, fetchFn = fetch, now = Date.now() }) {
  assertRazorpayKeys(env);
  const p = PLANS[planId];
  if (!p || !Number.isInteger(p.paise)) throw fail('Unknown plan', 400);
  const reference = 'ld_' + randomBytes(9).toString('hex');
  const link = await call(env, 'POST', 'payment_links', {
    amount: p.paise, currency: 'INR', accept_partial: false, reference_id: reference,
    description: `Landed ${p.name}: ${p.searches} searches, ${p.days === 1 ? '24 hours' : p.days + ' days'}. One-time payment, no renewal.`,
    expire_by: Math.floor(now / 1000) + 30 * 60, // 30 minutes to pay
    notify: { sms: false, email: false }, reminder_enable: false,
    callback_url: String(siteUrl).replace(/\/+$/, '') + '/pricing.html', callback_method: 'get',
    notes: { plan: planId, ...(buyer ? { buyer: String(buyer).slice(0, 40) } : {}) },
  }, fetchFn);
  if (typeof link?.short_url !== 'string' || !/^https:\/\/rzp\.io\//.test(link.short_url) && !/^https:\/\/[a-z0-9.-]*razorpay\.com\//.test(link.short_url)) throw fail('Razorpay did not return a payment page.');
  return { url: link.short_url, id: link.id, reference };
}

const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
// Razorpay's documented callback signature for payment links: HMAC-SHA256 over id|reference|status|payment id, hex, keyed with the key secret.
export function verifyCallback(q, secret) {
  const id = q.razorpay_payment_link_id, ref = q.razorpay_payment_link_reference_id, status = q.razorpay_payment_link_status, pay = q.razorpay_payment_id, sig = q.razorpay_signature;
  if (![id, ref, status, pay, sig].every((v) => typeof v === 'string' && v.length > 0 && v.length < 120)) return false;
  if (!/^plink_[A-Za-z0-9]+$/.test(id) || !/^pay_[A-Za-z0-9]+$/.test(pay) || !/^[A-Za-z0-9_-]+$/.test(ref)) return false;
  const want = createHmac('sha256', secret).update(`${id}|${ref}|${status}|${pay}`).digest('hex');
  return eq(want, sig) && status === 'paid';
}

// After the buyer returns: verify the signature, then ask Razorpay for the link itself and check it is paid, in rupees, for the exact
// plan price, and for the same reference. Only then is a pass unlocked. Expiry derives from when the link was created.
export async function claimPayment(q, env, fetchFn = fetch) {
  assertRazorpayKeys(env);
  if (!verifyCallback(q, env.RAZORPAY_KEY_SECRET)) throw fail('This payment could not be verified.', 402);
  const link = await call(env, 'GET', 'payment_links/' + encodeURIComponent(q.razorpay_payment_link_id), null, fetchFn);
  const plan = link?.notes?.plan, p = PLANS[plan];
  if (!p || !Number.isInteger(p.paise)) throw fail('This payment is not for a Landed pass.', 402);
  if (link.status !== 'paid' || link.currency !== 'INR' || Number(link.amount) !== p.paise || link.reference_id !== q.razorpay_payment_link_reference_id)
    throw fail('This payment is not complete or does not match a pass.', 402);
  const createdMs = Number(link.created_at) * 1000;
  if (!Number.isFinite(createdMs) || createdMs <= 0) throw fail('Razorpay returned an unreadable payment.');
  return { sid: link.id, plan, createdMs, paymentId: q.razorpay_payment_id };
}
