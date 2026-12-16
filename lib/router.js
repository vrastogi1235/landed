import { getRates } from './fx.js';
import { REGIONS } from './landed.js';
import { compareOffers, limitForAnon, fallbackLadder } from './compare.js';
import { getStore, anonId } from './store.js';
import { limitsFor, meter, cached } from './limits.js';
import { rate, summary } from './feedback.js';
import { SECURITY_HEADERS } from './security.js';
import { safeLog, registerSecrets, redact } from './redact.js';
import { signIn, authSecret, demoSignin, supabaseUser } from './auth.js';
import { addHistory, listHistory, clearHistory } from './history.js';
import { buildAffiliateLink } from './affiliate.js';
import { parseProductLink } from './linkparse.js';
import { pickSource, demoCatalog, SOURCES, DEMO_SAVINGS, feedSavings } from './sources.js';
import { hostOf } from './savings.js';
import { identifyImage } from './vision.js';
import { detectCategory, specialistCoverage, specialistByHost } from './specialists.js';
import { buildHelp } from './lookup.js';
import { parseProduct, groupListings, summariseVariants, storagesFound, sizesFound, refineFromListings } from './product.js';
import { finalizeForDest, buildQuery, marketsFor, resolveDirect, extraQueries, callCtx, breakerState, tripBreaker, breakerSeconds } from './live.js';
import { recordPoint, readHistory, summarise } from './pricehist.js';
import { ensureCode, recordJoin, recordOrder, referralStats, ownerOf, refCode, percentFor, stripeLedger, REF_RE } from './referral.js';
import { cleanEvent, record, report, adminOk, linkStats, recordPaidCalls, paidReport, recordLinkChecks, linkReport, abuseReport } from './analytics.js';
import { reserveFreeSearch, commitFreeSearch, abuseConfig } from './abuse.js';
import { assessListing } from './listing-quality.js';
import { shipCoverage } from './shipping-coverage.js';
import { checkOffers, applyLinkResults, googleShoppingFallback, linkKey } from './linkcheck.js';
import { orderHandlers } from './orders.js';
import { partnerHandlers } from './partners.js';
import { forwarderHandlers } from './forwarders.js';
import { extHandlers } from './ext.js';
import { valueHandlers } from './value.js';
import { razorpayConfigured, createPaymentLink, claimPayment } from './razorpay.js';
import { importQuote } from './importguide.js';
import { PLANS, stripeParams, assertTestKey, signToken, verifyToken, peekToken } from './plans.js';

const PRIVATE_KEYS = new Set(['productApi', 'api_key', 'apiKey']); // internal lookup addresses and keys never reach a browser
const json = (b, status = 200) => new Response(JSON.stringify(b, (k, v) => (PRIVATE_KEYS.has(k) ? undefined : v)), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...SECURITY_HEADERS } });
const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const MAX_BODY = 5_000_000;
const body = async (req) => {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > MAX_BODY) throw bad('Request too large', 413);
  const t = await req.text();
  if (t.length > MAX_BODY) throw bad('Request too large', 413);
  try { const j = JSON.parse(t); if (j && typeof j === 'object' && !Array.isArray(j)) return j; } catch { /* fall through */ }
  throw bad('Send a JSON body');
};
// The account is resolved once per request (it may need a call to Supabase), then read synchronously by handlers.
const ACCT = new WeakMap();
async function resolveAccount(req, env) {
  const tok = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  const sb = await supabaseUser(tok, env);
  if (sb) return sb;
  const p = verifyToken(tok, authSecret(env)); // older Google/demo token
  // Without APP_SECRET the signing key is a public constant, so nothing signed with it may count as verified.
  return p?.kind === 'acct' ? { id: p.email, email: p.email, name: p.name, real: !!p.real && !!env.APP_SECRET, provider: 'legacy' } : null;
}
const acct = (req) => ACCT.get(req) || null;
const paid = (req, env) => { const p = verifyToken(req.headers.get('x-plan-token') || '', env.APP_SECRET); return p && PLANS[p.plan] ? p : null; };

const SELLER_TYPES = new Set(['brand_official', 'factory_outlet', 'authorised_retailer', 'marketplace_first_party', 'resale_platform', 'marketplace_unverified', 'marketplace_third_party', 'gray_market']);
function cleanOffer(o, i) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw bad(`Offer ${i + 1}: not an offer`);
  const num = (v) => (typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN);
  const price = num(o.price), shipping = num(o.shipping || 0), MAX = 1e9;
  if (typeof o.url !== 'string' || o.url.length > 2048) throw bad(`Offer ${i + 1}: URL is not valid`);
  let u; try { u = new URL(o.url); } catch { throw bad(`Offer ${i + 1}: URL is not valid`); }
  if (!/^https?:$/.test(u.protocol)) throw bad(`Offer ${i + 1}: URL must be http or https`);
  if (!(price > 0 && price < MAX) || !(shipping >= 0 && shipping < MAX)) throw bad(`Offer ${i + 1}: price must be above 0`);
  const rd = o.returnDays == null || o.returnDays === '' ? null : num(o.returnDays);
  if (rd !== null && !(Number.isInteger(rd) && rd >= 0 && rd <= 3650)) throw bad(`Offer ${i + 1}: return days must be a whole number from 0 to 3650`);
  if (!['USD', 'INR', 'EUR', 'GBP', 'AED'].includes(o.currency)) throw bad(`Offer ${i + 1}: unsupported currency`);
  if (typeof o.country !== 'string' || !Object.hasOwn(REGIONS, o.country)) throw bad(`Offer ${i + 1}: unsupported country`);
  const tri = (v) => (v === true || v === false ? v : null);
  return { id: 'user-' + i, retailerName: String(o.retailerName || u.hostname).slice(0, 60), url: u.toString(), country: o.country, price, currency: o.currency, shipping,
    sellerType: SELLER_TYPES.has(o.sellerType) ? o.sellerType : null, sellerName: o.sellerName ? String(o.sellerName).slice(0, 60) : null, returnDays: rd,
    warrantyValidInDest: tri(o.warrantyValidInDest), buyerProtection: tri(o.buyerProtection), dutiesIncluded: o.dutiesIncluded === true, shipsToDest: true, rating: null, coupon: Number(o.couponPercent) > 0 && Number(o.couponPercent) <= 90 ? { code: String(o.couponCode || '').slice(0, 30) || null, percent: Number(o.couponPercent), maxDiscount: Number(o.couponMax) > 0 ? Number(o.couponMax) : undefined } : null, priceAsOf: 'entered by you', source: 'user' };
}

const clientIp = (req) => (req.headers.get('x-forwarded-for') || req.headers.get('x-nf-client-connection-ip') || 'unknown').split(',')[0].trim();
const clientId = (req, env, a) => a?.real ? 'u:' + a.id : 'ip:' + anonId(clientIp(req), env.APP_SECRET || '');
const tooMany = (m, a, limits) => bad(m.reason === 'monthly' ? 'Search is paused for the month to protect running costs. Try again next month.'
  : a ? `You have used your ${m.limit} fresh searches for today. Cached results still work.` : `You have used your ${m.limit} free searches for today. Create a free account for ${limits.account} a day.`, 429);

// Light per-client throttle for endpoints that cost nothing but invite abuse (sign-in, checkout, photo uploads).
async function throttle(req, env, name, max) {
  const m = await meter(getStore(env), { id: name + ':' + clientId(req, env, null), signedIn: false, limits: { anon: max, monthly: 1e9 }, kind: 'hit' });
  if (!m.ok) throw bad('Too many requests. Try again later.', 429);
}

const planKey = (p) => 'q:plan:' + (p.per ? `${p.sid}:${p.per}` : p.sid);
const STRIPE = 'https://api.stripe.com/v1/';
const periodEnd = (sub) => sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end ?? null; // moved onto the items in newer Stripe API versions
const attrsOf = (name) => { const p = parseProduct(name); return { display: p.display, brand: p.brand, storageGB: p.storageGB, ramGB: p.ramGB, colours: p.colours, variants: p.variants, network: p.network, category: detectCategory(name, p.category) }; };

const slimVariant = (v) => ({ label: v.label, count: v.count, from: { price: v.from.price, currency: v.from.currency, shop: v.from.retailerName, country: v.from.country } });

async function compareCore(req, env, ctx, quota) {
  const b = await body(req);
  const dest = b.dest;
  if (typeof dest !== 'string' || !Object.hasOwn(REGIONS, dest)) throw bad('Pick the country you live in');
  if (b.query != null && typeof b.query !== 'string') throw bad('The product name must be text');
  if (b.offers != null && !Array.isArray(b.offers)) throw bad('Offers must be a list');
  const fxFeePct = Math.min(10, Math.max(0, Number(b.fxFeePct) || 0));
  const ratesP = getRates(); // cached for an hour; started now so it overlaps the search
  const pl = paid(req, env);
  let offers, product, label, usage = null, cacheHit = false, extra = {}, liveKey = null, altOffers = null;
  let brand = ''; // listing quality: a shop on the brand's own domain counts as the brand store (lib/listing-quality.js)
  if (Array.isArray(b.offers) && b.offers.length) {
    if (b.offers.length > 20) throw bad('Up to 20 offers');
    offers = b.offers.map(cleanOffer); product = { name: String(b.query || 'Your offers').slice(0, 140) }; label = 'Your own entered offers. Prices are what you typed.';
  } else {
    const q = String(b.query || '').trim().slice(0, 200);
    if (!q) throw bad('Type a product name');
    const src = pickSource(env);
    if (src.id === 'none') return json({ unavailable: true, label: src.label, help: buildHelp(q, dest, env) });
    const store = getStore(env), limits = limitsFor(env), a = acct(req, env);
    let r;
    const metered = !(src.id === 'demo' && env.METER_DEMO !== '1');
    const freeAcct = metered && a?.real && !pl; // a verified account with no pass: 2 searches for the life of the account
    // Checked before the cache, so a cache hit never skips it. Reserves with atomic INCRs before searching (account, and the
    // canonical email unless ABUSE_GUARD=0), so parallel requests cannot all pass. compare() refunds unless the search ends in results.
    if (freeAcct) await reserveFreeSearch(store, { account: a, ip: clientIp(req), token: b.turnstile, env, quota, limit: limits.freeAccount });
    const live = src.id === 'live';
    if (live && await breakerState(store, env)) ctx.paused = true; // cache hits are still served while paused
    const paused = async () => Object.assign(bad('Live search is paused for a few minutes because the price source refused our requests. Cached results still work. Try again shortly.', 503),
      { extra: { paused: true, retryAfter: Math.ceil((((await breakerState(store, env))?.until || Date.now() + breakerSeconds(env) * 1000) - Date.now()) / 1000) } });
    if (!metered) r = await src.search(q, env, ctx); // demo data costs nothing
    else {
      if (src.billable && !store.durable && env.LIVE_ALLOW_MEMORY !== '1') throw bad('A paid data source needs a shared store for limits. Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN, or SUPABASE_SERVICE_KEY (see docs/supabase-kv.sql), first.', 503);
      const ttl = src.id === 'live' ? Number(env.LIVE_CACHE_SECONDS) || 900 : Number(env.CACHE_TTL_SECONDS) || 10800; // live prices go stale fast
      // The key holds everything that changes the listings (source, markets, extra queries, query) and nothing about the user.
      const scope = live ? `${marketsFor(env).join(',')}:${extraQueries(env).join(',').toLowerCase()}:` : '';
      const c = await cached(store, `c:${src.id}:${scope}${(live ? buildQuery(parseProduct(q)) : q).toLowerCase().replace(/\s+/g, ' ')}`, ttl, async () => {
        if (ctx.paused) throw await paused(); // before metering: a paused search costs the user nothing
        if (pl) { // a purchased pass has its own hard cap, counted per purchase
          const used = await store.incr(planKey(pl), 8 * 86400), cap = PLANS[pl.plan].searches; // a renewing pass gets a fresh quota every period
          if (used > cap) throw bad(`You have used all ${cap} searches in your ${PLANS[pl.plan].name}. Cached results still work. Buy another pass to keep searching.`, 429);
          usage = { used, limit: cap, plan: PLANS[pl.plan].name };
        } else if (freeAcct) { // the lifetime quota above is the limit; this only slows mass sign-ups from one network
          const m = await meter(store, { id: clientId(req, env, null), signedIn: false, limits: { anon: limits.freeAccountIpDaily, monthly: limits.monthly }, kind: 'freeacct' });
          if (!m.ok) throw bad(m.reason === 'monthly' ? 'Search is paused for the month to protect running costs. Try again next month.' : 'Too many new accounts have searched from this network today. Try again tomorrow.', 429);
        } else {
          const m = await meter(store, { id: clientId(req, env, a), signedIn: !!a, limits });
          if (!m.ok) throw tooMany(m, a, limits);
          usage = { used: m.used, limit: m.limit };
        }
        const res = await src.search(q, env, ctx);
        if (ctx.breaker) { await tripBreaker(store, env, ctx.breaker).catch((e) => safeLog('landed: breaker write failed', e)); throw await paused(); } // thrown, so never cached
        return res;
      }, { fresh: b.fresh === true, keep: (v) => !(v && Array.isArray(v.coverage) && v.coverage.length && v.coverage.every((c) => !c.ok)) }); // a total outage is never cached
      r = c.value; cacheHit = c.hit;
    }
    if (src.id === 'live' && r.product) {
      const parsed = refineFromListings(parseProduct(q), r.offers); // always from THIS query (cached listings are shared by every size and colour); brand and kind learnt from the listings when the query names neither
      extra = { checkedAt: r.checkedAt, coverage: r.coverage, attrs: attrsOf(parsed.text) };
      // 'from' prices in questions and the variants block use only listings that could be shown: no hidden shop, nothing out of
      // stock, and no shop that does not deliver here (docs/LISTING-QUALITY.md). Grouping and counts still use every listing.
      const known = (a) => !a.hide && !a.unverified; // known shops only: an unverified shop never supplies a from-price
      const canShow = (o) => known(assessListing(o, { brand: parsed.brand })) && o.stock !== 'out' && shipCoverage(finalizeForDest(o, dest), dest).value !== 'no';
      if (!parsed.size && detectCategory(parsed.text, parsed.category) === 'sneakers') { // prices differ a lot by size: ask, never mix
        const sizes = sizesFound(r.offers.filter(canShow), parsed);
        if (sizes.length >= 2) return json({ needsVariant: true, variantKind: 'size', product: { name: parsed.display }, mode: 'live', label: src.label, ...extra,
          options: sizes.map((o) => ({ label: o.label, query: `${parsed.text} ${o.label}`, count: o.count, from: { price: o.from.price, currency: o.from.currency, shop: o.from.retailerName, country: o.from.country } })) });
      }
      const storages = !parsed.storageGB ? storagesFound(r.offers.filter(canShow), parsed) : []; // any product, not only phones: a missing category must never mix sizes
      if (storages.length >= 2) { // never mix storage sizes: ask which one (but never block on a question with no real choice)
        const fmt = (gb) => (gb >= 1024 ? gb / 1024 + 'TB' : gb + 'GB');
        return json({ needsVariant: true, variantKind: 'storage', product: { name: parsed.display }, mode: 'live', label: src.label, ...extra,
          options: storages.map((o) => ({ label: fmt(o.gb), query: `${parsed.text} ${fmt(o.gb)}`, count: o.count, from: { price: o.from.price, currency: o.from.currency, shop: o.from.retailerName, country: o.from.country } })) });
      }
      const wholesale = r.offers.filter((o) => o.platformKind === 'wholesale');
      const g = groupListings(parsed, r.offers.filter((o) => o.platformKind !== 'wholesale'));
      const category = detectCategory(parsed.text, parsed.category);
      extra.category = category;
      extra.specialists = specialistCoverage(category, marketsFor(env), r.offers.map((o) => o.retailerName));
      extra.groups = { variants: summariseVariants(g.variant.filter(canShow)).map(slimVariant), colours: summariseVariants(g.colour.filter(canShow)).map(slimVariant), ignored: g.rejected + g.suspicious, wholesale: wholesale.length };
      // Colourway names differ from shop to shop. If nothing says the exact colour, rank the same model in other colours, and say so.
      if (!g.exact.length && g.colour.length) { extra.colourNote = `No listing uses the colour "${parsed.colours.join(' ')}". These are the same model in other colour names: check the colour before you buy.`; g.exact = g.colour.slice(); g.colour = []; }
      // The new units differ in something the query did not say (RAM, screen size, capacity): ask, never pick one.
      const split = !g.exact.length && g.split?.options.length >= 2 ? groupListings(parsed, r.offers.filter((o) => o.platformKind !== 'wholesale' && canShow(o))).split : null;
      if (split?.options.length >= 2) return json({ needsVariant: true, variantKind: split.name, product: { name: parsed.display }, mode: 'live', label: src.label, ...extra,
        options: split.options.map((o) => ({ label: o.label, query: `${parsed.text} ${o.label}`, count: o.count, from: { price: o.from.price, currency: o.from.currency, shop: o.from.retailerName, country: o.from.country } })) });
      // Fallback ladder: never "nothing" when listings were fetched. Closest models (labelled, never a winner), else an explained no-match with links.
      if (!g.exact.length && !g.refurbished.length && !g.used.length) {
        const fb = fallbackLadder({ g, parsed, query: q, offers: r.offers, wholesale: wholesale.length, dest, rates: (await ratesP).rates, env, fxFeePct, signedIn: !!(acct(req, env) || pl) });
        return json({ noMatch: true, mode: 'live', label: src.label, exactNone: true, ...extra, ...fb });
      }
      altOffers = { refurbished: g.refurbished.map((o, i) => finalizeForDest(o, dest, i)), used: g.used.map((o, i) => finalizeForDest(o, dest, i)) };
      r = { product: { name: parsed.display || q }, offers: g.exact.map((o, i) => finalizeForDest(o, dest, i)) };
      liveKey = parsed.key; brand = parsed.brand || '';
    }
    if (!r.product) return json({ noMatch: true, mode: src.id, label: src.label, catalog: src.id === 'demo' ? demoCatalog() : undefined });
    offers = r.offers; product = r.product; label = src.label;
  }
  const rates = await ratesP;
  const fx = { date: rates.date, source: rates.source, live: rates.live, ...(rates.fetchedAt ? { fetchedAt: rates.fetchedAt } : {}) };
  const savings = [...(env.SOURCE_MODE || 'demo') === 'demo' && offers[0]?.source === 'demo' ? DEMO_SAVINGS : [], ...(await feedSavings(env).catch(() => [])),
    ...offers.filter((o) => o.coupon).map((o) => ({ host: hostOf(o.url), kind: 'coupon', source: 'user', verifiedAt: 'entered by you', ...o.coupon }))];
  let full = compareOffers(offers, dest, rates.rates, { env, fxFeePct, savings, brand });
  // The search source only links to Google's page. For the top offers, one more lookup returns the seller's own product
  // page, price and shipping. Cached, capped at 3 per comparison, and the price is only replaced when it stays in the same currency.
  // Lookups the budget or deadline cannot afford are dropped here, and a failed lookup is not cached, so neither is stored as "no page".
  if (liveKey && env.SERPAPI_KEY && !ctx.paused && ctx.left() > 1500) {
    const st = getStore(env), ttl = Number(env.LIVE_CACHE_SECONDS) || 900;
    const cands = [full.winner, ...full.others.slice(0, 2)].filter((r) => r && r.offer.productApi && !r.offer.directLink).slice(0, Math.max(0, ctx.max - ctx.calls));
    const got = await Promise.all(cands.map((r) => cached(st, 'r:' + anonId(r.offer.productApi, ''), ttl, () => resolveDirect(r.offer, env, undefined, ctx), { keep: (v) => v !== null || !ctx.lookupFailed }).then((c) => c.value).catch(() => null)));
    let changed = false;
    cands.forEach((r, i) => {
      const d = got[i], o = offers.find((x) => x.id === r.offer.id);
      if (!d || !o) return;
      Object.assign(o, { googleUrl: o.url, url: d.url, directLink: true, shipping: d.shipping, shippingKnown: d.shippingKnown, priceAsOf: new Date().toISOString(), sellerNote: [o.sellerNote, ...d.details].filter(Boolean).join(' · ') || null, productPageChecked: true });
      if (d.price) o.price = d.price;
      if (d.stock && d.stock !== 'unknown') o.stock = d.stock; // the store's own offer text (out of stock, pre-order): applied by compareOffers
      changed = true;
    });
    if (changed) full = compareOffers(offers, dest, rates.rates, { env, fxFeePct, savings, brand });
  }
  // Is the seller page still there, and is it in stock? Live results only, top 5, inside a small time budget. LINK_CHECK=0 turns it off.
  // If the winner is dropped (dead or out of stock) the new winner is checked too, while the budget lasts, so a winner is not
  // shown unchecked when there was time to check it. Otherwise stockCheck says so and the page reads "stock not confirmed".
  const linkResults = {};
  if (liveKey && env.LINK_CHECK !== '0' && full.winner) {
    const until = Date.now() + (Number(env.LINK_CHECK_BUDGET_MS) || 2500);
    const fallback = (o) => (/^https:\/\/(www\.)?google\.[a-z.]+\//.test(o.googleUrl || '') ? o.googleUrl : googleShoppingFallback(o));
    for (let round = 0; round < 3 && full.winner; round++) {
      const rows = [full.winner, ...full.others].filter((r) => r.offer.directLink && !linkResults[linkKey(r.offer)]).slice(0, 5);
      const budgetMs = Math.min(until - Date.now(), ctx.left() - 500);
      if (!rows.length || budgetMs < 300) break;
      const results = await checkOffers(rows.map((r) => r.offer), { max: 5, concurrency: 5, budgetMs, timeoutMs: 1500, readStock: true });
      Object.assign(linkResults, results);
      full = applyLinkResults(full, results, fallback);
      if (!full.winner || linkResults[linkKey(full.winner.offer)]) break;
    }
    const st = getStore(env);
    if (st.durable && Object.keys(linkResults).length) await recordLinkChecks(st, linkResults).catch(() => {});
  }
  // What the page may claim about stock: only what a check of the winner's own page found, with the time it was checked.
  const wr = full.winner && linkResults[linkKey(full.winner.offer)];
  const winnerChecked = !!wr && !/^not checked/.test(wr.reason) && wr.status === 'ok';
  const stockCheck = liveKey ? { checkedAt: new Date().toISOString(), winnerChecked, winnerStock: winnerChecked ? wr.stock || 'unknown' : full.winner?.stock || 'unknown' } : null;
  // Hidden listings (fake or unverified shops, implausible prices) are shown only to the owner: admin token or SHOW_HIDDEN=1.
  const owner = adminOk(req, env);
  if (!(owner || env.SHOW_HIDDEN === '1')) full = { ...full, hidden: [] };
  const signedIn = !!(acct(req, env) || pl || owner);
  // Refurbished and used stock is ranked on its own, never mixed into the new-unit ranking.
  let alt = null, cheapestAny = null;
  const altCounts = altOffers ? { refurbished: altOffers.refurbished.length, used: altOffers.used.length } : null;
  if (altOffers && signedIn) {
    alt = {};
    for (const k of ['refurbished', 'used']) if (altOffers[k].length) { const c = compareOffers(altOffers[k], dest, rates.rates, { env, fxFeePct, brand }); alt[k] = { count: altOffers[k].length, currency: c.currency, winner: c.winner, others: c.others, held: c.held, quality: c.quality }; }
    const best = Object.entries(alt).filter(([, v]) => v.winner).map(([k, v]) => ({ condition: k, row: v.winner })).sort((a, b) => a.row.landed.total - b.row.landed.total)[0];
    if (best && full.winner && best.row.landed.total < full.winner.landed.total) cheapestAny = { condition: best.condition, retailerName: best.row.offer.retailerName, total: best.row.landed.total, currency: full.currency, savingVsNew: Math.round((full.winner.landed.total - best.row.landed.total) * 100) / 100 };
  }
  if (quota.reserved && (full.winner || full.others.length || full.held.length || full.forwarderOnly?.length || altCounts?.refurbished || altCounts?.used)) {
    quota.keep = true; // counts a search that returned results, cached or not
    await commitFreeSearch(getStore(env), quota, env); // a new trial now counts against its network
    usage ={ used: Math.min(quota.used, limitsFor(env).freeAccount), limit: limitsFor(env).freeAccount, plan: 'Free account' };
  }
  let history = null;
  if (liveKey && full.winner) {
    const st = getStore(env);
    await recordPoint(st, liveKey, dest, { price: full.winner.landed.total, currency: full.currency, shop: full.winner.offer.retailerName }).catch(() => {});
    history = summarise(await readHistory(st, liveKey, dest).catch(() => null), full.winner.landed.total);
  }
  const me = acct(req);
  if (me?.real && full.winner && getStore(env).durable) await addHistory(getStore(env), me.id, { q: product.name, dest, cur: full.currency, total: full.winner.landed.total, shop: full.winner.offer.retailerName, mode: offers[0]?.source }, env.APP_SECRET || '').catch(() => {});
  const payload = { product, mode: offers[0]?.source || (liveKey ? 'live' : undefined), label, usage, cacheHit, history, ...extra, alt, altCounts, cheapestAny, newCount: offers.length, fx, fxFeePct, dest, stockCheck, ...(signedIn ? full : limitForAnon(full)) };
  const ls = linkStats(payload), st2 = getStore(env);
  if (st2.durable && (ls.yes || ls.no)) await Promise.all([ls.yes && record(st2, { dims: { aff: 'with your ID' } }), ls.no && record(st2, { dims: { aff: 'plain (no ID for that shop)' } }), ...ls.hosts.map(([h]) => record(st2, { dims: { plainhost: h } }))].filter(Boolean)).catch(() => {});
  return json(payload);
}

const handlers = {
  async status(req, env) {
    return json({
      mode: (!env.SOURCE_MODE || env.SOURCE_MODE === 'none') && env.SERPAPI_KEY ? 'live' : env.SOURCE_MODE || 'demo',
      rating: await summary(getStore(env)).catch(() => null),
      feedback: { enabled: getStore(env).durable && !!env.GOOGLE_CLIENT_ID }, sources: Object.values(SOURCES).map((s) => ({ id: s.id, label: s.label, configured: s.configured(env) })),
      vision: !!env.ANTHROPIC_API_KEY, payments: (/^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY || '') || (razorpayConfigured(env) && /^rzp_(test|live)_/.test(env.RAZORPAY_KEY_ID || '') && (env.PAYMENTS_LIVE === '1' || /^rzp_test_/.test(env.RAZORPAY_KEY_ID)))) && !!env.APP_SECRET,
      provider: razorpayConfigured(env) ? 'razorpay' : /^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY || '') ? 'stripe' : null, // Razorpay (rupees, one-time) wins when its keys are set
      renews: !razorpayConfigured(env),
      affiliate: { amazon: Object.keys(env).filter((k) => /^AMAZON_TAG_[A-Z]{2}$/.test(k) && env[k]).map((k) => k.slice(-2)), flipkart: !!env.FLIPKART_AFFID },
      plans: PLANS, freeSearches: limitsFor(env).freeAccount,
      turnstileSiteKey: abuseConfig(env).on && abuseConfig(env).turnstile ? abuseConfig(env).turnstile.siteKey : null, /* public site key only; the secret stays on the server */ referral: { percent: percentFor(env), enabled: !!env.APP_SECRET && !!(env.SUPABASE_URL || env.GOOGLE_CLIENT_ID) }, contact: env.CONTACT_EMAIL || null, demoCatalog: demoCatalog(), store: getStore(env).kind, limits: limitsFor(env),
      session: paid(req, env) ? { active: true, plan: paid(req, env).plan, searches: PLANS[paid(req, env).plan].searches } : { active: false },
      auth: { supabase: env.SUPABASE_URL && env.SUPABASE_ANON_KEY ? { url: env.SUPABASE_URL.replace(/\/$/, ''), anonKey: env.SUPABASE_ANON_KEY } : null,
        googleClientId: env.GOOGLE_CLIENT_ID || null, demo: demoSignin(env) && !env.SUPABASE_URL, user: acct(req) ? { email: acct(req).email, name: acct(req).name, verified: acct(req).real } : null },
    });
  },

  async resolve(req, env) {
    const b = await body(req);
    if (b.type === 'name') {
      const name = String(b.value || '').trim().slice(0, 140);
      if (!name) throw bad('Type a product name');
      return json({ name, source: 'typed', attrs: attrsOf(name) });
    }
    if (b.type === 'link') {
      const p = parseProductLink(String(b.value || '').trim());
      if (!p || !p.nameGuess) return json({ name: '', source: 'link', note: 'Could not read a product name from that link. Type the name instead.' });
      const sp = specialistByHost(p.host);
      return json({ name: p.nameGuess, source: 'link', note: p.note, retailer: p.host, retailerId: p.retailerId, attrs: attrsOf(p.nameGuess), foundOn: sp ? { name: sp.name, kind: sp.kind, note: sp.note } : null });
    }
    if (b.type === 'image') {
      if (!env.ANTHROPIC_API_KEY) return json({ name: '', source: 'image', fallback: true, note: 'Photo recognition is off because no vision key is set. Type the product name or paste a link.' });
      if (!paid(req, env)) return json({ error: 'Photo search is a paid feature. Open a plan below.', needsPlan: true }, 402);
      const img = b.image;
      if (!img || !/^image\/(jpeg|png|webp)$/.test(img.mime) || typeof img.data !== 'string' || img.data.length > 4_000_000) throw bad('Send a jpeg, png or webp under 3 MB');
      const m = await meter(getStore(env), { id: clientId(req, env, acct(req, env)) + ':' + paid(req, env).sid, signedIn: true, limits: limitsFor(env), kind: 'photo' });
      if (!m.ok) throw bad(m.reason === 'monthly' ? 'Photo search is paused for the month.' : `You have used your ${m.limit} photo searches for today.`, 429);
      const g = await identifyImage(img, env);
      return json({ name: g.name, source: 'image', confidence: g.confidence, note: 'A model guessed this from your photo. Check it before comparing.' });
    }
    throw bad('Unknown input type');
  },

  // Every comparison gets one paid-call budget and deadline (ctx) and at most one reserved free-account search (quota).
  // The finally block refunds a reservation that did not end in results, and records the paid calls for the owner.
  async compare(req, env) {
    const ctx = callCtx(env), quota = { keys: [], reserved: false, keep: false, used: 0, netKey: null };
    try { return await compareCore(req, env, ctx, quota); } finally {
      if (quota.reserved && !quota.keep) for (const k of quota.keys) await getStore(env).incrby(k, -1).catch((e) => safeLog('landed: quota refund failed', e));
      if (ctx.calls) await recordPaidCalls(getStore(env), ctx).catch(() => {});
    }
  },

  async signin(req, env) {
    await throttle(req, env, 'signin', 30);
    const b = await body(req), r = await signIn(b, env), store = getStore(env);
    if (r.verified && store.durable && typeof b.ref === 'string') await recordJoin(store, b.ref, r.user.email, env.APP_SECRET || '').catch(() => {});
    return json(r);
  },

  // The signed-in user's own referral link and tracked credits. Verified accounts only, so it cannot be farmed with fake emails.
  async referral(req, env, u) {
    const a = acct(req, env), store = getStore(env);
    if (!a?.real || !env.APP_SECRET) throw bad('Sign in with a verified account to get your referral link.', 403);
    const code = refCode(a.id, env.APP_SECRET); // the same code every time for the same account, no database needed
    if (store.durable) await ensureCode(store, a.id, env.APP_SECRET).catch(() => {});
    const percent = percentFor(env), origin = env.SITE_URL ? new URL(env.SITE_URL).origin : u.origin;
    const ledger = await stripeLedger(env, code, percent);
    const joins = store.durable ? (await referralStats(store, code)).joins : null;
    return json({ code, link: `${origin}/?ref=${code}`, percent, joins, orders: ledger ? ledger.orders : null, creditCents: ledger ? ledger.creditCents : null, payout: 'Credits are tracked here. The site owner pays them out manually.' });
  },

  async event(req, env) {
    if (req.headers.get('dnt') === '1' || req.headers.get('sec-gpc') === '1') return new Response(null, { status: 204 });
    await throttle(req, env, 'event', 300);
    const ev = cleanEvent(await body(req), req.headers.get('user-agent') || '', req.headers.get('x-vercel-ip-country') || req.headers.get('cf-ipcountry') || '', Object.keys(PLANS));
    if (ev) await record(getStore(env), ev).catch(() => {});
    return new Response(null, { status: 204 });
  },

  async stats(req, env, u) {
    if (!adminOk(req, env)) throw bad('Not found', 404);
    const store = getStore(env);
    const days = Math.max(1, Math.min(90, Math.floor(Number(u.searchParams.get('days'))) || 7));
    return json({ store: store.kind, durable: store.durable, ...(await report(store, days)), paidCalls: await paidReport(store, days), links: await linkReport(store, days),
      freeTrialDenials: await abuseReport(store, days), abuseGuard: abuseConfig(env).on }); // counts by reason only, no identifiers
  },

  // Called after a sign-in: returns the verified identity, and records a referral join once if the visitor came through a link.
  async me(req, env, u) {
    const a = acct(req);
    if (!a) throw bad('Not signed in', 401);
    const store = getStore(env), ref = u.searchParams.get('ref');
    if (ref && a.real && store.durable) await recordJoin(store, ref, a.id, env.APP_SECRET || '').catch(() => {});
    return json({ name: a.name, email: a.email, verified: a.real, provider: a.provider });
  },

  // The account's saved searches. GET lists them, DELETE erases them.
  async history(req, env) {
    const a = acct(req), store = getStore(env);
    if (!a?.real) throw bad('Sign in to see your saved searches.', 401);
    if (!store.durable) return json({ items: [], note: 'Saved searches switch on once the shared store is connected.' });
    if (req.method === 'DELETE') { await clearHistory(store, a.id, env.APP_SECRET || ''); return json({ ok: true }); }
    return json({ items: await listHistory(store, a.id, env.APP_SECRET || '') });
  },

  async feedback(req, env) {
    const a = acct(req, env), store = getStore(env);
    if (!a?.real || !store.durable) throw bad('Ratings are open to signed-in Google accounts once the site is fully set up.', 403);
    await throttle(req, env, 'feedback', 20);
    await rate(store, a.id, Number((await body(req)).stars), env.APP_SECRET || '');
    return json({ ok: true });
  },

  async affiliate(req, env) {
    const b = await body(req);
    const r = buildAffiliateLink(String(b.url || ''), env);
    return json(r, r.ok ? 200 : 400);
  },

  async checkout(req, env) {
    await throttle(req, env, 'checkout', 20);
    const a = acct(req, env);
    if (!a) throw bad('Create a free account or sign in before buying a pass.', 401);
    const b = await body(req);
    if (b.terms !== true) throw bad('Please accept the Terms to continue.', 400);
    if (typeof b.plan !== 'string' || !Object.hasOwn(PLANS, b.plan)) throw bad('Unknown plan');
    if (razorpayConfigured(env)) { // India: rupees through Razorpay. One-time payment, no renewal. Stripe is not used when these keys exist.
      try {
        if (!env.APP_SECRET) throw bad('APP_SECRET is not set', 503);
        const site = env.SITE_URL ? new URL(env.SITE_URL).origin : new URL(req.url).origin;
        const link = await createPaymentLink({ env, planId: b.plan, siteUrl: site, buyer: anonId(a.id, env.APP_SECRET) });
        return json({ url: link.url });
      } catch (e) { if (e.status === 503) return json({ error: e.message, demo: true }, 503); throw e; }
    }
    try { assertTestKey(env.STRIPE_SECRET_KEY); if (!env.APP_SECRET) throw bad('APP_SECRET is not set', 503); } catch (e) { return json({ error: e.message, demo: true }, e.status || 503); }
    const origin = env.SITE_URL ? new URL(env.SITE_URL).origin : new URL(req.url).origin; // set SITE_URL so a spoofed Host header cannot steer the Stripe return link
    const store = getStore(env), salt = env.APP_SECRET;
    let ref = typeof b.ref === 'string' && REF_RE.test(b.ref) && b.ref !== refCode(a.id, salt) && a.real ? b.ref : null; // no self-referral; Stripe records the code with the order
    const form = stripeParams(b.plan, { successUrl: origin + '/?paid={CHECKOUT_SESSION_ID}#pricing', cancelUrl: origin + '/#pricing',
      meta: { ref, buyer: anonId(a.id, salt), real: a.real ? '1' : '0', terms: '1' }, autoRenew: true }); // passes renew until cancelled on the Billing page; the price page and Terms say so before payment
    const r = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'content-type': 'application/x-www-form-urlencoded' }, body: form });
    const j = await r.json();
    if (!r.ok) throw bad('Stripe: ' + (j.error?.message || r.status), 502);
    return json({ url: j.url });
  },

  async session(req, env, u) {
    if (u.searchParams.has('razorpay_payment_id')) { // the buyer returned from Razorpay's page: verify the signed result, then re-read the payment from Razorpay
      await throttle(req, env, 'session', 30);
      const q = Object.fromEntries(['razorpay_payment_id', 'razorpay_payment_link_id', 'razorpay_payment_link_reference_id', 'razorpay_payment_link_status', 'razorpay_signature'].map((k) => [k, u.searchParams.get(k) || '']));
      const c = await claimPayment(q, env);
      const exp = c.createdMs + PLANS[c.plan].days * 86400000;
      if (exp < Date.now()) throw bad('This pass has expired. Buy again.', 402);
      return json({ token: signToken({ plan: c.plan, exp, sid: c.sid }, env.APP_SECRET), plan: c.plan, exp, searches: PLANS[c.plan].searches, recurring: false, autoRenew: false });
    }
    assertTestKey(env.STRIPE_SECRET_KEY);
    const id = u.searchParams.get('id') || '';
    if (!/^cs_test_[A-Za-z0-9]+$/.test(id)) throw bad('Not a test checkout session id');
    const r = await fetch('https://api.stripe.com/v1/checkout/sessions/' + id, { headers: { authorization: 'Bearer ' + env.STRIPE_SECRET_KEY } });
    const s = await r.json();
    if (!r.ok) throw bad('Stripe: ' + (s.error?.message || r.status), 502);
    const plan = s.metadata?.plan;
    if (s.payment_status !== 'paid' || !PLANS[plan]) throw bad('This checkout is not paid', 402);
    let exp = s.created * 1000 + PLANS[plan].days * 86400000, sub = null, per = null, autoRenew = false;
    if (s.mode === 'subscription' && /^sub_[A-Za-z0-9]+$/.test(String(s.subscription || ''))) { // a renewing pass: access follows the subscription, so each paid renewal extends it
      const sr = await fetch(STRIPE + 'subscriptions/' + s.subscription, { headers: { authorization: 'Bearer ' + env.STRIPE_SECRET_KEY } });
      const sb = await sr.json();
      if (!sr.ok) throw bad('Stripe: ' + (sb.error?.message || sr.status), 502);
      per = periodEnd(sb);
      if (!['active', 'trialing'].includes(sb.status) || !per) throw bad('This pass has ended. Buy a new one.', 402);
      exp = per * 1000 + 6 * 3600000; sub = sb.id; autoRenew = !sb.cancel_at_period_end;
    }
    if (exp < Date.now()) throw bad('This checkout has expired. Buy again.', 402);
    const m = s.metadata || {}, store = getStore(env);
    if (m.ref && m.buyer && m.real === '1' && store.durable) await recordOrder(store, { code: m.ref, buyer: m.buyer, sid: id, cents: s.amount_total, percent: percentFor(env) }).catch(() => {});
    return json({ token: signToken({ plan, exp, sid: id, ...(sub ? { sub, per } : {}) }, env.APP_SECRET), plan, exp, searches: PLANS[plan].searches, recurring: !!sub, autoRenew });
  },

  // The billing page: plan, days left, searches used, and whether it renews. Read from the signed pass, plus Stripe for renewing passes.
  async billing(req, env) {
    const store = getStore(env), p = peekToken(req.headers.get('x-plan-token') || '', env.APP_SECRET), out = { signedIn: !!acct(req), pass: null };
    if (p && PLANS[p.plan] && typeof p.exp === 'number') {
      const pl = PLANS[p.plan], now = Date.now(), end = p.per ? p.per * 1000 : p.exp, left = end - now;
      let autoRenew = null, endsAt = end;
      if (p.sub && /^sub_[A-Za-z0-9]+$/.test(p.sub) && env.STRIPE_SECRET_KEY) {
        try {
          const sb = await (await fetch(STRIPE + 'subscriptions/' + p.sub, { headers: { authorization: 'Bearer ' + env.STRIPE_SECRET_KEY } })).json();
          if (sb && sb.id) { autoRenew = !sb.cancel_at_period_end && ['active', 'trialing'].includes(sb.status); if (periodEnd(sb)) endsAt = periodEnd(sb) * 1000; }
        } catch { /* show what the pass itself says */ }
      }
      const used = store.durable ? Number(await store.get(planKey(p)).catch(() => 0)) || 0 : null;
      const msLeft = endsAt - now;
      out.pass = { plan: p.plan, name: pl.name, cents: pl.cents, periodDays: pl.days, searches: pl.searches, used: used == null ? null : Math.min(used, pl.searches),
        startedAt: p.sub ? null : p.exp - pl.days * 86400000, endsAt, daysLeft: Math.max(0, Math.ceil(msLeft / 86400000)), hoursLeft: Math.max(0, Math.floor(msLeft / 3600000)),
        status: msLeft <= 0 ? 'expired' : msLeft < 2 * 86400000 ? 'expiring' : 'active', recurring: !!p.sub, autoRenew };
    }
    return json(out);
  },

  // Turn auto-renew off or on for a renewing pass. Needs the signed-in account and the pass; Stripe does the rest at the end of the period.
  async autorenew(req, env) {
    await throttle(req, env, 'autorenew', 20);
    if (!acct(req)) throw bad('Sign in to change your pass.', 401);
    const p = peekToken(req.headers.get('x-plan-token') || '', env.APP_SECRET), b = await body(req);
    if (!p || !PLANS[p.plan] || !/^sub_[A-Za-z0-9]+$/.test(String(p.sub || ''))) throw bad('This pass is not a renewing one.', 400);
    if (typeof b.on !== 'boolean') throw bad('Send on: true or false');
    assertTestKey(env.STRIPE_SECRET_KEY);
    const r = await fetch(STRIPE + 'subscriptions/' + p.sub, { method: 'POST', headers: { authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ cancel_at_period_end: String(!b.on) }) });
    const j = await r.json();
    if (!r.ok) throw bad('Stripe could not change this: ' + (j.error?.message || r.status) + ' (the payment key may need the Subscriptions permission).', 502);
    return json({ autoRenew: !j.cancel_at_period_end, endsAt: (periodEnd(j) || 0) * 1000 });
  },
};

// Orders dashboard, saved addresses (stored in the user's own Supabase rows) and the import-to-India estimate.
Object.assign(handlers, orderHandlers({ json, body, throttle, requireAccount: acct, token: (req) => (req.headers.get('authorization') || '').replace(/^Bearer /, '') }), {
  async importcost(req, env) {
    await throttle(req, env, 'importcost', 60);
    if (req.method !== 'POST') throw bad('Method not allowed', 405);
    const b = await body(req), rates = await getRates();
    return json(importQuote({ price: b.price, currency: b.currency, shipping: b.shipping, origin: b.origin, category: b.category || undefined, title: b.title }, rates, { fxFeePct: Math.min(10, Math.max(0, Number(b.fxFeePct) || 0)) }));
  },
});
// Partner program: public rate card and applications, public Sponsored slots, owner-only queue and outreach templates.
Object.assign(handlers, partnerHandlers({ json, bad, body, throttle, adminOk, getStore }));
// Trusted couriers and forwarders directory (read-only) and the browser-extension API.
Object.assign(handlers, forwarderHandlers({ json, bad, throttle }));
Object.assign(handlers, extHandlers({ json, bad, body, throttle, acct, getStore, route }));
// Shop checker, buy-or-import decision and price watches.
Object.assign(handlers, valueHandlers({ json, bad, body, throttle, acct, getStore, paid, getRates }));

export async function route(req, env = process.env) {
  registerSecrets(env);
  const u = new URL(req.url);
  ACCT.set(req, await resolveAccount(req, env).catch(() => null));
  const name = u.pathname.split('/').filter(Boolean).pop();
  const h = Object.hasOwn(handlers, name) ? handlers[name] : null;
  if (!h) return json({ error: 'Not found' }, 404);
  try { return await h(req, env, u); } catch (e) {
    // Known errors keep one shape: { error } plus a few flags. The message is scrubbed: upstream text (Stripe, a feed) can carry secrets.
    if (Number.isInteger(e?.status) && e.status >= 400 && e.status <= 599) return json({ error: redact(e.message), ...(e.needsPlan ? { needsPlan: true } : {}), ...(e.extra || {}) }, e.status);
    safeLog('landed: unexpected error', e); // scrubbed of keys and tokens, and never echoed to the client
    return json({ error: 'Something went wrong. Try again.' }, 500);
  }
}
