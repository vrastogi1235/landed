import { createHmac } from 'node:crypto';
import { anonId } from './store.js';

// Referral credits are TRACKED here, not paid out. A credit is recorded only when a referred person signs in
// and then completes a paid order. The owner pays credits manually; there is no automatic payout.
const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const YEAR = 31536000;
export const REF_RE = /^[A-Z2-7]{8}$/;
export const refCode = (email, secret) => [...createHmac('sha256', secret).update('ref:' + email.toLowerCase()).digest().subarray(0, 8)].map((b) => A[b % 32]).join('');
export const percentFor = (env) => Math.min(50, Math.max(0, Number(env.REFERRAL_PERCENT ?? 20) || 0));

export const ownerOf = (store, code) => (REF_RE.test(code || '') ? store.get('ref:owner:' + code) : null);

export async function ensureCode(store, email, secret) {
  const code = refCode(email, secret);
  await store.set('ref:owner:' + code, anonId(email, secret), YEAR * 3); // a salted hash, never the address: owners are matched through their own account
  return code;
}

export async function recordJoin(store, code, email, salt) {
  const owner = await ownerOf(store, code);
  if (!owner || owner === anonId(email, salt)) return false;
  const k = 'ref:join:' + anonId(email, salt);
  if (await store.get(k)) return false;
  await store.set(k, code, YEAR);
  await store.incrby(`ref:${code}:joins`, 1);
  return true;
}

// One credit per referred buyer, ever, and one per checkout session.
export async function recordOrder(store, { code, buyer, sid, cents, percent }) {
  if (!(await ownerOf(store, code)) || !(cents > 0) || !percent) return 0;
  if (await store.get('ref:conv:' + sid) || await store.get('ref:buyer:' + buyer)) return 0;
  await store.set('ref:conv:' + sid, code, YEAR); await store.set('ref:buyer:' + buyer, code, YEAR * 3);
  const credit = Math.round((cents * percent) / 100);
  await store.incrby(`ref:${code}:orders`, 1); await store.incrby(`ref:${code}:credit`, credit);
  return credit;
}

export async function referralStats(store, code) {
  const n = async (k) => Number(await store.get(`ref:${code}:${k}`)) || 0;
  return { joins: await n('joins'), orders: await n('orders'), creditCents: await n('credit') };
}

// Stripe is the ledger. Each checkout session carries the referrer's code in its metadata, so credits can be counted
// without our own database: paid sessions from verified buyers, one per buyer, first order only.
export function ledgerFromSessions(sessions, code, percent) {
  const seen = new Set();
  let orders = 0, creditCents = 0;
  for (const s of [...sessions].sort((a, b) => a.created - b.created)) {
    const m = s.metadata || {};
    if (s.payment_status !== 'paid' || m.ref !== code || m.real !== '1' || !m.buyer || seen.has(m.buyer)) continue;
    seen.add(m.buyer); orders++; creditCents += Math.round(((s.amount_total || 0) * percent) / 100);
  }
  return { orders, creditCents };
}

const ledgerCache = new Map();
export async function stripeLedger(env, code, percent, fetchFn = fetch, now = Date.now()) {
  if (!env.STRIPE_SECRET_KEY) return null;
  const hit = ledgerCache.get(code);
  if (hit && hit.exp > now) return hit.val;
  try {
    const sessions = [];
    let after = '';
    for (let page = 0; page < 5; page++) {
      const r = await fetchFn('https://api.stripe.com/v1/checkout/sessions?limit=100' + after, { headers: { authorization: 'Bearer ' + env.STRIPE_SECRET_KEY }, signal: AbortSignal.timeout(5000) });
      if (!r.ok) throw new Error('stripe ' + r.status);
      const j = await r.json();
      sessions.push(...j.data);
      if (!j.has_more || !j.data.length) break;
      after = '&starting_after=' + j.data[j.data.length - 1].id;
    }
    const val = ledgerFromSessions(sessions, code, percent);
    ledgerCache.set(code, { val, exp: now + 60000 });
    return val;
  } catch { return null; } // the link still works; totals show once Stripe answers
}
