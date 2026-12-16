// Partner program: applications, the Sponsored data file, the rate card and the price-feed row check.
// RANKING ISOLATION: lib/compare.js and lib/trust.js never import this file (a test checks). Nothing here can reorder,
// crown or relabel a ranked offer. Payment buys a labelled Sponsored slot and feed hosting, never position.
// This module never sends email, never fetches a partner's feed URL (no SSRF) and never takes payment.
import SPONSORED from '../data/sponsored.json' with { type: 'json' };
import RATE_CARD from '../data/rate-card.json' with { type: 'json' };
import TEMPLATES from '../data/outreach-templates.json' with { type: 'json' };
import { anonId } from './store.js';
import { REGIONS } from './landed.js';

export const CATEGORIES = ['phone', 'laptop', 'audio', 'watch', 'camera', 'console', 'tv', 'sneakers', 'clothing', 'appliance', 'general'];
export const TIERS = ['verified', 'sponsored', 'feed'];
export const SPONSORED_LABEL = 'Sponsored';
export const SPONSORED_REL = 'sponsored nofollow noopener';
const RETAIN_DAYS = 365, QUEUE_MAX = 500, SPONSORED_MAX = 2;
const EMAIL_RE = /^[^\s@<>"]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;
// Words that would make a paid slot look like a ranking verdict. Sponsored copy may not use them.
const CLAIM_RE = /\b(cheapest|lowest|best\s*(price|deal|buy|value|seller)?|top[\s-]*(rated|pick|seller|ranked)|winner|ranked|guarantee[d]?|number\s*one|no\.?\s*1)\b|#\s*1/i;

const text = (v, min, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '').slice(0, max + 1);
const httpsUrl = (v) => { if (typeof v !== 'string' || v.length > 2048) return null; try { const u = new URL(v.trim()); return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : null; } catch { return null; } };

// The public form. Business contact only: company, a contact name and a work email. No phone, address or ID numbers.
export function validateSubmission(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return { ok: false, errors: ['Send the form as JSON'] };
  const errors = [], out = {};
  const field = (k, label, min, max, required = true) => {
    const v = text(b[k], min, max);
    if (!v) { if (required) errors.push(`${label} is required`); return; }
    if (v.length < min || v.length > max) errors.push(`${label} must be ${min} to ${max} characters`);
    else if (/[<>]/.test(v)) errors.push(`${label} cannot contain < or >`);
    else out[k] = v;
  };
  field('company', 'Company', 2, 100);
  field('contactName', 'Contact name', 2, 80);
  field('message', 'Message', 1, 1000, false);
  const email = text(b.email, 3, 254);
  if (!EMAIL_RE.test(email) || email.length > 254) errors.push('A valid business email is required'); else out.email = email.toLowerCase();
  const site = httpsUrl(b.website);
  if (!site) errors.push('Website must be an https link'); else out.website = site;
  if (!CATEGORIES.includes(b.category)) errors.push('Pick a product category'); else out.category = b.category;
  if (b.feedUrl != null && b.feedUrl !== '') { const f = httpsUrl(b.feedUrl); if (!f) errors.push('Feed link must be an https link'); else out.feedUrl = f; } // stored only, never fetched here
  const tiers = Array.isArray(b.tiers) ? [...new Set(b.tiers)] : [];
  if (!tiers.length || tiers.some((t) => !TIERS.includes(t))) errors.push('Pick at least one option: verified, sponsored or feed'); else out.tiers = tiers;
  if (b.agree !== true) errors.push('Please confirm we may email you about this request');
  return errors.length ? { ok: false, errors } : { ok: true, value: out };
}

// Saves one application. The key is a salted hash of company + email, so a resubmission replaces the earlier one.
export async function saveSubmission(store, value, { salt = '', now = Date.now() } = {}) {
  const id = anonId(value.company.toLowerCase() + '|' + value.email, salt).slice(0, 16);
  const idx = await store.smembers('p:idx');
  // shortcut: the store has no set-remove, so expired or deleted ids stay in the index; past the cap we count live entries instead. Add srem if the queue grows large.
  if (!idx.includes(id) && idx.length >= QUEUE_MAX && (await listQueue(store)).length >= QUEUE_MAX) throw Object.assign(new Error('The partner queue is full. Please email us instead.'), { status: 503 });
  const ttl = RETAIN_DAYS * 86400;
  await store.set('p:sub:' + id, JSON.stringify({ id, ...value, receivedAt: new Date(now).toISOString(), status: 'new' }), ttl);
  await store.sadd('p:idx', id, ttl);
  return id;
}

export async function listQueue(store) {
  const ids = await store.smembers('p:idx');
  const rows = await Promise.all(ids.map((id) => store.get('p:sub:' + id).then((v) => { try { return v ? JSON.parse(v) : null; } catch { return null; } })));
  return rows.filter(Boolean).sort((a, b) => String(b.receivedAt).localeCompare(String(a.receivedAt)));
}

// Sponsored data file check. Bad items are dropped with a reason; the label and rel are fixed here, not read from the file.
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export function validateSponsored(data) {
  const items = [], errors = [], seen = new Set();
  for (const [i, s] of (Array.isArray(data?.items) ? data.items : []).entries()) {
    const e = [], n = `Item ${i + 1}`;
    if (!s || typeof s !== 'object') { errors.push(`${n}: not an object`); continue; }
    if (typeof s.id !== 'string' || !/^[a-z0-9-]{3,40}$/.test(s.id) || seen.has(s.id)) e.push('id missing, malformed or repeated');
    const advertiser = text(s.advertiser, 2, 80), title = text(s.title, 3, 80), blurb = text(s.blurb, 0, 160);
    if (advertiser.length < 2 || advertiser.length > 80) e.push('advertiser must be 2 to 80 characters');
    if (title.length < 3 || title.length > 80) e.push('title must be 3 to 80 characters');
    if (blurb.length > 160) e.push('blurb must be up to 160 characters');
    if (CLAIM_RE.test(title + ' ' + blurb)) e.push('copy makes a ranking or price claim (cheapest, best, #1 and similar are not allowed)');
    const url = httpsUrl(s.url);
    if (!url) e.push('url must be https');
    if (!CATEGORIES.includes(s.category)) e.push('category is not known');
    if (!DAY_RE.test(s.start || '') || !DAY_RE.test(s.end || '') || s.end < s.start) e.push('start and end must be YYYY-MM-DD with end on or after start');
    if (e.length) { errors.push(`${n}: ${e.join('; ')}`); continue; }
    seen.add(s.id);
    items.push({ id: s.id, advertiser, title, blurb, url, category: s.category, start: s.start, end: s.end, label: SPONSORED_LABEL, rel: SPONSORED_REL, sponsored: true });
  }
  return { items, errors };
}

// Items live today for a category. Never sorted by price and never merged into a comparison.
export function activeSponsored(category, { data = SPONSORED, now = Date.now(), max = SPONSORED_MAX } = {}) {
  const today = new Date(now).toISOString().slice(0, 10);
  return validateSponsored(data).items.filter((s) => (!category || s.category === category) && s.start <= today && today <= s.end).slice(0, max);
}

// Rate card with the owner's prices from env PARTNER_RATES (JSON). No price set means "Rates on request". The
// Verified badge is never priced, whatever the env says. No audience numbers are ever added here.
export function rateCard(env = {}) {
  let rates = {};
  try { const r = JSON.parse(env.PARTNER_RATES || '{}'); if (r && typeof r === 'object') rates = r; } catch { /* bad JSON means no prices */ }
  return RATE_CARD.tiers.map((t) => ({ id: t.id, name: t.name, what: t.what, never: t.never, paid: t.paid,
    price: !t.paid ? 'Free. Earned with documents, never sold.' : typeof rates[t.id] === 'string' && rates[t.id].trim() && !/[<>]/.test(rates[t.id]) ? rates[t.id].trim().slice(0, 60) : 'Rates on request' }));
}

// One row of a brand's official price feed (spec in docs/PARTNER-PROGRAM.md). Produces an offer in the same shape as
// every other source, with source 'feed'. Fields like rank, boost, priority or sponsored are ignored on purpose.
const FEED_SELLERS = new Set(['brand_official', 'authorised_retailer', 'factory_outlet']);
export function validateFeedRow(r, i = 0) {
  const n = `Row ${i + 1}`;
  if (!r || typeof r !== 'object') return { ok: false, error: `${n}: not an object` };
  const url = httpsUrl(r.url), price = Number(r.price), shipping = Number(r.shipping ?? 0), title = text(r.title, 2, 140);
  if (!title || title.length < 2 || /[<>]/.test(title)) return { ok: false, error: `${n}: title is required, 2 to 140 characters, no < or >` };
  if (!url) return { ok: false, error: `${n}: url must be https` };
  if (!(price > 0 && price < 1e9) || !(shipping >= 0 && shipping < 1e9)) return { ok: false, error: `${n}: price and shipping must be numbers above 0` };
  if (!['USD', 'INR', 'EUR', 'GBP', 'AED'].includes(r.currency)) return { ok: false, error: `${n}: unsupported currency` };
  if (typeof r.country !== 'string' || !Object.hasOwn(REGIONS, r.country)) return { ok: false, error: `${n}: unsupported country` };
  if (!['in_stock', 'out_of_stock'].includes(r.stock)) return { ok: false, error: `${n}: stock must be in_stock or out_of_stock` };
  const rd = r.returnDays == null ? null : Number(r.returnDays);
  if (rd !== null && !(Number.isInteger(rd) && rd >= 0 && rd <= 3650)) return { ok: false, error: `${n}: returnDays must be a whole number from 0 to 3650` };
  if (typeof r.updatedAt !== 'string' || Number.isNaN(Date.parse(r.updatedAt))) return { ok: false, error: `${n}: updatedAt must be an ISO date` };
  return { ok: true, offer: { id: 'feed-' + i, retailerName: text(r.seller, 1, 60) || new URL(url).hostname, url, country: r.country, price, currency: r.currency, shipping,
    sellerType: FEED_SELLERS.has(r.sellerType) ? r.sellerType : null, returnDays: rd, warrantyValidInDest: r.warrantyValidInDest === true ? true : r.warrantyValidInDest === false ? false : null,
    buyerProtection: null, dutiesIncluded: r.dutiesIncluded === true, shipsToDest: r.shipsToDest === true, rating: null, inStock: r.stock === 'in_stock', priceAsOf: new Date(r.updatedAt).toISOString(), source: 'feed' } };
}

// Route handlers. Wired into lib/router.js with the patch in docs/PARTNER-PROGRAM.md.
// GET /api/partners: public rate card. POST /api/partners: application. GET /api/sponsored?category=: public slots.
// GET /api/partnerqueue and GET /api/outreachtemplates: owner only (ADMIN_TOKEN), 404 for anyone else, like /api/stats.
export function partnerHandlers({ json, bad, body, throttle, adminOk, getStore }) {
  return {
    async partners(req, env) {
      if (req.method === 'GET') return json({ tiers: rateCard(env), categories: CATEGORIES, sponsoredLabel: SPONSORED_LABEL, contact: env.CONTACT_EMAIL || null, retentionDays: RETAIN_DAYS });
      if (req.method !== 'POST') throw bad('Method not allowed', 405);
      await throttle(req, env, 'partners', Number(env.PARTNER_DAILY_MAX) || 5); // hook point: per client per day
      const b = await body(req);
      if (typeof b.hp === 'string' && b.hp) return json({ ok: true }); // honeypot filled: a bot, quietly dropped
      const v = validateSubmission(b);
      if (!v.ok) throw bad(v.errors.join('. '));
      const store = getStore(env);
      if (!store.durable && env.PARTNER_ALLOW_MEMORY !== '1') throw bad(`Partner applications are not switched on yet.${env.CONTACT_EMAIL ? ' Please email ' + env.CONTACT_EMAIL + '.' : ''}`, 503);
      await saveSubmission(store, v.value, { salt: env.APP_SECRET || '' });
      return json({ ok: true, message: 'Thanks. We read every application by hand and reply by email. Nothing is charged through this site.' });
    },
    async partnerqueue(req, env, u) {
      if (!adminOk(req, env)) throw bad('Not found', 404);
      if (req.method === 'DELETE') { // erase one application on request (DPDP, GDPR)
        const id = u?.searchParams.get('id') || '';
        if (!/^[0-9a-f]{16}$/.test(id)) throw bad('Send ?id= with the 16-character application id');
        await getStore(env).set('p:sub:' + id, '', 1);
        return json({ ok: true, deleted: id });
      }
      return json({ items: await listQueue(getStore(env)), durable: getStore(env).durable });
    },
    async sponsored(req, env, u) {
      const c = u?.searchParams.get('category') || '';
      if (c && !CATEGORIES.includes(c)) throw bad('Unknown category');
      return json({ label: SPONSORED_LABEL, rel: SPONSORED_REL, note: 'Paid placement. Not part of the ranking.', items: activeSponsored(c || null) });
    },
    async outreachtemplates(req, env) {
      if (!adminOk(req, env)) throw bad('Not found', 404);
      return json({ ...TEMPLATES, rates: Object.fromEntries(rateCard(env).map((t) => [t.id, t.price])) });
    },
  };
}
