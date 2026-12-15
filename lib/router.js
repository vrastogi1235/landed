import { getRates } from './fx.js';
import { REGIONS } from './landed.js';
import { compareOffers, limitForAnon } from './compare.js';
import { getStore, anonId } from './store.js';
import { limitsFor, meter, cached } from './limits.js';
import { rate, summary } from './feedback.js';
import { SECURITY_HEADERS } from './security.js';
import { signIn, authSecret, demoSignin } from './auth.js';
import { buildAffiliateLink } from './affiliate.js';
import { parseProductLink } from './linkparse.js';
import { pickSource, demoCatalog, SOURCES, DEMO_SAVINGS, feedSavings } from './sources.js';
import { hostOf } from './savings.js';
import { identifyImage } from './vision.js';
import { ensureCode, recordJoin, recordOrder, referralStats, ownerOf, refCode, percentFor, REF_RE } from './referral.js';
import { cleanEvent, record, report, adminOk } from './analytics.js';
import { PLANS, stripeParams, assertTestKey, signToken, verifyToken } from './plans.js';

const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...SECURITY_HEADERS } });
const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const MAX_BODY = 5_000_000;
const body = async (req) => {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > MAX_BODY) throw bad('Request too large', 413);
  const t = await req.text();
  if (t.length > MAX_BODY) throw bad('Request too large', 413);
  try { const j = JSON.parse(t); if (j && typeof j === 'object') return j; } catch { /* fall through */ }
  throw bad('Send a JSON body');
};
const acct = (req, env) => { const p = verifyToken((req.headers.get('authorization') || '').replace(/^Bearer /, ''), authSecret(env)); return p?.kind === 'acct' ? p : null; };
const paid = (req, env) => { const p = verifyToken(req.headers.get('x-plan-token') || '', env.APP_SECRET); return p && PLANS[p.plan] ? p : null; };

function cleanOffer(o, i) {
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : Number(v));
  const price = num(o.price), shipping = num(o.shipping || 0);
  let u; try { u = new URL(o.url); } catch { throw bad(`Offer ${i + 1}: URL is not valid`); }
  if (!/^https?:$/.test(u.protocol)) throw bad(`Offer ${i + 1}: URL must be http or https`);
  if (!(price > 0) || !(shipping >= 0)) throw bad(`Offer ${i + 1}: price must be above 0`);
  if (!['USD', 'INR', 'EUR', 'GBP', 'AED'].includes(o.currency)) throw bad(`Offer ${i + 1}: unsupported currency`);
  if (!REGIONS[o.country]) throw bad(`Offer ${i + 1}: unsupported country`);
  const tri = (v) => (v === true || v === false ? v : null);
  return { id: 'user-' + i, retailerName: String(o.retailerName || u.hostname).slice(0, 60), url: u.toString(), country: o.country, price, currency: o.currency, shipping,
    sellerType: o.sellerType || null, sellerName: o.sellerName ? String(o.sellerName).slice(0, 60) : null, returnDays: o.returnDays == null || o.returnDays === '' ? null : Number(o.returnDays),
    warrantyValidInDest: tri(o.warrantyValidInDest), buyerProtection: tri(o.buyerProtection), dutiesIncluded: o.dutiesIncluded === true, rating: null, coupon: Number(o.couponPercent) > 0 && Number(o.couponPercent) <= 90 ? { code: String(o.couponCode || '').slice(0, 30) || null, percent: Number(o.couponPercent), maxDiscount: Number(o.couponMax) > 0 ? Number(o.couponMax) : undefined } : null, priceAsOf: 'entered by you', source: 'user' };
}

const clientId = (req, env, a) => a?.real ? 'u:' + a.email : 'ip:' + anonId((req.headers.get('x-forwarded-for') || req.headers.get('x-nf-client-connection-ip') || 'unknown').split(',')[0].trim(), env.APP_SECRET || '');
const tooMany = (m, a, limits) => bad(m.reason === 'monthly' ? 'Search is paused for the month to protect running costs. Try again next month.'
  : a ? `You have used your ${m.limit} fresh searches for today. Cached results still work.` : `You have used your ${m.limit} free searches for today. Create a free account for ${limits.account} a day.`, 429);

// Light per-client throttle for endpoints that cost nothing but invite abuse (sign-in, checkout, photo uploads).
async function throttle(req, env, name, max) {
  const m = await meter(getStore(env), { id: name + ':' + clientId(req, env, null), signedIn: false, limits: { anon: max, monthly: 1e9 }, kind: 'hit' });
  if (!m.ok) throw bad('Too many requests. Try again later.', 429);
}

const handlers = {
  async status(req, env) {
    return json({
      mode: env.SOURCE_MODE || 'demo',
      rating: await summary(getStore(env)).catch(() => null),
      feedback: { enabled: getStore(env).durable && !!env.GOOGLE_CLIENT_ID }, sources: Object.values(SOURCES).map((s) => ({ id: s.id, label: s.label, configured: s.configured(env) })),
      vision: !!env.ANTHROPIC_API_KEY, payments: /^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY || '') && !!env.APP_SECRET,
      affiliate: { amazon: Object.keys(env).filter((k) => /^AMAZON_TAG_[A-Z]{2}$/.test(k) && env[k]).map((k) => k.slice(-2)), flipkart: !!env.FLIPKART_AFFID },
      plans: PLANS, referral: { percent: percentFor(env), enabled: getStore(env).durable && !!env.GOOGLE_CLIENT_ID }, contact: env.CONTACT_EMAIL || null, demoCatalog: demoCatalog(), store: getStore(env).kind, limits: limitsFor(env),
      session: paid(req, env) ? { active: true, plan: paid(req, env).plan, searches: PLANS[paid(req, env).plan].searches } : { active: false },
      auth: { googleClientId: env.GOOGLE_CLIENT_ID || null, demo: demoSignin(env), user: acct(req, env) ? { email: acct(req, env).email, name: acct(req, env).name } : null },
    });
  },

  async resolve(req, env) {
    const b = await body(req);
    if (b.type === 'name') {
      const name = String(b.value || '').trim().slice(0, 140);
      if (!name) throw bad('Type a product name');
      return json({ name, source: 'typed' });
    }
    if (b.type === 'link') {
      const p = parseProductLink(String(b.value || '').trim());
      if (!p || !p.nameGuess) return json({ name: '', source: 'link', note: 'Could not read a product name from that link. Type the name instead.' });
      return json({ name: p.nameGuess, source: 'link', note: p.note, retailer: p.host, retailerId: p.retailerId });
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

  async compare(req, env) {
    const b = await body(req);
    const dest = b.dest;
    if (!REGIONS[dest]) throw bad('Pick the country you live in');
    const fxFeePct = Math.min(10, Math.max(0, Number(b.fxFeePct) || 0));
    const rates = await getRates();
    const pl = paid(req, env);
    let offers, product, label, usage = null, cacheHit = false;
    if (Array.isArray(b.offers) && b.offers.length) {
      if (b.offers.length > 20) throw bad('Up to 20 offers');
      offers = b.offers.map(cleanOffer); product = { name: String(b.query || 'Your offers').slice(0, 140) }; label = 'Your own entered offers. Prices are what you typed.';
    } else {
      const q = String(b.query || '').trim();
      if (!q) throw bad('Type a product name');
      const src = pickSource(env);
      if (src.id === 'none') return json({ unavailable: true, label: src.label });
      const store = getStore(env), limits = limitsFor(env), a = acct(req, env);
      let r;
      if (src.id === 'demo' && env.METER_DEMO !== '1') r = await src.search(q, env); // demo data costs nothing
      else {
        if (src.billable && !store.durable) throw bad('A paid data source needs a shared store for limits. Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN first.', 503);
        const c = await cached(store, `c:${src.id}:${q.toLowerCase().replace(/\s+/g, ' ')}`, Number(env.CACHE_TTL_SECONDS) || 10800, async () => {
          if (pl) { // a purchased pass has its own hard cap, counted per purchase
            const used = await store.incr('q:plan:' + pl.sid, 8 * 86400), cap = PLANS[pl.plan].searches;
            if (used > cap) throw bad(`You have used all ${cap} searches in your ${PLANS[pl.plan].name}. Cached results still work. Buy another pass to keep searching.`, 429);
            usage = { used, limit: cap, plan: PLANS[pl.plan].name };
          } else {
            const m = await meter(store, { id: clientId(req, env, a), signedIn: !!a, limits });
            if (!m.ok) throw tooMany(m, a, limits);
            usage = { used: m.used, limit: m.limit };
          }
          return src.search(q, env);
        });
        r = c.value; cacheHit = c.hit;
      }
      if (!r.product) return json({ noMatch: true, mode: src.id, label: src.label, catalog: src.id === 'demo' ? demoCatalog() : undefined });
      offers = r.offers; product = r.product; label = src.label;
    }
    const fx = { date: rates.date, source: rates.source, live: rates.live };
    const savings = [...(env.SOURCE_MODE || 'demo') === 'demo' && offers[0]?.source === 'demo' ? DEMO_SAVINGS : [], ...(await feedSavings(env).catch(() => [])),
      ...offers.filter((o) => o.coupon).map((o) => ({ host: hostOf(o.url), kind: 'coupon', source: 'user', verifiedAt: 'entered by you', ...o.coupon }))];
    const full = compareOffers(offers, dest, rates.rates, { env, fxFeePct, savings });
    return json({ product, mode: offers[0]?.source, label, usage, cacheHit, fx, fxFeePct, dest, ...(acct(req, env) || pl ? full : limitForAnon(full)) });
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
    if (!a?.real || !store.durable || !env.APP_SECRET) throw bad('Referral rewards switch on once verified sign-in and the shared store are set up.', 403);
    const code = await ensureCode(store, a.email, env.APP_SECRET);
    const origin = env.SITE_URL ? new URL(env.SITE_URL).origin : u.origin;
    return json({ code, link: `${origin}/?ref=${code}`, percent: percentFor(env), ...(await referralStats(store, code)), payout: 'Credits are tracked here. The site owner pays them out manually.' });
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
    return json({ store: store.kind, durable: store.durable, ...(await report(store, Math.min(90, Number(u.searchParams.get('days')) || 7))) });
  },

  async feedback(req, env) {
    const a = acct(req, env), store = getStore(env);
    if (!a?.real || !store.durable) throw bad('Ratings are open to signed-in Google accounts once the site is fully set up.', 403);
    await throttle(req, env, 'feedback', 20);
    await rate(store, a.email, Number((await body(req)).stars), env.APP_SECRET || '');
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
    try { assertTestKey(env.STRIPE_SECRET_KEY); if (!env.APP_SECRET) throw bad('APP_SECRET is not set', 503); } catch (e) { return json({ error: e.message, demo: true }, e.status || 503); }
    const origin = env.SITE_URL ? new URL(env.SITE_URL).origin : new URL(req.url).origin; // set SITE_URL so a spoofed Host header cannot steer the Stripe return link
    const store = getStore(env), salt = env.APP_SECRET;
    let ref = typeof b.ref === 'string' && REF_RE.test(b.ref) && b.ref !== refCode(a.email, salt) && a.real && store.durable && await ownerOf(store, b.ref).catch(() => null) ? b.ref : null; // no self-referral
    const form = stripeParams(b.plan, { successUrl: origin + '/?paid={CHECKOUT_SESSION_ID}#pricing', cancelUrl: origin + '/#pricing',
      meta: { ref, buyer: anonId(a.email, salt), real: a.real ? '1' : '0', terms: '1' } });
    const r = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'content-type': 'application/x-www-form-urlencoded' }, body: form });
    const j = await r.json();
    if (!r.ok) throw bad('Stripe: ' + (j.error?.message || r.status), 502);
    return json({ url: j.url });
  },

  async session(req, env, u) {
    assertTestKey(env.STRIPE_SECRET_KEY);
    const id = u.searchParams.get('id') || '';
    if (!/^cs_test_[A-Za-z0-9]+$/.test(id)) throw bad('Not a test checkout session id');
    const r = await fetch('https://api.stripe.com/v1/checkout/sessions/' + id, { headers: { authorization: 'Bearer ' + env.STRIPE_SECRET_KEY } });
    const s = await r.json();
    if (!r.ok) throw bad('Stripe: ' + (s.error?.message || r.status), 502);
    const plan = s.metadata?.plan;
    if (s.payment_status !== 'paid' || !PLANS[plan]) throw bad('This checkout is not paid', 402);
    const exp = s.created * 1000 + PLANS[plan].days * 86400000;
    if (exp < Date.now()) throw bad('This checkout has expired. Buy again.', 402);
    const m = s.metadata || {}, store = getStore(env);
    if (m.ref && m.buyer && m.real === '1' && store.durable) await recordOrder(store, { code: m.ref, buyer: m.buyer, sid: id, cents: s.amount_total, percent: percentFor(env) }).catch(() => {});
    return json({ token: signToken({ plan, exp, sid: id }, env.APP_SECRET), plan, exp, searches: PLANS[plan].searches });
  },
};

export async function route(req, env = process.env) {
  const u = new URL(req.url);
  const name = u.pathname.split('/').filter(Boolean).pop();
  const h = Object.hasOwn(handlers, name) ? handlers[name] : null;
  if (!h) return json({ error: 'Not found' }, 404);
  try { return await h(req, env, u); } catch (e) {
    if (e.status) return json({ error: e.message }, e.status);
    console.error('landed: unexpected error', e); // never echo internals to the client
    return json({ error: 'Something went wrong. Try again.' }, 500);
  }
}
