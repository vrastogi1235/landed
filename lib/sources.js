import { parseProduct } from './product.js';
import { searchSerp, buildQuery, marketsFor, MARKETS } from './live.js';
// Offer sources behind one interface: { id, configured(env), search(query, env) -> { product, offers } }.
// Offer shape: id, retailerName, url, country, price, currency, shipping, sellerType, sellerName, returnDays,
// warrantyValidInDest, buyerProtection, dutiesIncluded, rating {value,count}, priceAsOf, source.

const DEMO = [
  { key: 'aurora', name: 'Aurora X2 wireless headphones', match: /aurora|headphone/i, offers: [
    { retailerName: 'Amazon India', url: 'https://www.amazon.in/dp/B0DEMO0001', country: 'IN', price: 9999, currency: 'INR', shipping: 0, sellerType: 'marketplace_first_party', sellerName: 'Sample seller A', returnDays: 10, warrantyValidInDest: true, buyerProtection: true, rating: { value: 4.4, count: 1200 } },
    { retailerName: 'Amazon US', url: 'https://www.amazon.com/dp/B0DEMO0002', country: 'US', price: 79, currency: 'USD', shipping: 18, sellerType: 'marketplace_third_party', sellerName: 'Sample seller B', returnDays: 30, warrantyValidInDest: false, buyerProtection: true, rating: { value: 4.5, count: 900 } },
    { retailerName: 'Flipkart', url: 'https://www.flipkart.com/aurora-x2/p/itmdemo0003?pid=DEMO0003', country: 'IN', price: 9499, currency: 'INR', shipping: 0, sellerType: 'marketplace_third_party', sellerName: 'Sample seller C', returnDays: 7, warrantyValidInDest: true, buyerProtection: true, rating: { value: 3.9, count: 80 } },
    { retailerName: 'Amazon UAE', url: 'https://www.amazon.ae/dp/B0DEMO0004', country: 'AE', price: 249, currency: 'AED', shipping: 15, sellerType: 'marketplace_first_party', sellerName: 'Sample seller D', returnDays: 30, warrantyValidInDest: null, buyerProtection: true, rating: { value: 4.4, count: 300 }, dutiesIncluded: false },
    { retailerName: 'Amazon Germany', url: 'https://www.amazon.de/dp/B0DEMO0006', country: 'DE', price: 62, currency: 'EUR', shipping: 11, sellerType: 'marketplace_first_party', sellerName: 'Sample seller F', returnDays: 30, warrantyValidInDest: false, buyerProtection: true, rating: { value: 4.6, count: 700 } },
    { retailerName: 'dealsglobal (sample)', url: 'http://dealsglobal.example/aurora-x2', country: 'US', price: 39, currency: 'USD', shipping: 6, sellerType: 'gray_market', sellerName: 'Sample reseller E', returnDays: 0, warrantyValidInDest: false, buyerProtection: false, rating: null },
  ] },
  { key: 'kettle', name: 'Ember 1.7L steel kettle', match: /ember|kettle/i, offers: [
    { retailerName: 'Brand store (sample)', url: 'https://ember-kettles.example/p/1-7l', country: 'GB', price: 34, currency: 'GBP', shipping: 6, sellerType: 'brand_official', sellerName: 'Ember', returnDays: 30, warrantyValidInDest: true, buyerProtection: null, rating: null },
    { retailerName: 'Amazon India', url: 'https://www.amazon.in/dp/B0DEMO0005', country: 'IN', price: 2199, currency: 'INR', shipping: 0, sellerType: 'marketplace_third_party', sellerName: 'Sample seller G', returnDays: 10, warrantyValidInDest: true, buyerProtection: true, rating: { value: 4.1, count: 410 } },
  ] },
];

// Fictional. Shown only in demo mode and labelled DEMO.
const D = { source: 'demo', verifiedAt: 'sample' };
export const DEMO_SAVINGS = [
  { ...D, host: 'amazon.in', kind: 'giftcard', percent: 5, maxDiscount: 500, country: 'IN', note: 'Sample 5% off a gift card (fictional)' },
  { ...D, host: 'flipkart.com', kind: 'coupon', code: 'SAMPLE10', percent: 10, maxDiscount: 400, minSpend: 5000, note: 'Sample coupon (fictional)' },
  { ...D, host: 'amazon.ae', kind: 'coupon', code: 'SAMPLEAE', flat: 20, currency: 'AED', note: 'Sample coupon (fictional)' },
];
// Your own coupon export, e.g. from an affiliate network you joined: a JSON array of entries in the shape in lib/savings.js.
export async function feedSavings(env) {
  if (!env.COUPONS_FEED_URL) return [];
  const r = await fetch(env.COUPONS_FEED_URL, { signal: AbortSignal.timeout(6000) });
  if (!r.ok) return [];
  return (await r.json()).filter((s) => s && s.host && s.kind).map((s) => ({ source: 'feed', ...s }));
}

export const demoCatalog = () => DEMO.map((d) => d.name);
const tag = (o, i, source, asOf) => ({ id: `${source}-${i}`, dutiesIncluded: false, priceAsOf: asOf, source, shipsToDest: source === 'demo' ? true : (o.shipsToDest ?? null), ...o });

const demo = {
  id: 'demo', label: 'DEMO DATA: fictional products and sellers. Not real prices.',
  configured: () => true,
  async search(q) {
    const hit = DEMO.find((d) => d.match.test(q));
    if (!hit) return { product: null, offers: [] };
    return { product: { name: hit.name }, offers: hit.offers.map((o, i) => tag(o, i, 'demo', 'sample')) };
  },
};

// Your own JSON feed: an array of offers in the shape above, each with a "product" string. Real if the feed is real.
const feed = {
  id: 'feed', label: 'Live: your own offers feed. Prices are only as fresh as the feed.',
  configured: (env) => !!env.OFFERS_FEED_URL,
  async search(q, env) {
    const r = await fetch(env.OFFERS_FEED_URL, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw Object.assign(new Error('Offers feed returned ' + r.status), { status: 502 });
    const rows = (await r.json()).filter((o) => o && typeof o.product === 'string' && o.product.toLowerCase().includes(q.toLowerCase()));
    return { product: rows[0] ? { name: rows[0].product } : null, offers: rows.map((o, i) => tag(o, i, 'feed', o.priceAsOf || 'unknown')) };
  },
};

// No price source connected. The honest default for a live site: say so, and let people enter their own offers.
const none = { id: 'none', label: 'Live retailer prices are not connected yet.', configured: () => true, async search() { return { product: null, offers: [] }; } };

// Live prices from a licensed search API (SerpApi Google Shopping). Needs SERPAPI_KEY. See lib/live.js and docs/DATA-SOURCES.md.
const live = {
  id: 'live', label: 'Live prices from a licensed search API, checked when you search.', configured: (env) => !!env.SERPAPI_KEY, billable: true,
  async search(q, env, ctx) { // ctx: the comparison's paid-call budget and deadline (lib/live.js callCtx)
    const product = parseProduct(q);
    // Brand shop detection needs a brand: the known one, or the product's first word when it is distinctive.
    const GENERIC = /^(wireless|bluetooth|smart|mini|portable|electric|digital|new|men|mens|women|womens|kids|original|classic|pro|max|ultra|plus|black|white|red|blue|green)$/;
    const brand = product.brand || (product.core[0] && product.core[0].length >= 4 && !GENERIC.test(product.core[0]) ? product.core[0] : null);
    const q2 = buildQuery(product), markets = marketsFor(env);
    if (!q2) return { product: { name: q, parsed: product }, offers: [], checkedAt: new Date().toISOString(), // nothing searchable: no paid call
      coverage: markets.map((m) => ({ market: m, name: MARKETS[m].name, ok: false, count: 0, error: 'not searched: the name has no letters or numbers a listing could match' })) };
    const r = await searchSerp(q2, markets, env, fetch, () => new Date().toISOString(), brand, ctx);
    return { product: { name: product.display || q, parsed: product }, offers: r.listings, coverage: r.coverage, checkedAt: r.checkedAt };
  },
};

// Not built yet. They exist so the interface and the UI status are honest about it.
const todo = (id, label) => ({ id, label, configured: () => false, billable: true, async search() { throw Object.assign(new Error(`${label} adapter is not implemented yet`), { status: 501 }); } });
export const SOURCES = { none, live, demo, feed, 'amazon-paapi': todo('amazon-paapi', 'Amazon Product Advertising API'), 'flipkart-affiliate': todo('flipkart-affiliate', 'Flipkart affiliate API'), 'google-shopping': todo('google-shopping', 'Google Shopping licensed API') };

export function pickSource(env) {
  // Adding SERPAPI_KEY is enough to go live: no second setting to forget.
  const mode = (!env.SOURCE_MODE || env.SOURCE_MODE === 'none') && env.SERPAPI_KEY ? 'live' : env.SOURCE_MODE || 'demo';
  const s = SOURCES[mode];
  if (!s) throw Object.assign(new Error('Unknown SOURCE_MODE'), { status: 500 });
  if (!s.configured(env)) throw Object.assign(new Error(`${s.label} is not configured`), { status: 501 });
  return s;
}
