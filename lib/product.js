// Identify the exact product, then keep every other variant in its own group so prices are never mixed.
// Works on text only (a typed name, a URL slug, a listing title). We never open a retailer page.
const BRAND_ALIAS = { iphone: 'apple', ipad: 'apple', macbook: 'apple', airpods: 'apple', galaxy: 'samsung', pixel: 'google', thinkpad: 'lenovo', playstation: 'sony' };
const BRANDS = ['samsung', 'apple', 'google', 'oneplus', 'xiaomi', 'redmi', 'poco', 'realme', 'oppo', 'vivo', 'motorola', 'nothing', 'sony', 'lg', 'nokia', 'honor', 'huawei', 'asus', 'lenovo', 'dell', 'hp', 'acer', 'microsoft', 'bose', 'jbl', 'sennheiser', 'garmin', 'fitbit', 'dyson', 'nintendo', 'canon', 'nikon', 'gopro', 'logitech', 'nike', 'adidas', 'converse', 'puma', 'reebok', 'vans', 'asics', 'jordan', 'yeezy', 'salomon', 'crocs', 'birkenstock', 'skechers', 'levi', 'levis', 'lego', 'philips', 'bosch', 'panasonic', 'hitachi', 'whirlpool', 'prestige', 'bajaj', 'xiaomi', 'mi', 'lenovo', 'msi', 'razer', 'steelseries', 'marshall', 'bang', 'beats', 'anker', 'tefal', 'kitchenaid', 'zara', 'uniqlo', 'fossil', 'titan', 'tissot', 'rolex', 'omega', 'seiko', 'casio', 'amazon', 'kindle'];
const COLOURS = new Set(['black', 'white', 'silver', 'gold', 'blue', 'navy', 'green', 'red', 'pink', 'purple', 'violet', 'grey', 'gray', 'titanium', 'graphite', 'cream', 'lavender', 'mint', 'yellow', 'orange', 'coral', 'midnight', 'starlight', 'bronze', 'phantom', 'silverblue', 'jetblack', 'icyblue', 'obsidian', 'onyx', 'marble', 'lilac', 'teal', 'beige']);
export const VARIANTS = new Set(['ultra', 'plus', 'pro', 'max', 'mini', 'fe', 'edge', 'lite', 'se', 'fold', 'flip', 'air', 'note']);
const NETWORK = new Set(['5g', '4g']);
const NOISE = new Set(['smartphone', 'smartphones', 'mobile', 'phone', 'phones', 'android', 'unlocked', 'dual', 'sim', 'global', 'version', 'international', 'new', 'brand', 'original', 'genuine', 'with', 'and', 'for', 'ai', 'ram', 'rom', 'storage', 'the', 'a', 'of', 'in', 'official', 'warranty', 'factory', 'sealed', 'box', 'pack', 'combo', 'offer', 'latest', 'edition', 'cellular', 'wifi', 'camera', 'display', 'amoled', 'processor', 'battery', 'by', 'from', 'buy', 'online', 'price', 'only', 'uk', 'us', 'eu', 'size']);
const ACCESSORY = /\b(case|cases|cover|covers|protector|protectors|tempered|glass|charger|charging|cable|adapter|stand|holder|skin|strap|band|pouch|sleeve|compatible|replacement|screen guard|lens guard|dummy|display model|box only|empty box|parts|repair|sticker|decal|mount|tripod|earbuds? for|battery for)\b/i;
const REFURB = /\b(refurbished|refurb|renewed|reconditioned|recertified|certified pre[- ]?owned)\b/i;
const USED = /\b(used|pre[- ]?owned|second[- ]?hand|open[- ]?box|like new|b[- ]?grade|grade [abc]|damaged)\b/i;

// new | refurbished | used. The title wins; otherwise the seller's usual condition (a refurb platform lists refurbished stock) is the hint.
export function conditionOf(title, hint) {
  if (REFURB.test(title)) return 'refurbished';
  if (USED.test(title)) return 'used';
  if (/\b(brand new|sealed|factory sealed|new)\b/i.test(title)) return 'new';
  return hint || 'new';
}

const SNEAKER = /\b(sneakers?|trainers?|shoes?|chuck|jordan|dunk|yeezy|air (force|max)|samba|gazelle|forum|old skool|ultraboost)\b/;
const norm = (s) => String(s || '').toLowerCase().replace(/\+/g, ' plus ').replace(/[^a-z0-9.]+/g, ' ').replace(/\s+/g, ' ').trim();
const tokens = (s) => norm(s).split(' ').filter(Boolean);

export function extractStorage(text) {
  const t = norm(text), nums = [];
  for (const m of t.matchAll(/(\d{1,4})\s?(gb|tb)\b/g)) nums.push({ gb: m[2] === 'tb' ? +m[1] * 1024 : +m[1], raw: m[0] });
  const storage = nums.filter((n) => n.gb >= 32).sort((a, b) => b.gb - a.gb)[0]?.gb || null;
  const ram = nums.filter((n) => n.gb <= 24 && n.gb !== storage).sort((a, b) => b.gb - a.gb)[0]?.gb || null;
  return { storage, ram };
}

// Sneaker size: "UK 8", "US 10.5", "EU 42". An unlabelled trailing number (3 to 16) is recorded with no system.
export function extractSize(text) {
  const t = norm(text);
  let m = t.match(/\b(uk|us|eu|in|india)\s?(\d{1,2}(?:\.\d)?)\b/);
  if (m) return { sys: m[1] === 'india' ? 'in' : m[1], val: Number(m[2]) };
  m = t.match(/\b(\d{1,2}(?:\.\d)?)\s*$/);
  if (m && Number(m[1]) >= 3 && Number(m[1]) <= 16) return { sys: null, val: Number(m[1]) };
  return null;
}
export const sizeLabel = (s) => (s ? `${s.sys ? s.sys.toUpperCase() + ' ' : ''}${s.val}` : '');
const sameSize = (a, b) => a && b && a.val === b.val && a.sys === b.sys;

export function parseProduct(text) {
  const t = norm(text), toks = t.split(' ').filter(Boolean);
  let brand = BRANDS.find((b) => toks.includes(b)) || toks.map((x) => BRAND_ALIAS[x]).find(Boolean) || null;
  const { storage, ram } = extractStorage(t);
  const isStorageTok = (x) => /^\d{1,4}(gb|tb)$/.test(x) || /^(gb|tb)$/.test(x);
  const colours = toks.filter((x) => COLOURS.has(x));
  const variants = [...new Set(toks.filter((x) => VARIANTS.has(x)))].sort();
  const network = toks.find((x) => NETWORK.has(x)) || null;
  // Core model tokens: the run right after the brand (or from the start) up to the first colour, network, storage or marketing word.
  let i = brand ? toks.findIndex((x) => x === brand || BRAND_ALIAS[x] === brand) : 0;
  if (i < 0) i = 0;
  const core = [];
  for (let j = toks[i] === brand ? i + 1 : i; j < toks.length && core.length < 8; j++) {
    const x = toks[j];
    if (COLOURS.has(x) || NETWORK.has(x) || NOISE.has(x) || isStorageTok(x) || /^\d{1,4}$/.test(x) && toks[j + 1] && /^(gb|tb)$/.test(toks[j + 1])) break;
    core.push(x);
    if (SNEAKER.test(t) && /^(low|high|mid)$/.test(x)) break; // what follows a sneaker's height is its colourway, not its model
  }
  const category = /\b(iphone|galaxy|pixel|redmi|poco|oneplus|realme|smartphone|mobile phone)\b/.test(t) && !/\b(buds|earbuds|watch|band|pad|tab|tablet|book|case|cover|charger)\b/.test(t) ? 'phone' : 'other';
  const base = core.filter((x) => !VARIANTS.has(x));
  const size = SNEAKER.test(t) ? extractSize(text) : null;
  return { text: String(text || '').trim(), brand, core, base, variants, network, storageGB: storage, ramGB: ram, colours, category, size,
    key: [brand || '', base.join(' '), variants.join('+'), storage || ''].join('|'),
    display: [brand && brand[0].toUpperCase() + brand.slice(1), ...core.map((x) => x[0].toUpperCase() + x.slice(1))].filter(Boolean).join(' ') };
}

// Decide where one listing belongs. Only "exact" is ranked.
export function matchListing(product, title, hint) {
  const t = norm(title), toks = new Set(t.split(' ')), condition = conditionOf(title, hint);
  if (ACCESSORY.test(title) && !/\b(with|incl)\b.*\bcase\b/i.test(title)) return { group: 'rejected', reason: 'accessory or part' };
  if (!product.core.length || !product.core.every((c) => toks.has(c))) return { group: 'rejected', reason: 'different model' };
  const lv = [...new Set([...toks].filter((x) => VARIANTS.has(x)))].sort();
  if (lv.join('+') !== product.variants.join('+')) {
    const extra = lv.filter((x) => !product.variants.includes(x)), missing = product.variants.filter((x) => !lv.includes(x));
    return { group: 'variant', condition, label: [...product.base, ...lv].map((x) => x[0].toUpperCase() + x.slice(1)).join(' ') || 'other variant', reason: `variant differs (${[...extra.map((x) => '+' + x), ...missing.map((x) => '-' + x)].join(' ')})` };
  }
  const ls = extractStorage(title).storage;
  if (product.storageGB) {
    if (!ls) return { group: 'variant', condition, label: 'storage not stated', reason: 'listing does not state the storage size' };
    if (ls !== product.storageGB) return { group: 'variant', condition, label: `${ls >= 1024 ? ls / 1024 + 'TB' : ls + 'GB'}`, reason: 'different storage size' };
  }
  let sizeUnconfirmed = false; // most shops list a sneaker once and let you pick the size on the page, so a silent title is kept and flagged
  if (product.size) {
    const sz = extractSize(title);
    if (!sz) sizeUnconfirmed = true;
    else if (!sameSize(sz, product.size)) return { group: 'variant', condition, label: sizeLabel(sz), reason: 'different size' };
  }
  const lc = [...toks].filter((x) => COLOURS.has(x));
  if (product.colours.length && lc.length && !lc.some((c) => product.colours.includes(c))) return { group: 'colour', condition, label: lc.join(' '), reason: 'different colour' };
  return { group: condition === 'new' ? 'exact' : condition, condition, sizeUnconfirmed };
}

const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// listings: [{ title, price, currency, ... }]
export function groupListings(product, listings) {
  const g = { exact: [], refurbished: [], used: [], colour: [], variant: [], rejected: 0, suspicious: 0 };
  for (const l of listings) {
    const m = matchListing(product, l.title, l.conditionHint);
    if (m.group === 'rejected') { g.rejected++; continue; }
    (g[m.group] ||= []).push({ ...l, group: m.group, condition: m.condition || 'new', variantLabel: m.label || null, sizeUnconfirmed: !!m.sizeUnconfirmed });
  }
  // A price far below its peers (same currency) is far more likely to be a scam, a part or a mismatch than a bargain.
  for (const k of ['exact', 'refurbished', 'used']) { // the same shop, price and size listed twice is one listing
    const seenKey = new Set();
    g[k] = g[k].filter((l) => { const key = `${l.retailerName}|${l.price}|${l.currency}|${sizeLabel(extractSize(l.title))}`; return seenKey.has(key) ? false : seenKey.add(key); });
  }
  for (const k of ['exact', 'refurbished', 'used']) { // compared with peers of the same condition and currency
    const byCur = {};
    for (const l of g[k]) (byCur[l.currency] ||= []).push(l.price);
    g[k] = g[k].filter((l) => {
      const p = byCur[l.currency];
      if (p.length >= 4 && l.price < 0.4 * median(p)) { g.suspicious++; return false; }
      return true;
    });
  }
  return g;
}

// For the "which variant?" step and the variants block: group by label, show the cheapest of each.
export function summariseVariants(items) {
  const by = new Map();
  for (const l of items) {
    const k = l.variantLabel || 'other';
    const cur = by.get(k);
    if (!cur) by.set(k, { label: k, count: 1, from: l });
    else { cur.count++; if (l.currency === cur.from.currency && l.price < cur.from.price) cur.from = l; }
  }
  return [...by.values()].sort((a, b) => b.count - a.count).slice(0, 8);
}

// Sneakers: which sizes do the exact-model listings come in, and what is the cheapest of each?
export function sizesFound(listings, product) {
  const by = new Map();
  for (const l of listings) {
    if (matchListing({ ...product, storageGB: null, size: null }, l.title, l.conditionHint).group !== 'exact') continue;
    const s = extractSize(l.title);
    if (!s || !s.sys) continue; // an unlabelled number could be UK, US or EU: not offered as a choice
    const k = sizeLabel(s), cur = by.get(k);
    if (!cur) by.set(k, { label: k, val: s.val, count: 1, from: l });
    else { cur.count++; if (l.currency === cur.from.currency && l.price < cur.from.price) cur.from = l; }
  }
  return [...by.values()].sort((a, b) => a.label.localeCompare(b.label) || a.val - b.val);
}

export function storagesFound(listings, product) {
  const set = new Map();
  for (const l of listings) {
    if (matchListing({ ...product, storageGB: null }, l.title).group !== 'exact') continue;
    const s = extractStorage(l.title).storage;
    if (!s) continue;
    const cur = set.get(s);
    if (!cur) set.set(s, { gb: s, count: 1, from: l });
    else { cur.count++; if (l.currency === cur.from.currency && l.price < cur.from.price) cur.from = l; }
  }
  return [...set.values()].sort((a, b) => a.gb - b.gb);
}
