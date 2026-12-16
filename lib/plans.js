import { createHmac, timingSafeEqual } from 'node:crypto';

// Placeholder prices in USD cents. Change them to what you want to charge. `searches` is a hard cap per purchase.
export const PLANS = {
  day: { name: 'Day pass', cents: 199, interval: null, days: 1, recurring: 'day', searches: 10, blurb: '10 searches and photo search for 24 hours.' },
  week: { name: 'Weekly pass', cents: 499, interval: null, days: 7, recurring: 'week', searches: 30, blurb: '30 searches and photo search for 7 days.' },
};

export function stripeParams(planId, { successUrl, cancelUrl, meta = {}, autoRenew = false }) {
  const p = PLANS[planId];
  if (!p) throw Object.assign(new Error('Unknown plan'), { status: 400 });
  const f = new URLSearchParams({
    mode: autoRenew && p.recurring ? 'subscription' : 'payment',
    success_url: successUrl, cancel_url: cancelUrl,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': String(p.cents),
    'line_items[0][price_data][product_data][name]': 'Landed ' + p.name,
    'metadata[plan]': planId,
  });
  for (const [k, v] of Object.entries(meta)) if (v != null) f.set(`metadata[${k}]`, String(v));
  if (autoRenew && p.recurring) { // a real subscription: Stripe renews it each period until the customer cancels
    f.set('line_items[0][price_data][recurring][interval]', p.recurring);
    f.set('subscription_data[metadata][plan]', planId);
    for (const [k, v] of Object.entries(meta)) if (v != null) f.set(`subscription_data[metadata][${k}]`, String(v));
  }
  return f;
}

export function assertTestKey(key) {
  if (!key) throw Object.assign(new Error('Payments are in demo mode: STRIPE_SECRET_KEY is not set.'), { status: 503 });
  if (!/^(sk|rk)_test_/.test(key)) throw Object.assign(new Error('Refusing to use a non-test Stripe key. This build is test mode only (sk_test_ or rk_test_).'), { status: 503 });
}

const b64 = (s) => Buffer.from(s).toString('base64url');
const mac = (body, secret) => createHmac('sha256', secret).update(body).digest('base64url');

// Expiry derives from when Stripe created the session, so re-verifying a session cannot extend access.
export function signToken(payload, secret) {
  if (!secret) throw Object.assign(new Error('APP_SECRET is not set'), { status: 503 });
  const body = b64(JSON.stringify(payload));
  return body + '.' + mac(body, secret);
}
// The signature is checked, the expiry is NOT: lets the billing page show a pass that has just run out.
export function peekToken(token, secret) {
  if (!token || !secret || typeof token !== 'string') return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const want = Buffer.from(mac(body, secret)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try { return JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { return null; }
}
export function verifyToken(token, secret, now = Date.now()) {
  if (!token || !secret || typeof token !== 'string') return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const want = Buffer.from(mac(body, secret)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > now ? p : null;
  } catch { return null; }
}
