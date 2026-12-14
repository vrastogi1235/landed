import { landedCost } from './landed.js';

// Coupons and discounted gift cards are never invented. They come from a feed you supply, offers you enter, or demo fixtures.
// Entry: { host, kind: 'coupon'|'giftcard', code?, percent?, flat?, currency?, minSpend?, maxDiscount?, expires?, country?, source, verifiedAt, note? }
const DAY = 86400000;
export const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const hostMatch = (s, h) => h === s.host || h.endsWith('.' + s.host);

function amountFor(s, base, offer) {
  if (s.percent) return Math.min(base * s.percent / 100, s.maxDiscount ?? Infinity);
  if (s.flat && s.currency === offer.currency) return Math.min(s.flat, base);
  return 0;
}
function usable(s, offer, now) {
  if (!hostMatch(s, hostOf(offer.url))) return false;
  if (s.expires && new Date(s.expires).getTime() < now) return false;
  if (s.minSpend && offer.price < s.minSpend) return false;
  if (s.kind === 'giftcard' && s.country && s.country !== offer.country) return false; // gift cards are region-locked
  return !!(s.percent || s.flat);
}
const best = (list, base, offer) => list.map((s) => ({ s, amt: amountFor(s, base, offer) })).filter((x) => x.amt > 0).sort((a, b) => b.amt - a.amt)[0] || null;

// One coupon, then one gift card on the remainder. Duty and tax are recomputed on the lower price.
export function applySavings(offer, dest, rates, savings, { fxFeePct = 0, now = Date.now() } = {}) {
  const pool = savings.filter((s) => usable(s, offer, now));
  const c = best(pool.filter((s) => s.kind === 'coupon'), offer.price, offer);
  const g = best(pool.filter((s) => s.kind === 'giftcard'), offer.price - (c?.amt || 0), offer);
  if (!c && !g) return null;
  const applied = [c && { ...c, kind: 'coupon' }, g && { ...g, kind: 'giftcard' }].filter(Boolean).map(({ s, amt, kind }) => ({
    kind, code: s.code || null, amount: Math.round(amt * 100) / 100, currency: offer.currency, source: s.source, verifiedAt: s.verifiedAt || 'unknown', note: s.note || null,
    stale: typeof s.verifiedAt === 'string' && /^\d{4}-/.test(s.verifiedAt) && now - new Date(s.verifiedAt).getTime() > 14 * DAY,
    noExpiry: !s.expires,
  }));
  const cut = applied.reduce((t, a) => t + a.amount, 0);
  const landed = landedCost({ ...offer, price: offer.price - cut }, dest, rates, { fxFeePct });
  return { applied, landed, caveats: ['Not verified. Try each code at checkout, it may be rejected.', ...(g ? ['Gift cards are usually locked to one country and cannot be refunded to cash.'] : [])] };
}
