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
  await store.set('ref:owner:' + code, email.toLowerCase(), YEAR * 3);
  return code;
}

export async function recordJoin(store, code, email, salt) {
  const owner = await ownerOf(store, code);
  if (!owner || owner === email.toLowerCase()) return false;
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
