// "Seen on <shop>" price observations: prices that signed-in, verified Landed accounts' own checks read on a shop's page.
// Pure helpers on the shared store interface (lib/store.js: Upstash, Supabase kv or memory), so the extension API and any
// site page can record and read the same series. Landed never back-fills and has no third-party history source.
// Stored per series: { c: currency, p: [[dayISO, price], ...] }. No account ID, no network address, no page address.
import { createHash } from 'node:crypto';
import '../extension/src/core.js';

const X = globalThis.LandedExt;
const CURRENCIES = ['USD', 'INR', 'EUR', 'GBP', 'AED'];
export const OBS = { days: 120, ttl: 365 * 86400, minPoints: 3, low: 0.3, high: 3 };
const day = (t) => new Date(t).toISOString().slice(0, 10);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2; };

// "amazon.in:B09XS7JWHH" from an Amazon /dp/ or /gp/product/ address, "flipkart:MOBH8G..." from a Flipkart one, else null.
export const canonicalProductKey = (url) => X.marketKey(url);
export const isMarketKey = (key) => X.MARKET_KEY.test(String(key || ''));
export const seriesKey = (key) => 'po:' + key;

// { key, currency, points: [[day, price, currency]], count, since } or null (no series, or no shared database).
export async function readObservationSeries(store, key) {
  if (!store || !store.durable || !key) return null;
  let v = null;
  try { v = JSON.parse((await store.get(seriesKey(key))) || 'null'); } catch { return null; }
  if (!v || !Array.isArray(v.p) || !v.p.length || !CURRENCIES.includes(v.c)) return null;
  return { key, currency: v.c, points: v.p.map((x) => [x[0], x[1], v.c]), count: v.p.length, since: v.p[0][0] };
}

// point: { price, currency }. ctx: { account (verified account id, never stored), secret (APP_SECRET, salts the daily guard), now }.
// Returns 'stored' or why not: not_durable, signed_out, invalid, already_today (this account, this series, today),
// currency_mismatch, outlier (outside 0.3x to 3x of the recent median once 3 prices exist), day_taken (the first price of a day stands).
export async function recordObservation(store, key, point, ctx = {}) {
  if (!store || !store.durable) return 'not_durable';
  if (!ctx.account) return 'signed_out';
  const { price, currency } = point || {};
  if (!key || typeof key !== 'string' || key.length > 300 || typeof price !== 'number' || !Number.isFinite(price) || !(price > 0) || price >= 1e8 || !CURRENCIES.includes(currency)) return 'invalid';
  const now = ctx.now ?? Date.now(), d = day(now);
  const once = 'pou:' + createHash('sha256').update(`${ctx.secret || ''}|${ctx.account}|${key}`).digest('hex').slice(0, 24) + ':' + d;
  if ((await store.incr(once, 2 * 86400)) > 1) return 'already_today';
  let v = null;
  try { v = JSON.parse((await store.get(seriesKey(key))) || 'null'); } catch { /* a broken series starts again */ }
  const cutoff = day(now - OBS.days * 86400e3);
  let list = (v && Array.isArray(v.p) ? v.p : []).filter((x) => Array.isArray(x) && x.length === 2 && typeof x[0] === 'string' && x[0] >= cutoff && x[1] > 0);
  if (list.length && v.c !== currency) return 'currency_mismatch';
  if (list.length >= OBS.minPoints) { const m = median(list.slice(-30).map((x) => x[1])); if (price < m * OBS.low || price > m * OBS.high) return 'outlier'; }
  if (list.length && list[list.length - 1][0] === d) return 'day_taken';
  list = [...list, [d, Math.round(price * 100) / 100]].slice(-OBS.days);
  await store.set(seriesKey(key), JSON.stringify({ c: currency, p: list }), OBS.ttl);
  return 'stored';
}
