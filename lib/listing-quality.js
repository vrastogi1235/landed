// Should a listing be shown at all? Pure functions, no network. See docs/LISTING-QUALITY.md.
// Hiding applies to LIVE search listings only: offers a person typed in, and demo data, are never hidden.
// A hidden listing is never used for a winner or a "cheapest" claim. It is counted (quality.hidden) and shown only to the owner.
import { nameTokens, RETAILER_TABLE } from './retailers.js';

// ---------------------------------------------------------------- stock text
// Order matters: "not in stock" phrases are tested before "in stock" ones ("nicht auf Lager" contains "auf Lager").
const OUT = [/\bout of stock\b/i, /\bcurrently unavailable\b/i, /\bsold out\b/i, /\btemporarily (out of stock|unavailable)\b/i, /\bno longer available\b/i, /\bdiscontinued\b/i, /\b(item|product) (is )?unavailable\b/i, // "delivery not available" is about delivery, not stock
  /nicht (vorrätig|auf lager|lieferbar|verfügbar)/i, /\bausverkauft\b/i, /derzeit nicht/i, /\bvergriffen\b/i,
  /स्टॉक में नहीं/, /आउट ऑफ स्टॉक/, /उपलब्ध नहीं/, /बिक गया/,
  /غير متوفر/, /غير متاح/, /نفدت الكمية/, /نفد من المخزون/, /إنتهى من المخزون/];
const PRE = [/\bpre-?order\b/i, /\bback-?\s?order(ed)?\b/i, /\bcoming soon\b/i, /\bavailable for pre/i, /\bvorbestell/i, /\bvorverkauf\b/i, /प्री-?ऑर्डर/, /طلب مسبق/];
const IN = [/\bin stock\b/i, /\bavailable now\b/i, /\bonly \d+ left\b/i, /\blimited stock\b/i, /\bauf lager\b/i, /\bvorrätig\b/i, /\bsofort lieferbar\b/i, /स्टॉक में/, /متوفر/, /متاح/];

// Reads availability from short texts (SerpApi `delivery`, `tag`, `extensions`, store `details_and_offers`).
// Returns 'out' | 'preorder' | 'in' | 'unknown'. Absence of text is 'unknown', never 'in'.
export function stockFromText(...texts) {
  const t = texts.flat().filter((x) => typeof x === 'string' && x).join(' • ').slice(0, 2000);
  if (!t) return 'unknown';
  if (OUT.some((r) => r.test(t))) return 'out';
  if (PRE.some((r) => r.test(t))) return 'preorder';
  if (IN.some((r) => r.test(t))) return 'in';
  return 'unknown';
}

// schema.org ItemAvailability values. InStoreOnly is not something you can order online, so it says nothing either way.
const SCHEMA = { outofstock: 'out', soldout: 'out', discontinued: 'out', preorder: 'preorder', presale: 'preorder', backorder: 'preorder', instock: 'in', limitedavailability: 'in', onlineonly: 'in' };
const META = { instock: 'in', 'in stock': 'in', available: 'in', oos: 'out', outofstock: 'out', 'out of stock': 'out', soldout: 'out', discontinued: 'out', preorder: 'preorder', 'pre-order': 'preorder', 'available for order': 'preorder', backorder: 'preorder', pending: 'unknown' };
const schemaValue = (v) => SCHEMA[String(v || '').toLowerCase().replace(/^https?:\/\/schema\.org\//, '').replace(/[^a-z]/g, '')] || null;
function collect(node, out, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 12 || out.length > 50) return;
  if (Array.isArray(node)) { for (const n of node) collect(n, out, depth + 1); return; }
  for (const [k, v] of Object.entries(node)) {
    if (k === 'availability') { const s = schemaValue(typeof v === 'object' && v ? v['@id'] || v.name : v); if (s) out.push(s); }
    else if (v && typeof v === 'object') collect(v, out, depth + 1);
  }
}
// One answer from several offers on one page: all agree, or 'unknown'. A page that lists another size as in stock says nothing
// about the size we compared, so mixed signals are never read as in stock.
const agree = (list) => (!list.length ? 'unknown' : list.every((s) => s === list[0]) ? list[0] : 'unknown');

// Reads availability from the HTML the link check already fetched (first 64KB). Never claims in stock from absence of text.
export function stockFromHtml(html) {
  const h = typeof html === 'string' ? html.slice(0, 65536) : '';
  if (!h) return 'unknown';
  const found = [];
  for (const m of h.matchAll(/<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    const raw = m[1].trim();
    try { collect(JSON.parse(raw), found); } catch { // malformed JSON-LD is common: fall back to the plain key/value pairs
      for (const a of raw.matchAll(/"availability"\s*:\s*"([^"]{1,80})"/g)) { const s = schemaValue(a[1]); if (s) found.push(s); }
    }
  }
  if (found.length) return agree(found);
  const meta = [];
  for (const m of h.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0], prop = (tag.match(/\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i) || [])[1]?.toLowerCase();
    if (!['og:availability', 'product:availability', 'availability'].includes(prop)) continue;
    const c = (tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
    const s = META[c.toLowerCase().trim()] || schemaValue(c);
    if (s && s !== 'unknown') meta.push(s);
  }
  if (meta.length) return agree(meta);
  // Visible text only inside an element whose id or class says availability or stock (Amazon uses id="availability").
  // Elsewhere on a page "sold out" can describe another product, so it is not read.
  const vis = [];
  for (const m of h.matchAll(/<(div|span|p|section)\b[^>]*\b(?:id|class)\s*=\s*["'][^"']*\b(availability|stock-status|stock_status|product-stock|in-stock|out-of-stock)\b[^"']*["'][^>]*>([\s\S]{0,400}?)<\/\1>/gi)) {
    const s = stockFromText(m[3].replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' '));
    if (s !== 'unknown') vis.push(s);
  }
  return agree(vis);
}

// ---------------------------------------------------------------- titles
// "AAA" alone is a battery size, and "not fake" appears in honest titles, so only the selling phrases are matched.
const REPLICA = /\b(replica|first copy|1st copy|master copy|mirror copy|super copy|7a quality|aaa\+? (quality|grade|copy|replica)|1:1 (copy|replica)|knock-?off|inspired by|dupe)\b/i;
const WRONG_ITEM = [
  [/\b(empty box|box only|only (the )?box|retail box only|packaging only)\b/i, 'box only'],
  [/\b(dummy|non-?working (display|dummy)|display (model|unit|dummy)|demo dummy)\b/i, 'dummy or display model'],
  [/\b(for parts|parts only|spares or repair|not working|faulty|broken)\b/i, 'for parts or not working'],
  [/\b(icloud[- ]?locked|activation[- ]?locked|blacklisted|bad esn|esn bad|bad imei|imei blocked|frp locked)\b/i, 'locked or blacklisted phone'],
  [/\b(skin|decal|sticker|vinyl wrap)s? (for|compatible with)\b/i, 'skin or sticker'],
];
// Returns null when the title fits the product, else { reason, detail }.
export function titleProblem(title, seller = '') {
  const t = String(title || ''), s = String(seller || '');
  if (REPLICA.test(t) || REPLICA.test(s)) return { reason: 'replica', detail: 'The listing calls itself a replica or copy' };
  for (const [re, what] of WRONG_ITEM) if (re.test(t)) return { reason: 'wrong-item', detail: `The title says ${what}` };
  return null;
}

// ---------------------------------------------------------------- web addresses
const RESERVED_TLD = /\.(example|test|invalid|localhost)$/i; // RFC 2606/6761 names: used by our tests and never real shops, so host rules skip them
const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'cutt.ly', 'rebrand.ly', 'shorturl.at', 'rb.gy', 's.id', 't.ly', 'tiny.cc', 'buff.ly', 'bl.ink', 'shorte.st', 'adf.ly', 'v.gd', 'clck.ru']);
// Top-level domains with high abuse rates in published phishing statistics (Spamhaus, Interisle). Short list on purpose.
const ODD_TLD = new Set(['xyz', 'top', 'icu', 'buzz', 'click', 'rest', 'cyou', 'monster', 'sbs', 'cfd', 'bond', 'quest', 'lol', 'mom', 'tk', 'ml', 'ga', 'cf', 'gq', 'work', 'loan', 'win', 'bid', 'zip', 'mov', 'country', 'kim', 'cam', 'support']);
const BAIT = /^(deals?|offers?|sale|sales|discount|discounts|outlet|clearance|cheap|official|verify|verified|secure|login|account|online|store|shop|india|in|uk|us|global|mega|super|best|big|flash|promo|gift|free|lucky|support|help|order|orders)$/;
// The names scammers imitate most, with their real registrable domain labels.
export const IMPERSONATED = { amazon: ['amazon', 'amzn'], flipkart: ['flipkart'], walmart: ['walmart'], ebay: ['ebay'], bestbuy: ['bestbuy'], target: ['target'], apple: ['apple'], samsung: ['samsung'], noon: ['noon'], aliexpress: ['aliexpress'],
  myntra: ['myntra'], croma: ['croma'], reliancedigital: ['reliancedigital'], tatacliq: ['tatacliq'], jiomart: ['jiomart'], meesho: ['meesho'], snapdeal: ['snapdeal'], nykaa: ['nykaa'], ajio: ['ajio'], currys: ['currys'],
  argos: ['argos'], johnlewis: ['johnlewis'], mediamarkt: ['mediamarkt'], sharafdg: ['sharafdg'], costco: ['costco'], temu: ['temu'], vijaysales: ['vijaysales'] };
const MARKETS = new Set(['amazon', 'flipkart', 'walmart', 'ebay', 'aliexpress', 'temu', 'noon', 'bestbuy', 'target', 'meesho', 'snapdeal']);
const KNOWN = new Set([...Object.keys(IMPERSONATED), ...RETAILER_TABLE.flatMap((e) => e.names.map((n) => nameTokens(n).join(''))).filter((k) => k.length >= 5)]);

// Registrable domain and its label: shop.amazon.co.uk -> { reg: 'amazon.co.uk', sld: 'amazon', sub: ['shop'] }.
// shortcut: two-level suffixes are guessed (co.uk, com.au style); swap for a public-suffix list if a real shop is misjudged.
export function splitHost(host) {
  const p = String(host || '').toLowerCase().replace(/\.$/, '').split('.');
  const two = p.length > 2 && /^(co|com|net|org|ac|gov|ne|or)$/.test(p[p.length - 2]) && p[p.length - 1].length === 2;
  const n = two ? 3 : 2;
  return { reg: p.slice(-n).join('.'), sld: p[p.length - n] || '', tld: p[p.length - 1] || '', sub: p.slice(0, -n) };
}
const flat = (s) => s.replace(/[^a-z0-9]/g, '');

// Suspicious features of a web address. Returns a list of { reason, detail }. Empty for reserved test names.
export function urlProblems(url, { retailerName = '', brand = '' } = {}) {
  let u; try { u = new URL(url); } catch { return [{ reason: 'suspicious-link', detail: 'The link is not a valid web address' }]; }
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (/(^|\.)google\.[a-z.]+$/.test(host) || RESERVED_TLD.test(host)) return [];
  const out = [], add = (reason, detail) => out.push({ reason, detail });
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) { add('suspicious-link', 'The link points to a bare IP address, not a shop name'); return out; }
  if (host.split('.').some((l) => l.startsWith('xn--'))) add('lookalike-domain', 'The web address uses look-alike international characters (punycode)');
  const { reg, sld, tld, sub } = splitHost(host);
  if (SHORTENERS.has(reg)) add('suspicious-link', 'The link goes through a URL shortener, so the real shop is hidden');
  if (ODD_TLD.has(tld)) add('suspicious-link', `The web address ends in .${tld}, a domain ending often used by scam sites`);
  const b = flat(String(brand || '').toLowerCase());
  const names = new Set([...KNOWN, ...(b.length >= 3 ? [b] : [])]);
  const real = (n) => sld === n || (IMPERSONATED[n] || []).includes(sld); // the raw label: best-buy.com is not bestbuy.com
  // A known shop or brand name in the sub-domain of another domain: amazon.in.verify-offer.net
  const inSub = sub.map(flat).find((l) => names.has(l) && !real(l));
  if (inSub) add('lookalike-domain', `The address puts "${inSub}" in front of a different site (${reg})`);
  // Hyphenated or padded look-alikes: walmart-deals-in.com, amazonoffers.com. Padding is judged only for the most-imitated names,
  // because real shops often add a word to their name (lifestylestores.com).
  const parts = sld.split('-').filter(Boolean);
  const padded = (p, n) => p !== n && ((p.startsWith(n) && BAIT.test(p.slice(n.length))) || (p.endsWith(n) && BAIT.test(p.slice(0, p.length - n.length)))); // "amazonoffers", "officialapple"
  const hit = inSub ? null : parts.length > 1
    ? [...names].find((n) => n.length >= 4 && parts.some((p) => (p === n && parts.some((q) => BAIT.test(q))) || (IMPERSONATED[n] && padded(p, n))))
    : Object.keys(IMPERSONATED).find((n) => !real(n) && padded(sld, n));
  if (hit) add('lookalike-domain', `The address imitates "${hit}" but is a different site (${reg})`);
  // A marketplace name as the first path segment of another site: deals.example.com/amazon.in/...
  const seg = flat((u.pathname.split('/')[1] || '').toLowerCase().replace(/\.(com|in|co\.uk|de|ae)$/, ''));
  if (MARKETS.has(seg) && !real(seg)) add('lookalike-domain', `The address puts "${seg}" in the path of a different site (${reg})`);
  // The listing says it is a big shop, but the link goes elsewhere.
  const claimed = flat(nameTokens(String(retailerName).split(/\s+[-\u2013\u2014|]\s+/)[0]).join(''));
  if (IMPERSONATED[claimed] && !real(claimed) && !out.length) add('lookalike-domain', `The listing says ${retailerName} but the link goes to ${reg}`);
  return out;
}

// ---------------------------------------------------------------- the decision for one listing
// offer: a parsed listing (sellerType from lib/retailers.js classifyRetailer). Returns { hide, reason, detail, signals }.
// Hide reasons: lookalike-domain, suspicious-link, replica, wrong-item. A shop merely missing from our table is flagged `unverified: true`, not hidden.
export function assessListing(offer, { brand = '' } = {}) {
  const ok = { hide: false, reason: null, detail: null, signals: [] };
  if (!offer || offer.source !== 'live') return ok;
  const tp = titleProblem(offer.title, offer.retailerName);
  if (tp) return { hide: true, ...tp, signals: [tp.reason] };
  const direct = offer.directLink !== false && typeof offer.url === 'string';
  const probs = direct ? urlProblems(offer.url, { retailerName: offer.retailerName, brand }) : [];
  // The shop name itself can be a web address ("walmart-deals-in.com"): judge it the same way.
  const nameHost = String(offer.retailerName || '').trim().toLowerCase();
  if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(nameHost) && nameHost.includes('.')) probs.push(...urlProblems('https://' + nameHost, { brand }));
  if (probs.length) return { hide: true, reason: probs[0].reason, detail: probs[0].detail, signals: probs.map((p) => p.reason) };
  if (offer.sellerType) return ok; // a known retailer, marketplace (sub-sellers need the marketplace known), specialist or the brand's own store
  // The brand's own domain counts as the brand store even when the shop name is unusual.
  const b = flat(String(brand || '').toLowerCase());
  if (direct && b.length >= 2) { try { if (flat(splitHost(new URL(offer.url).hostname).sld) === b) return ok; } catch { /* checked above */ } }
  // Not in our table, but nothing about it looks fake (no lookalike, scam wording or odd link): show it, clearly labelled, and never as the
  // winner (its trust verdict stays 'unverified'). Hiding real shops such as Apple resellers made popular products look unavailable.
  return { hide: false, reason: null, detail: null, unverified: true, signals: ['unverified-shop'] };
}

// ---------------------------------------------------------------- prices
export const HOLD_BELOW = 0.6; // below 60% of the exact-model median: held, never the winner (unless an established seller)
export const HIDE_BELOW = 0.4; // below 40%: hidden as implausible (unless the brand itself or an authorised retailer)
export const MIN_PEERS = 4;
export function median(nums) {
  const t = nums.filter(Number.isFinite).sort((a, b) => a - b);
  if (t.length < MIN_PEERS) return null;
  return t.length % 2 ? t[t.length >> 1] : (t[t.length / 2 - 1] + t[t.length / 2]) / 2;
}

// Visitor text for the hidden count line.
export const HIDDEN_TEXT = {
  'unverified-shop': 'from shops we could not verify',
  'lookalike-domain': 'from web addresses that imitate a known shop',
  'suspicious-link': 'with suspicious links (IP address, URL shortener or a scam-prone domain ending)',
  replica: 'that call themselves a replica or copy',
  'wrong-item': 'whose title says box only, dummy, for parts or locked',
  'implausible-price': 'priced implausibly low for this model',
};
