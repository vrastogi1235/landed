// Live price discovery through a LICENSED search API (SerpApi Google Shopping). Needs SERPAPI_KEY. We never scrape retailers.
// STATUS: written to SerpApi's documented request format, parsed defensively, and tested only against fixtures shaped like
// its responses. It has not been run against the real API yet. Run `node scripts/source-check.mjs "<product>"` once a key is set.
import { classifyRetailer, AGGREGATORS } from './retailers.js';
import { anonId } from './store.js';
import { stockFromText } from './listing-quality.js';

export const MARKETS = {
  IN: { gl: 'in', currency: 'INR', name: 'India' }, US: { gl: 'us', currency: 'USD', name: 'United States' }, GB: { gl: 'uk', currency: 'GBP', name: 'United Kingdom' },
  AE: { gl: 'ae', currency: 'AED', name: 'UAE' }, DE: { gl: 'de', currency: 'EUR', name: 'Germany' },
};
export const marketsFor = (env) => (env.LIVE_MARKETS || 'IN,US,GB,AE').split(',').map((s) => s.trim().toUpperCase()).filter((m) => MARKETS[m]);

// Price text in many formats: 1,29,999.00 (Indian), 1,299.00 (US), 1.299,00 and 1 299,00 (European), 12,50 (decimal comma).
export const num = (v) => {
  if (typeof v === 'number' && isFinite(v)) return v;
  const t = String(v ?? '').replace(/[^\d.,\s\u00a0]/g, '').trim().replace(/[\s\u00a0]+(?=\d{3}\b)/g, '');
  const m = t.match(/\d[\d.,]*/);
  if (!m) return NaN;
  const s = m[0];
  if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.')); // 1.299,00
  if (/^\d+,\d{1,2}$/.test(s)) return Number(s.replace(',', '.')); // 12,50
  return Number(s.replace(/,/g, '')) || NaN;
};

// The storage size is left out of the query on purpose: one paid search per market then serves every size the person might pick,
// and the exact size is applied locally by lib/product.js. That halves the API calls for the "which version?" step.
// Empty when the name has nothing a listing could match (no brand, no model words): no paid search is spent on it.
export function buildQuery(p) {
  return [p.brand, ...p.core].filter(Boolean).join(' ');
}

// The currency of a price comes from the price text. If it cannot be read with certainty, the listing is skipped rather than mispriced.
export function currencyOf(priceText, market) {
  const t = String(priceText ?? ''), home = MARKETS[market].currency;
  if (priceText === undefined || priceText === null) return home; // no price text at all: the market's own currency
  if (/₹|\bINR\b|\bRs\.?\b/i.test(t)) return 'INR';
  if (/£|\bGBP\b/.test(t)) return 'GBP';
  if (/€|\bEUR\b/.test(t)) return 'EUR';
  if (/\bAED\b|د\.إ/.test(t)) return 'AED';
  if (/US\$|\bUSD\b/.test(t) || (/(^|[^A-Za-z])\$/.test(t) && home === 'USD')) return 'USD';
  if (t.includes('$')) return null; // a bare $ outside the US could be several currencies
  return /\d/.test(t) && !/[^\d.,\s\u00a0]/.test(t) ? home : null; // letters or symbols we do not know (CHF, A$): skip, never mislabel
}

// A shop that sells only in one country (Flipkart, Croma, an ".in" store), pricing in that country's currency, ships from there,
// whichever market's search returned it. So an Indian listing is domestic for an Indian buyer, never sent down the import path.
const HOME = { INR: 'IN', GBP: 'GB', AED: 'AE' }, TLD = { in: 'IN', uk: 'GB', ae: 'AE' };
function homeOf(cls, shop, host, currency) {
  const c = HOME[currency], tld = TLD[(String(shop).match(/\.(in|uk|ae)$/i) || host.match(/\.(in|uk|ae)$/i) || [])[1]?.toLowerCase()];
  return c && (tld === c || (cls.knownCountries?.length === 1 && cls.knownCountries[0] === c)) ? c : null;
}

export function parseSerp(json, market, brand, checkedAt) {
  const items = [...(json?.shopping_results || []), ...(json?.inline_shopping_results || [])];
  const out = [];
  for (const it of items) {
    if (!it || typeof it !== 'object') continue; // one malformed item must not cost the whole market
    const price = typeof it.extracted_price === 'number' ? it.extracted_price : num(it.price);
    const raw = it.link || it.product_link;
    const currency = currencyOf(it.price, market);
    if (!(price > 0) || !raw || !it.title || !currency) continue;
    let u; try { u = new URL(raw); } catch { continue; }
    if (!/^https?:$/.test(u.protocol)) continue;
    const shop = String(it.source || u.hostname.replace(/^www\./, '')).slice(0, 60);
    if (AGGREGATORS.test(shop)) continue; // a deals or price-comparison site is not a seller
    const cls = classifyRetailer(shop, brand);
    const free = /free/i.test(String(it.delivery ?? it.shipping ?? ''));
    out.push({
      title: String(it.title).slice(0, 200), retailerName: shop, url: u.toString(), directLink: !/(^|\.)google\./i.test(u.hostname),
      country: market, price, currency,
      shipping: 0, shippingKnown: free, // a shopping result rarely states shipping: unknown is shown as unknown, never as zero
      sellerType: cls.sellerType, sellerInferred: cls.inferred, buyerProtection: cls.buyerProtection, protectionInferred: cls.buyerProtection != null,
      productApi: typeof it.serpapi_immersive_product_api === 'string' ? it.serpapi_immersive_product_api : null,
      shipsFrom: cls.shipsFrom || homeOf(cls, shop, u.hostname, currency) || null, conditionHint: cls.conditionHint || null, platformKind: cls.platformKind || null, authenticity: cls.authenticity || null, sellerNote: cls.note || null,
      returnDays: null, warrantyValidInDest: null, shipsToDest: null, dutiesIncluded: cls.dutiesIncluded === true, rating: null, // true only for a shop whose own page says its prices already include import duty (desertcart)
     
      stock: stockFromText(it.delivery, it.tag, it.extensions, it.stock, it.availability), // only what the source says; silence is 'unknown'
      priceAsOf: checkedAt, source: 'live',
    });
  }
  return out;
}

// Per-destination facts that can be inferred honestly. A local purchase from a known seller carries the local warranty.
export function finalizeForDest(offer, dest, i = 0) {
  const country = offer.shipsFrom || offer.country; // a listing found in your market can ship from abroad, and one found abroad can be local
  const domestic = country === dest, local = domestic && !!offer.sellerType;
  return { ...offer, country, id: offer.id || `live-${offer.country}-${i}`,
    shipsToDest: domestic ? true : offer.shipsToDest,
    warrantyValidInDest: local ? true : offer.warrantyValidInDest, warrantyInferred: local };
}

// LIVE_EXTRA_QUERIES (for example "refurbished") adds one more paid search per market per word, to surface listings the plain query misses.
export const extraQueries = (env) => String(env.LIVE_EXTRA_QUERIES || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 2);

// A listing found through the search API only links to Google's page. A second lookup (one more paid search) returns the
// seller's own product page, price and shipping. We only ever send the key to serpapi.com, never to a host the response names.
const parseShip = (v) => (/^free/i.test(String(v || '')) ? 0 : (m => (m ? Number(m[0]) : null))(String(v || '').replace(/,/g, '').match(/\d+(\.\d+)?/)));
export async function resolveDirect(offer, env, fetchFn = fetch, ctx = callCtx(env)) {
  if (!offer.productApi) return null;
  try {
    const u = new URL(offer.productApi), base = new URL(env.SERPAPI_BASE || 'https://serpapi.com');
    if (u.hostname !== base.hostname) return null; // never attach the key to another host
    u.searchParams.set('api_key', env.SERPAPI_KEY);
    const r = await paidFetch(u.toString(), ctx, fetchFn, 10000);
    if (!r.ok) { ctx.lookupFailed = true; return null; } // a failure, not an answer: the caller must not cache it
    const stores = r.json?.product_results?.stores || [];
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const same = (a, b) => a && b && (a === b || (a.length >= 4 && b.includes(a)) || (b.length >= 4 && a.includes(b))); // short names must match exactly
    const s = stores.find((x) => same(norm(x.name), norm(offer.retailerName))); // never swap in another seller's page and price
    if (!s || typeof s.link !== 'string') return null;
    const link = new URL(s.link);
    if (!/^https?:$/.test(link.protocol)) return null;
    const price = typeof s.extracted_price === 'number' && s.extracted_price > 0 ? s.extracted_price : null;
    const ship = parseShip(s.shipping);
    const details = Array.isArray(s.details_and_offers) ? s.details_and_offers.map(String) : [];
    return { url: link.toString(), price, shipping: ship ?? 0, shippingKnown: ship !== null, details: details.slice(0, 2), stock: stockFromText(details, s.tag, s.stock, s.availability) };
  } catch { return null; }
}

export async function searchSerp(query, markets, env, fetchFn = fetch, now = () => new Date().toISOString(), brand = null, ctx = callCtx(env)) {
  const checkedAt = now();
  // Every market's base query goes first, so when the budget is tight an extra query is dropped, never a whole market.
  const qs = [query, ...extraQueries(env).map((x) => `${query} ${x}`)];
  const jobs = qs.flatMap((q) => markets.map((m) => ({ m, q })));
  const results = await Promise.all(jobs.map(async ({ m, q }) => {
    const url = (env.SERPAPI_BASE || 'https://serpapi.com') + '/search.json?' + new URLSearchParams({ engine: 'google_shopping', q, gl: MARKETS[m].gl, hl: 'en', api_key: env.SERPAPI_KEY });
    const r = await paidFetch(url, ctx, fetchFn, 12000); // never echo the error or URL: it can carry the key
    if (!r.ok) return { m, ok: false, error: r.error, listings: [] };
    try { return { m, ok: true, listings: parseSerp(r.json, m, brand, checkedAt) }; } catch { return { m, ok: false, error: 'the source sent an answer we could not read', listings: [] }; }
  }));
  // A plan-limit or key error with no success at all is account-wide: the caller opens the breaker. A 429 next to successes is a burst.
  if (ctx.trip && !results.some((r) => r.ok)) { ctx.breaker = ctx.trip; ctx.paused = true; }
  const seen = new Set(), listings = results.flatMap((r) => r.listings).filter((l) => (seen.has(l.url) ? false : seen.add(l.url))); // extra queries overlap: keep each listing once
  const coverage = markets.map((m) => { const rs = results.filter((r) => r.m === m); return { market: m, name: MARKETS[m].name, ok: rs.some((r) => r.ok), count: listings.filter((l) => l.country === m).length, error: rs.every((r) => !r.ok) ? rs[0].error : null }; });
  return { checkedAt, listings, coverage };
}

// ---------------------------------------------------------------- paid-call control
// One ctx per comparison: a hard cap on outbound paid calls (searches, lookups and retries all count), an overall deadline,
// and what the source said about the plan or key. Never attach it to a result: results are cached and sent to browsers.
export function callCtx(env = {}, now = Date.now()) {
  const max = Math.max(1, Math.min(100, Math.floor(Number(env.LIVE_MAX_CALLS)) || 12));
  const ms = Math.max(200, Math.min(60000, Number(env.LIVE_DEADLINE_MS) || 20000));
  return { max, calls: 0, skipped: 0, retries: 0, deadline: now + ms, trip: null, breaker: null, paused: false,
    take() { if (this.paused || this.calls >= this.max) { this.skipped++; return false; } this.calls++; return true; },
    left() { return this.deadline - Date.now(); } };
}

const TIMEOUT = Symbol('timeout');
const LATE = 'the source did not answer in time';
// Resolves to the promise's value or TIMEOUT, whichever is first. The abort tells a real fetch to stop; the race covers fetch
// functions that ignore the signal, so nothing can hang past the deadline.
async function race(p, ms, ac) {
  p.catch(() => {}); // a late rejection after the timer won must not become an unhandled rejection
  let t;
  try { return await Promise.race([p, new Promise((res) => { t = setTimeout(() => { ac.abort(); res(TIMEOUT); }, Math.max(1, ms)); })]); } finally { clearTimeout(t); }
}
const tripOf = (status) => (status === 401 || status === 403 ? 'key' : status === 429 ? 'limit' : null);
const TRIP_TEXT = { key: 'the API key was rejected', limit: 'the plan limit was reached' };

// One paid call with one retry for 5xx and network errors only. 4xx, plan limits, timeouts and unreadable answers are never retried.
export async function paidFetch(url, ctx, fetchFn = fetch, perCallMs = 12000) {
  for (let attempt = 0; ; attempt++) {
    if (ctx.left() < 200) return { ok: false, error: LATE };
    if (!ctx.take()) return { ok: false, skipped: true, error: ctx.paused ? 'live search is paused' : 'not searched: the call budget for one comparison was used up' };
    const ac = new AbortController(), again = attempt === 0 && ctx.left() > 1000;
    let r;
    try { r = await race(Promise.resolve().then(() => fetchFn(url, { signal: ac.signal })), Math.min(perCallMs, ctx.left()), ac); } catch (e) {
      if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return { ok: false, error: LATE };
      if (again) { ctx.retries++; await sleep(Math.min(100 + Math.random() * 200, ctx.left() - 200)); continue; }
      return { ok: false, error: 'the source could not be reached' };
    }
    if (r === TIMEOUT) return { ok: false, error: LATE };
    if (!r.ok) {
      const trip = tripOf(r.status);
      if (trip) { ctx.trip ||= trip; return { ok: false, trip, error: TRIP_TEXT[trip] }; }
      if (r.status >= 500 && again) { ctx.retries++; await sleep(Math.min(100 + Math.random() * 200, ctx.left() - 200)); continue; }
      return { ok: false, error: 'the source returned ' + r.status };
    }
    let j;
    try { j = await race(Promise.resolve().then(() => r.json()), ctx.left(), ac); } catch { return { ok: false, error: 'the source sent an answer we could not read' }; }
    if (j === TIMEOUT) return { ok: false, error: LATE };
    if (j && typeof j.error === 'string' && !/returned any results|no results/i.test(j.error)) { // the API can report a failure inside a 200
      const trip = /run out|limit|exceeded|plan/i.test(j.error) ? 'limit' : /api key|invalid key|unauthori/i.test(j.error) ? 'key' : null;
      if (trip) ctx.trip ||= trip;
      return { ok: false, trip, error: trip ? TRIP_TEXT[trip] : 'the source returned an error' };
    }
    return { ok: true, json: j };
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

// Circuit breaker: after an account-wide plan-limit or key error, stop calling the API for a few minutes. Store-backed, so it is
// shared by every instance when Upstash is set, and per instance otherwise. Keyed by a hash of the API key: a new key starts closed.
const brkKey = (env) => 'brk:' + anonId(String(env.SERPAPI_KEY || ''), 'breaker');
export const breakerSeconds = (env) => Math.max(30, Math.min(3600, Number(env.LIVE_BREAKER_SECONDS) || 300));
export async function breakerState(store, env, now = Date.now()) {
  const v = await store.get(brkKey(env)).catch(() => null);
  if (!v) return null;
  try { const b = JSON.parse(v); return b && b.until > now ? b : null; } catch { return null; }
}
export async function tripBreaker(store, env, reason, now = Date.now()) {
  const s = breakerSeconds(env);
  await store.set(brkKey(env), JSON.stringify({ reason, until: now + s * 1000 }), s);
}
