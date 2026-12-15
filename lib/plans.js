import { createHmac, timingSafeEqual } from 'node:crypto';

// Placeholder prices in USD cents. Change them to what you want to charge.
export const PLANS = {
  pass: { name: 'Day pass', cents: 199, interval: null, days: 1, blurb: 'One day of photo search and unlimited comparisons.' },
  pro: { name: 'Pro', cents: 599, interval: 'month', days: 32, blurb: 'Photo search and unlimited comparisons, billed monthly.' },
};

export function stripeParams(planId, { successUrl, cancelUrl }) {
  const p = PLANS[planId];
  if (!p) throw Object.assign(new Error('Unknown plan'), { status: 400 });
  const f = new URLSearchParams({
    mode: p.interval ? 'subscription' : 'payment',
    success_url: successUrl, cancel_url: cancelUrl,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': String(p.cents),
    'line_items[0][price_data][product_data][name]': 'Landed ' + p.name,
    'metadata[plan]': planId,
  });
  if (p.interval) f.set('line_items[0][price_data][recurring][interval]', p.interval);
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
