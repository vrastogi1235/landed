// Browser extension API: POST /api/extcheck and GET /api/extconfig. See docs/EXTENSION.md.
// extcheck runs the SAME comparison as the site (through `route`, so the cache, meters, pass caps, free-trial guard and
// circuit breaker all apply), with an extension quota in front of it. The page's own price is used only inside this request.
import { REGIONS, landedCost } from './landed.js';
import { getRates } from './fx.js';
import { meter, limitsFor } from './limits.js';
import { anonId } from './store.js';
import { buildAffiliateLink, GENERIC_DISCLOSURE } from './affiliate.js';
import { PLANS, verifyToken } from './plans.js';
import { redact } from './redact.js';
import '../extension/src/core.js';

const X = globalThis.LandedExt;
const SITE = 'https://landed-wheat.vercel.app';
const CURRENCIES = ['USD', 'INR', 'EUR', 'GBP', 'AED'];
const r2 = (n) => Math.round(n * 100) / 100;

export const extLimits = (env) => ({
  anon: Number(env.EXT_DAILY_ANON) || 2, // signed out, per hashed network per day
  account: Number(env.EXT_DAILY_ACCOUNT) || 5, // verified account without a pass (the 2 lifetime free searches still apply inside compare)
  pass: Number(env.EXT_DAILY_PASS) || 40, // pass holders (each fresh search also uses the pass's own cap)
  monthly: Number(env.EXT_MONTHLY_CHECKS) || 20000, // all extension checks, cached or not
});

// Exact-match CORS for chrome-extension://<id> origins in EXT_ORIGINS and the site itself. Never a wildcard, never credentials.
export function allowedOrigins(env) {
  const site = env.SITE_URL ? new URL(env.SITE_URL).origin : SITE;
  const ext = String(env.EXT_ORIGINS || '').split(',').map((s) => s.trim()).filter((s) => /^chrome-extension:\/\/[a-p]{32}$/.test(s));
  return [site, ...ext];
}
export function corsHeaders(origin, env) {
  const h = { vary: 'Origin' };
  if (origin && allowedOrigins(env).includes(origin)) Object.assign(h, { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type, x-plan-token, x-landed-ext-version', 'access-control-max-age': '600' });
  return h;
}

const sourceMode = (env) => ((!env.SOURCE_MODE || env.SOURCE_MODE === 'none') && env.SERPAPI_KEY ? 'live' : env.SOURCE_MODE || 'demo'); // same rule as /api/status
const noAmazon = (env) => Object.fromEntries(Object.entries(env).filter(([k]) => !/^AMAZON_TAG_/.test(k))); // Amazon bars its links in extensions
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };

// Validates the request body. Returns { query, ... } or throws a 400 with a plain message.
export function cleanCheck(b, bad) {
  const str = (v, n) => (v == null || v === '' ? null : typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : (() => { throw bad('Send text fields as text'); })());
  const title = str(b.title, 300), brand = str(b.brand, 80), model = str(b.model, 80);
  const gtin = b.gtin == null || b.gtin === '' ? null : /^\d{8,14}$/.test(String(b.gtin)) ? String(b.gtin) : (() => { throw bad('GTIN must be 8 to 14 digits'); })();
  if (typeof b.host !== 'string' || /[/:@?#\s]/.test(b.host)) throw bad('Send the shop host name only, not the page address');
  const shop = X.matchShop(b.host);
  if (!shop) throw bad('This shop is not supported');
  if (typeof b.dest !== 'string' || !Object.hasOwn(REGIONS, b.dest)) throw bad('Pick the country you live in');
  const country = b.country == null ? shop.country : Object.hasOwn(REGIONS, b.country) ? b.country : (() => { throw bad('Unsupported shop country'); })();
  let price = null, currency = null;
  if (b.price != null) {
    price = Number(b.price);
    if (!(price > 0 && price < 1e8)) throw bad('Price must be above 0');
    if (!CURRENCIES.includes(b.currency)) throw bad('Unsupported currency');
    currency = b.currency;
  }
  // brand + model is the most exact name; the title is the fallback. The brand is not repeated when the title already has it.
  const named = brand && model ? `${brand} ${model}` : title && brand && !title.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${title}` : title || [brand, model].filter(Boolean).join(' ');
  const query = String(named || '').replace(/[|()[\]{}]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  return { query, title, brand, model, gtin, host: shop.domain, country, price, currency, dest: b.dest, auto: b.auto === true };
}

export function extHandlers({ json, bad, body, throttle, acct, getStore, route }) {
  const paid = (req, env) => { const p = verifyToken(req.headers.get('x-plan-token') || '', env.APP_SECRET); return p && PLANS[p.plan] ? p : null; };
  const ip = (req) => (req.headers.get('x-forwarded-for') || req.headers.get('x-nf-client-connection-ip') || 'unknown').split(',')[0].trim();

  // Every response, errors included, carries the CORS answer for its origin (route's own catch would drop it).
  const withCors = (fn) => async (req, env, u) => {
    const cors = corsHeaders(req.headers.get('origin'), env);
    if (req.method === 'OPTIONS') return new Response(null, { status: cors['access-control-allow-origin'] ? 204 : 403, headers: cors });
    let res;
    try { res = await fn(req, env, u); } catch (e) {
      res = Number.isInteger(e?.status) && e.status >= 400 && e.status <= 599 ? json({ state: 'error', error: redact(e.message) }, e.status) : json({ state: 'error', error: 'Something went wrong. Try again.' }, 500);
    }
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    return res;
  };

  const out = (state, extra = {}) => json({ state, ...extra });

  async function extcheck(req, env, u) {
    if (req.method !== 'POST') throw bad('Method not allowed', 405);
    if (env.EXT_DISABLED === '1') return out('disabled', { message: 'The site owner has switched extension checks off for now.' });
    const v = req.headers.get('x-landed-ext-version');
    if (v && X.cmpVersion(v, env.EXT_MIN_VERSION || '0.1.0') < 0) return out('update_required', { message: 'This version of the extension is too old. Update it from the Landed site or the Chrome Web Store.' });
    await throttle(req, env, 'extcheck', 120); // burst brake per network, costs nothing
    const c = cleanCheck(await body(req), bad);
    const siteUrl = (env.SITE_URL ? new URL(env.SITE_URL).origin : SITE) + '/?' + new URLSearchParams({ q: c.query, to: c.dest });
    if (c.query.length < 3) return out('unidentified', { reason: 'no_product_name', message: 'This page does not name the product clearly enough to search for it.' });
    const mode = sourceMode(env);
    // Fictional demo offers must never appear next to a real shop page as if they were real.
    if (mode === 'none' || (mode === 'demo' && env.EXT_ALLOW_DEMO !== '1')) return out('unavailable', { reason: 'no_live_source', message: 'Landed has no live price source connected yet, so it cannot compare this page.', siteUrl });

    const a = acct(req), pass = paid(req, env), L = extLimits(env);
    if (c.auto && !pass) return out('auto_needs_pass', { reason: 'auto_needs_pass', message: 'Automatic checks are for pass holders. Click the badge to check this page.' });
    // The extension quota, before any search. A store failure stops every check (fail closed): the counters are the cost guard.
    const id = a?.real ? 'u:' + a.id : 'ip:' + anonId(ip(req), env.APP_SECRET || '');
    let m;
    try {
      m = await meter(getStore(env), { id: (pass ? 'p:' : '') + id, signedIn: !!(a?.real || pass), limits: { anon: L.anon, account: pass ? L.pass : L.account, monthly: L.monthly }, kind: 'ext' });
    } catch {
      return json({ state: 'error', reason: 'store_unavailable', message: 'Checks are unavailable right now. Try again later.' }, 503);
    }
    if (!m.ok) return json({ state: 'limit', reason: m.reason === 'monthly' ? 'monthly_cap' : 'daily_cap', message: m.reason === 'monthly' ? 'Extension checks are paused for the month to protect running costs.' : `You have used your ${m.limit} extension checks for today.${pass ? '' : ' A Landed pass gives more checks a day.'}` }, 429);

    // The same comparison the site runs, with the caller's own account and pass headers.
    const h = new Headers({ 'content-type': 'application/json' });
    for (const k of ['authorization', 'x-plan-token', 'x-forwarded-for', 'x-nf-client-connection-ip']) if (req.headers.get(k)) h.set(k, req.headers.get(k));
    const res = await route(new Request(new URL('/api/compare', req.url), { method: 'POST', headers: h, body: JSON.stringify({ query: c.query, dest: c.dest }) }), env);
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      const state = res.status === 402 ? 'needs_plan' : res.status === 429 ? 'limit' : j.paused ? 'paused' : 'error';
      return json({ state, reason: state, message: j.error || 'The comparison failed.', siteUrl }, res.status);
    }
    const base = { product: j.product?.name || c.query, dest: c.dest, demo: j.mode === 'demo', label: j.label || null, checkedAt: j.checkedAt || null, fxDate: j.fx?.date || null, siteUrl, usage: j.usage || null };
    if (j.unavailable) return out('unavailable', { ...base, reason: 'no_live_source', message: j.label || 'Live prices are not connected yet.' });
    if (j.needsVariant) return out('needs_variant', { ...base, reason: 'needs_variant', message: 'Prices differ by version. Open the full comparison to pick the exact one.', options: (j.options || []).slice(0, 4).map((o) => o.label) });
    if (j.noMatch) return out('unidentified', { ...base, reason: 'no_exact_match', message: 'We could not confirm an exact match for this product in other shops.' });
    if (!j.winner) return out('no_trusted', { ...base, reason: 'no_trusted_offer', message: 'No seller passed the trust checklist, so we recommend nothing.' });

    // The page's own landed cost, with the same code as every offer. Its shipping is unknown, so it is counted as 0 and said so.
    const rates = (await getRates()).rates;
    let page = null;
    if (c.price != null) {
      const lc = landedCost({ price: c.price, currency: c.currency, country: c.country, shipping: 0, shippingKnown: false, title: c.title || c.query }, c.dest, rates);
      page = { total: lc.total, currency: lc.currency, imported: lc.imported, note: 'This page\'s shipping is not known, so it is not included.' };
    }
    const minPct = Math.max(0, Number(env.EXT_MIN_SAVING_PCT) || 3);
    const env2 = noAmazon(env);
    const row = (r, cheaper) => {
      const link = cheaper ? buildAffiliateLink(r.offer.url, env2) : { url: r.offer.url, affiliate: false }; // a wrapped link only on a cheaper alternative the user may click
      return { shop: r.offer.retailerName, country: r.offer.country, total: r.landed.total, url: link.ok === false ? null : link.url, affiliate: link.affiliate === true, trusted: true, estimate: r.landed.hasEstimates };
    };
    const ranked = [j.winner, ...(j.others || [])].filter((r) => r && hostOf(r.offer.url) !== c.host && !hostOf(r.offer.url).endsWith('.' + c.host)); // never "cheaper on this same shop"
    const cheaper = page ? ranked.filter((r) => r.landed.total < page.total * (1 - minPct / 100)) : [];
    const estimateNote = 'Duty and tax are estimates. Check the final price at checkout.';
    if (!page) return out('no_cheaper', { ...base, currency: j.currency, reason: 'page_price_unknown', message: 'We could not read this page\'s price, so we cannot say whether it is cheaper.', page: null, best: ranked[0] ? row(ranked[0], false) : null, alternatives: [], estimateNote });
    if (!cheaper.length) return out('no_cheaper', { ...base, currency: j.currency, reason: ranked.length ? 'page_is_cheapest' : 'no_other_shop', message: null, page, best: ranked[0] ? row(ranked[0], false) : null, alternatives: [], estimateNote });
    const alts = cheaper.slice(0, 3).map((r) => row(r, true));
    return out('cheaper', { ...base, currency: j.currency, reason: 'cheaper_elsewhere', page, best: alts[0], savings: r2(page.total - alts[0].total), alternatives: alts,
      disclosure: alts.some((x) => x.affiliate) ? GENERIC_DISCLOSURE : null, gated: !!j.gated, estimateNote });
  }

  async function extconfig(req, env) {
    if (req.method !== 'GET') throw bad('Method not allowed', 405);
    const L = extLimits(env);
    return json({ minVersion: env.EXT_MIN_VERSION || '0.1.0', disabled: env.EXT_DISABLED === '1', supportedDomains: Object.keys(X.SHOPS),
      quotas: { anon: L.anon, account: L.account, pass: L.pass }, freeAccountLifetime: limitsFor(env).freeAccount, autoCheckNeedsPass: true, // a free account is held to the site's free trial first live: ['live', 'feed'].includes(sourceMode(env)),
      extensionIds: allowedOrigins(env).filter((o) => o.startsWith('chrome-extension://')).map((o) => o.slice(19)), storeUrl: /^https:\/\/chromewebstore\.google\.com\//.test(env.EXT_STORE_URL || '') ? env.EXT_STORE_URL : null });
  }

  return { extcheck: withCors(extcheck), extconfig: withCors(extconfig) };
}
