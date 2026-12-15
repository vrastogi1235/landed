// Live price discovery through a LICENSED search API (SerpApi Google Shopping). Needs SERPAPI_KEY. We never scrape retailers.
// STATUS: written to SerpApi's documented request format, parsed defensively, and tested only against fixtures shaped like
// its responses. It has not been run against the real API yet. Run `node scripts/source-check.mjs "<product>"` once a key is set.
import { classifyRetailer } from './retailers.js';

export const MARKETS = {
  IN: { gl: 'in', currency: 'INR', name: 'India' }, US: { gl: 'us', currency: 'USD', name: 'United States' }, GB: { gl: 'uk', currency: 'GBP', name: 'United Kingdom' },
  AE: { gl: 'ae', currency: 'AED', name: 'UAE' }, DE: { gl: 'de', currency: 'EUR', name: 'Germany' },
};
export const marketsFor = (env) => (env.LIVE_MARKETS || 'IN,US,GB,AE').split(',').map((s) => s.trim().toUpperCase()).filter((m) => MARKETS[m]);

const num = (v) => {
  if (typeof v === 'number' && isFinite(v)) return v;
  const m = String(v ?? '').replace(/,/g, '').match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : NaN;
};

// The storage size is left out of the query on purpose: one paid search per market then serves every size the person might pick,
// and the exact size is applied locally by lib/product.js. That halves the API calls for the "which version?" step.
export function buildQuery(p) {
  return [p.brand, ...p.core].filter(Boolean).join(' ') || p.text;
}

export function parseSerp(json, market, brand, checkedAt) {
  const items = [...(json?.shopping_results || []), ...(json?.inline_shopping_results || [])];
  const out = [];
  for (const it of items) {
    const price = typeof it.extracted_price === 'number' ? it.extracted_price : num(it.price);
    const raw = it.link || it.product_link;
    if (!(price > 0) || !raw || !it.title) continue;
    let u; try { u = new URL(raw); } catch { continue; }
    if (!/^https?:$/.test(u.protocol)) continue;
    const shop = String(it.source || u.hostname.replace(/^www\./, '')).slice(0, 60);
    const cls = classifyRetailer(shop, brand);
    const free = /free/i.test(String(it.delivery ?? it.shipping ?? ''));
    out.push({
      title: String(it.title).slice(0, 200), retailerName: shop, url: u.toString(), directLink: !/(^|\.)google\./i.test(u.hostname),
      country: market, price, currency: MARKETS[market].currency,
      shipping: 0, shippingKnown: free, // a shopping result rarely states shipping: unknown is shown as unknown, never as zero
      sellerType: cls.sellerType, sellerInferred: cls.inferred, buyerProtection: cls.buyerProtection, protectionInferred: cls.buyerProtection != null,
      conditionHint: cls.conditionHint || null, platformKind: cls.platformKind || null, authenticity: cls.authenticity || null, sellerNote: cls.note || null,
      returnDays: null, warrantyValidInDest: null, shipsToDest: null, dutiesIncluded: false, rating: null,
      priceAsOf: checkedAt, source: 'live',
    });
  }
  return out;
}

// Per-destination facts that can be inferred honestly. A local purchase from a known seller carries the local warranty.
export function finalizeForDest(offer, dest, i = 0) {
  const domestic = offer.country === dest;
  return { ...offer, id: offer.id || `live-${offer.country}-${i}`,
    shipsToDest: domestic ? true : offer.shipsToDest,
    warrantyValidInDest: domestic && offer.sellerType ? true : offer.warrantyValidInDest, warrantyInferred: domestic && !!offer.sellerType };
}

// LIVE_EXTRA_QUERIES (for example "refurbished") adds one more paid search per market per word, to surface listings the plain query misses.
export const extraQueries = (env) => String(env.LIVE_EXTRA_QUERIES || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 2);

export async function searchSerp(query, markets, env, fetchFn = fetch, now = () => new Date().toISOString(), brand = null) {
  const checkedAt = now();
  const jobs = markets.flatMap((m) => [query, ...extraQueries(env).map((x) => `${query} ${x}`)].map((q) => ({ m, q })));
  const results = await Promise.all(jobs.map(async ({ m, q }) => {
    try {
      const url = (env.SERPAPI_BASE || 'https://serpapi.com') + '/search.json?' + new URLSearchParams({ engine: 'google_shopping', q, gl: MARKETS[m].gl, hl: 'en', api_key: env.SERPAPI_KEY });
      const r = await fetchFn(url, { signal: AbortSignal.timeout(12000) });
      if (!r.ok) return { m, ok: false, error: r.status === 401 || r.status === 403 ? 'the API key was rejected' : r.status === 429 ? 'the plan limit was reached' : 'the source returned ' + r.status, listings: [] };
      const listings = parseSerp(await r.json(), m, brand, checkedAt);
      return { m, ok: true, listings };
    } catch { return { m, ok: false, error: 'the source did not answer in time', listings: [] }; } // never echo the URL: it carries the key
  }));
  const seen = new Set(), listings = results.flatMap((r) => r.listings).filter((l) => (seen.has(l.url) ? false : seen.add(l.url))); // extra queries overlap: keep each listing once
  const coverage = markets.map((m) => { const rs = results.filter((r) => r.m === m); return { market: m, name: MARKETS[m].name, ok: rs.some((r) => r.ok), count: listings.filter((l) => l.country === m).length, error: rs.every((r) => !r.ok) ? rs[0].error : null }; });
  return { checkedAt, listings, coverage };
}
