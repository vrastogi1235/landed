// Identify the exact product, then keep every other variant in its own group so prices are never mixed.
// Works on text only (a typed name, a URL slug, a listing title). We never open a retailer page.
// Precision beats recall: when a listing might be a different variant, it goes to a labelled variant group, never to "exact".
import { detectCategory } from './specialists.js';
import { canonicalQuery, SIBLING_WORDS } from './aliases.js';

const BRAND_ALIAS = { iphone: 'apple', ipad: 'apple', macbook: 'apple', imac: 'apple', airpods: 'apple', galaxy: 'samsung', pixel: 'google', thinkpad: 'lenovo', playstation: 'sony', ps5: 'sony', ps4: 'sony', bravia: 'sony', xbox: 'microsoft' };
const BRANDS = ['samsung', 'apple', 'google', 'oneplus', 'xiaomi', 'redmi', 'poco', 'realme', 'oppo', 'vivo', 'motorola', 'nothing', 'sony', 'lg', 'nokia', 'honor', 'huawei', 'asus', 'lenovo', 'dell', 'hp', 'acer', 'microsoft', 'bose', 'jbl', 'sennheiser', 'garmin', 'fitbit', 'dyson', 'nintendo', 'canon', 'nikon', 'gopro', 'logitech', 'nike', 'adidas', 'converse', 'puma', 'reebok', 'vans', 'asics', 'jordan', 'yeezy', 'salomon', 'crocs', 'birkenstock', 'skechers', 'levi', 'levis', 'lego', 'philips', 'bosch', 'panasonic', 'hitachi', 'whirlpool', 'prestige', 'bajaj', 'mi', 'msi', 'razer', 'steelseries', 'marshall', 'bang', 'beats', 'anker', 'tefal', 'kitchenaid', 'zara', 'uniqlo', 'fossil', 'titan', 'tissot', 'rolex', 'omega', 'seiko', 'casio', 'amazon', 'kindle',
  'tcl', 'hisense', 'vu', 'sonos', 'jabra', 'skullcandy', 'fujifilm', 'olympus', 'dji', 'insta360', 'gigabyte', 'alienware', 'haier', 'godrej', 'ifb', 'voltas', 'daikin', 'lloyd', 'havells', 'kenwood', 'ninja', 'cosori', 'stanley', 'yeti', 'wrangler', 'nespresso', 'delonghi', 'breville', 'sharp', 'toshiba', 'valve', 'framework'];
const COLOURS = new Set(['black', 'white', 'silver', 'gold', 'blue', 'navy', 'green', 'red', 'pink', 'purple', 'violet', 'grey', 'gray', 'titanium', 'graphite', 'cream', 'lavender', 'mint', 'yellow', 'orange', 'coral', 'midnight', 'starlight', 'bronze', 'phantom', 'silverblue', 'jetblack', 'icyblue', 'obsidian', 'onyx', 'marble', 'lilac', 'teal', 'beige']);
export const VARIANTS = new Set(['ultra', 'plus', 'pro', 'max', 'mini', 'fe', 'edge', 'lite', 'se', 'fold', 'flip', 'air', 'note', ...SIBLING_WORDS]);
// "XL" names a phone model (Pixel 9 Pro XL) but a garment size; "Air" names a MacBook or iPad model but is marketing text on an
// appliance ("Rapid Air Technology"). Neither splits a model outside the kinds where it is a model name.
const variantsIn = (toks, kind) => [...new Set(toks.filter((x) => VARIANTS.has(x) && !(x === 'xl' && kind === 'clothing') && !(x === 'air' && !['laptop', 'tablet', 'phone'].includes(kind))))].sort();
const NETWORK = new Set(['5g', '4g']);
const NOISE = new Set(['smartphone', 'smartphones', 'mobile', 'phone', 'phones', 'android', 'unlocked', 'dual', 'sim', 'global', 'version', 'international', 'new', 'brand', 'original', 'genuine', 'with', 'and', 'for', 'ai', 'ram', 'rom', 'storage', 'the', 'a', 'of', 'in', 'official', 'warranty', 'factory', 'sealed', 'box', 'pack', 'combo', 'offer', 'latest', 'edition', 'camera', 'display', 'amoled', 'processor', 'battery', 'by', 'from', 'buy', 'online', 'price', 'only', 'uk', 'us', 'eu', 'size']);
// Generic descriptors: skipped (not a stop) when reading the model name, because shops add or drop them freely.
const SKIP = new Set(['wireless', 'bluetooth', 'noise', 'cancelling', 'canceling', 'anc', 'overear', 'onear', 'inear', 'headphones', 'headphone', 'earbuds', 'earphones', 'headset', 'tws', 'smart', 'tv', 'television', 'uhd', 'fhd', 'hd', 'hdr', 'hdr10', 'laptop', 'notebook', 'console', 'gaming', 'tablet', 'gps', 'lte', 'cellular', 'wifi', 'esim', 'model', 'generation']);
const ACCESSORY = /\b(case|cases|cover|covers|protector|protectors|tempered|glass|charger|dock|cable|adapter|stand|holder|skin|skins|strap|band|pouch|sleeve|compatible|replacement|screen guard|lens guard|dummy|display model|box only|empty box|parts|repair|sticker|decal|mount|tripod|earbuds? for|battery for|controller|gamepad|remote|ear ?pads|ear ?tips|cushions?|refill|cartridge|filter|bag|bracket)\b/i;
const ACCESSORY_G = new RegExp(ACCESSORY.source, 'gi');
const REFURB = /\b(refurbished|refurb|renewed|reconditioned|recertified|certified pre[- ]?owned)\b/i;
const USED = /\b(used|pre[- ]?owned|second[- ]?hand|open[- ]?box|like new|b[- ]?grade|grade [abc]|damaged)\b/i;
const UNIT = { mm: 'mm', cm: 'cm', kg: 'kg', ltr: 'l', ltrs: 'l', litre: 'l', litres: 'l', liter: 'l', liters: 'l', l: 'l', ml: 'ml', oz: 'oz', ton: 'ton', tons: 'ton', w: 'w', watt: 'w', watts: 'w', mah: 'mah', hz: 'hz' };
const UNIT_TOK = /^\d+(?:\.\d+)?(?:inch|mm|cm|kg|l|ml|oz|ton|w|mah|hz|k|p)$/;
const TV_SIZES = [24, 32, 40, 43, 48, 50, 55, 58, 65, 70, 75, 77, 83, 85, 98, 100];
const cap = (x) => (/^(fe|se|xl|5g)$/.test(x) ? x.toUpperCase() : x[0].toUpperCase() + x.slice(1));

// new | refurbished | used. The title wins; otherwise the seller's usual condition (a refurb platform lists refurbished stock) is the hint.
export function conditionOf(title, hint) {
  if (REFURB.test(title)) return 'refurbished';
  if (USED.test(title)) return 'used';
  if (/\b(brand new|sealed|factory sealed|new)\b/i.test(title)) return 'new';
  return hint || 'new';
}

const SNEAKER = /\b(sneakers?|trainers?|shoes?|chuck|jordan|dunk|yeezy|air (force|max)|samba|gazelle|forum|old skool|ultraboost)\b/;
// One spelling per thing, so "Wi-Fi"/"wifi", "PlayStation 5"/"PS5", '55"'/"55 inch", "4.1 L"/"4.1L" compare equal. Idempotent.
const norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/(\w)['’]s\b/g, '$1s')
  .replace(/\bwi-?fi\b/g, 'wifi').replace(/\bplay ?station ?([45])\b/g, 'ps$1').replace(/\bair[- ]?fryer\b/g, 'airfryer') /* one word, so "air" is not read as the MacBook Air variant */
  .replace(/\bultra[- ]?hd\b/g, 'uhd').replace(/\bfull[- ]?hd\b/g, 'fhd')
  .replace(/\bmini[- ]?led\b/g, 'miniled').replace(/\bneo[- ]?qled\b/g, 'neoqled').replace(/\bqd[- ]?oled\b/g, 'qdoled')
  .replace(/\b(over|on|in)[- ]ear\b/g, '$1ear')
  .replace(/\bcore[- ]ultra[- ]?([3579])\b/g, 'coreultra$1').replace(/\b(m[1-5])[- ](pro|max|ultra)\b/g, '$1$2')
  .replace(/\b(\d{1,2})(?:st|nd|rd|th)[- ]?gen(?:eration)?\b(?=\W*(?:intel|amd|core|i[3579])\b)/g, 'cpugen$1')
  .replace(/\b(\d{1,2})(?:st|nd|rd|th)[- ]?gen(?:eration)?\b/g, '$1')
  .replace(/\b(?:(?:rf|ef|xf|xc|fe|dt|nikkor)[- ]?s?[- ]?)?(\d{1,3})\s?-\s?(\d{2,3})\s?mm\b/g, ' lens$1x$2 ')
  .replace(/(\d)\s?-?\s?(?:"|”|''|inch(?:es)?\b)/g, '$1inch ')
  .replace(/(\d)\s?(mm|cm|kg|ltrs?|litres?|liters?|l|ml|oz|tons?|watts?|w|mah|hz)\b/g, (m, d, u) => d + UNIT[u])
  .replace(/\b(fold|flip|buds)(\d)\b/g, '$1 $2') // "Fold6", "Buds3" are "Fold 6", "Buds 3"
  .replace(/(\w)\+/g, '$1 plus ') // "S25+" is the Plus model; a spaced " + " is only a separator
  .replace(/[^a-z0-9.]+/g, ' ').replace(/\.(?!\d)|(?<!\d)\./g, ' ').replace(/\s+/g, ' ').trim();
const tokens = (s) => norm(s).split(' ').filter(Boolean);

export function extractStorage(text) {
  const t = norm(text), ram = [], sto = [], free = [];
  for (const m of t.matchAll(/(\d{1,4})\s?(gb|tb)\b/g)) {
    const gb = m[2] === 'tb' ? +m[1] * 1024 : +m[1], end = m.index + m[0].length;
    const after = t.slice(end, end + 20), before = t.slice(Math.max(0, m.index - 14), m.index);
    // "16GB RAM", "RAM 16GB", "512GB SSD", "ROM 256GB". A label right after another size belongs to that size.
    if (/^\s?(ram|lpddr|ddr|unified|memory)/.test(after) || /\bram\s?$/.test(before) && !/(gb|tb)\s?ram\s?$/.test(before)) ram.push(gb);
    else if (/^\s?(ssd|hdd|emmc|ufs|nvme|storage|rom|internal)/.test(after) || /\b(ssd|storage|rom)\s?$/.test(before) && !/(gb|tb)\s?(ssd|storage|rom)\s?$/.test(before)) sto.push(gb);
    else free.push(gb);
  }
  const max = (a) => (a.length ? Math.max(...a) : null);
  const r0 = max(ram), storage = max(sto) || max(free.filter((g) => g >= 32 && g !== r0));
  return { storage: storage || null, ram: r0 || max(free.filter((g) => g <= 24 && g !== storage)) || null };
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

// ---- attributes that split one model into differently priced variants ----
const isbnSum = (d, w) => [...d].reduce((s, c, i) => s + (c === 'x' ? 10 : +c) * w(i), 0);
const isbn13 = (d9) => { const p = '978' + d9; for (let c = 0; c < 10; c++) if (isbnSum(p + c, (i) => (i % 2 ? 3 : 1)) % 10 === 0) return p + c; return null; };
function isbnOf(raw) {
  for (const m of raw.matchAll(/\b(?:\d[\s-]?){9,12}[\dx]\b/gi)) {
    const d = m[0].replace(/[\s-]/g, '').toLowerCase();
    if (d.length === 13 && /^97[89]\d+$/.test(d) && isbnSum(d, (i) => (i % 2 ? 3 : 1)) % 10 === 0) return d;
    if (d.length === 10 && /^\d{9}[\dx]$/.test(d) && isbnSum(d, (i) => 10 - i) % 11 === 0) return isbn13(d.slice(0, 9)); // ISBN-10 and ISBN-13 name the same book
  }
  return null;
}
function inchesOf(t, kind) {
  const v = [...t.matchAll(/\b(\d{1,3}(?:\.\d)?)inch\b/g)].map((m) => +m[1]).filter((x) => x >= 5 && x <= 120);
  const cm = !v.length && kind === 'tv' && t.match(/\b(\d{2,3})cm\b/); // "139 cm" with no inch figure: the nearest standard TV size
  if (cm) { const i = +cm[1] / 2.54; v.push(TV_SIZES.reduce((a, b) => (Math.abs(b - i) < Math.abs(a - i) ? b : a))); }
  return v.length ? v : null;
}
// "13-inch" and "13.6-inch" are the same nominal screen; 15.6 and 16 are not.
const sameInch = (a, b) => { if (Number.isInteger(a) === Number.isInteger(b)) return Math.abs(a - b) < 0.05; const [n, x] = Number.isInteger(a) ? [a, b] : [b, a]; return x > n - 0.2 && x < n + 0.7; };
function cpuOf(t, kind) {
  let m;
  if ((m = t.match(/\bcoreultra([3579])\b/))) return `core ultra ${m[1]}`;
  if ((m = t.match(/\bi([3579])\b/))) return `core i${m[1]}`;
  if ((m = t.match(/\bryzen (?:ai )?([3579])\b/))) return `ryzen ${m[1]}`;
  if ((m = t.match(/\bsnapdragon x(?: (elite|plus))?\b/))) return `snapdragon x${m[1] ? ' ' + m[1] : ''}`;
  if ((m = t.match(/\b(m[1-5])(pro|max|ultra)?\b/)) && (kind === 'laptop' || kind === 'tablet')) return m[1] + (m[2] ? ' ' + m[2] : '');
  return t.match(/\b(celeron|pentium|athlon)\b/)?.[1] || null;
}
function clothSizeOf(raw) {
  let m = raw.match(/\bw\s?(\d{2})\s*[x/]?\s*l\s?(\d{2})\b/) || raw.match(/\b(\d{2})\s?w\s*[x/]?\s*(\d{2})\s?l\b/) || raw.match(/\b(\d{2})\s?x\s?(\d{2})\b/);
  if (m) return `${m[1]}x${m[2]}`;
  m = raw.match(/\b(?:waist|size)[:\s-]*(\d{2})\b/) || raw.match(/\bw\s?(\d{2})\b/);
  if (m && +m[1] >= 24 && +m[1] <= 48) return `w${m[1]}`;
  m = raw.match(/\bsize[:\s-]*(xxs|xs|s|m|l|xl|xxl|xxxl|[2-5]xl)\b/) || raw.match(/\b(xxs|xs|xl|xxl|xxxl|[2-5]xl)\b/) || raw.match(/[(,|]\s*(s|m|l)\s*\)?\s*$/) || raw.match(/\((s|m|l)\)/);
  return m ? ({ xxl: '2xl', xxxl: '3xl' }[m[1]] || m[1]) : null;
}
const waist = (s) => s?.match(/^w?(\d{2})/)?.[1];
const sameCloth = (a, b) => a === b || (waist(a) && waist(a) === waist(b) && (a.startsWith('w') || b.startsWith('w')));

function attrsOf(text, kind) {
  const raw = String(text || '').toLowerCase(), t = norm(text), a = {};
  if (kind === 'tv' || kind === 'laptop' || kind === 'tablet') a.inches = inchesOf(t, kind);
  if (kind === 'watch') { const v = [...t.matchAll(/\b(3[89]|4\d|5[0-2])mm\b/g)].map((m) => +m[1]); a.caseMM = v.length ? v : null; }
  if (kind === 'laptop' || kind === 'tablet') a.cpu = cpuOf(t, kind);
  if (kind === 'tv') a.panel = t.match(/\b(qdoled|oled|neoqled|qled|miniled|nanocell|led)\b/)?.[1] || null;
  if (kind === 'watch' || kind === 'tablet') a.conn = /\b(cellular|lte|5g|esim)\b/.test(t) ? 'cellular' : null;
  if (kind === 'console') a.edition = ['digital', 'slim', 'oled'].filter((f) => new RegExp(`\\b${f}\\b`).test(t)).join('+') || null;
  if (kind === 'camera') { const r = t.match(/\blens(\d+)x(\d+)\b/); a.kit = r ? `kit ${r[1]}-${r[2]}mm` : /\bkit\b|\bwith (a )?lens\b/.test(t) ? 'kit' : /\bbody\b/.test(t) ? 'body' : null; }
  if (kind === 'appliance' || kind === 'general') a.capacity = t.match(/\b(\d+(?:\.\d+)?(?:kg|l|ml|oz|ton|mah))\b/)?.[1] || null;
  if (kind === 'appliance') a.watts = t.match(/\b(\d{2,4})w\b/)?.[1] || null;
  // A book typed without a book word ("Atomic Habits James Clear") is "general", so its formats are read there too (not "kindle", a device name).
  if (kind === 'book' || kind === 'general') { const f = t.match(kind === 'book' ? /\b(paperback|hardcover|hardback|kindle|ebook|audiobook|audio cd|board book)\b/ : /\b(paperback|hardcover|hardback|audiobook)\b/)?.[1]; a.format = f ? ({ hardback: 'hardcover', ebook: 'kindle' }[f] || f) : null; }
  if (kind === 'clothing') a.clothSize = clothSizeOf(raw);
  a.isbn = kind === 'book' || /isbn/.test(raw) ? isbnOf(raw) : null;
  return a;
}

// Model codes: SM-S931B, WH-1000XM5, UA55DUE77AKLXL, HD9252, LEGO 42143. Short names (s25, m3, ps5, q60d) are not codes.
const isCode = (x) => !UNIT_TOK.test(x) && !/^\d+(gb|tb)$/.test(x) && !/^(lens|cpugen|coreultra)/.test(x) && (/^(?=.*[a-z])(?=(?:\D*\d){2})[a-z0-9]{5,}$/.test(x) || /^\d{5,6}$/.test(x));
function codesOf(toks) {
  const out = [];
  toks.forEach((x, i) => {
    if (!isCode(x) || /^(i[3579]|[3579]|ryzen)$/.test(toks[i - 1] || '')) return; // a CPU part number is not the product's model number
    out.push(x);
    const prev = toks[i - 1];
    if (prev && /^[a-z]{1,4}$/.test(prev) && !BRANDS.includes(prev)) out.push(prev + x); // "wh 1000xm5" is also written "wh1000xm5"
  });
  return out;
}
// Every token, plus runs of 2 and 3 joined, so "WH 1000 XM5", "WH-1000XM5" and "WH1000XM5" all meet.
function wordSet(lt) {
  const w = new Set(lt);
  for (let i = 0; i < lt.length; i++) { if (lt[i + 1]) w.add(lt[i] + lt[i + 1]); if (lt[i + 2]) w.add(lt[i] + lt[i + 1] + lt[i + 2]); }
  return w;
}
function coreMatch(core, words) {
  for (let i = 0; i < core.length; i++) {
    if (words.has(core[i])) continue;
    if (i + 1 < core.length && words.has(core[i] + core[i + 1])) { i++; continue; }
    return false;
  }
  return true;
}
// A listing code that only adds a region or colour suffix (S931B vs S931BZKDINS) is the same model.
const prefixCode = (c, lt) => /[a-z].*[a-z]/.test(c) && /(\d.*){3}/.test(c) && lt.some((x) => x.startsWith(c) && x.length - c.length <= 6);

function skipTok(x, kind, prev) {
  if (SKIP.has(x) || UNIT_TOK.test(x) || /^(lens\d+x\d+|cpugen\d+|coreultra\d|i[3579]|intel|amd|ryzen)$/.test(x)) return true;
  if (prev === 'ryzen' && /^[3579]$/.test(x)) return true;
  if ((kind === 'laptop' || kind === 'tablet') && /^(m[1-5](pro|max|ultra)?|snapdragon|chip|ssd)$/.test(x)) return true;
  if (kind === 'tv' && /^(qdoled|oled|neoqled|qled|miniled|nanocell|led)$/.test(x)) return true;
  if (kind === 'console' && /^(digital|slim|oled|disc)$/.test(x)) return true;
  if (kind === 'camera' && /^(body|kit|lens|mirrorless|dslr|zoom|f|\d\.\d)$/.test(x)) return true;
  if (kind === 'clothing' && /^(men|mens|women|womens|unisex|boys|girls|kids|xxs|xs|s|m|l|xl|xxl|xxxl|[2-5]xl|waist|[wl]\d{2}|\d{2}x\d{2})$/.test(x)) return true;
  if (kind === 'book' && /^(paperback|hardcover|hardback|kindle|ebook|audiobook|isbn|\d{10,13})$/.test(x)) return true;
  return false;
}

export function parseProduct(input, kindHint) {
  const text = canonicalQuery(input); // "S25" -> "samsung galaxy s25" (lib/aliases.js); unchanged when no alias applies
  const t = norm(text), toks = t.split(' ').filter(Boolean);
  const category = /\b(iphone|galaxy|pixel|redmi|poco|oneplus|realme|smartphone|mobile phone)\b/.test(t) && !/\b(buds|earbuds|watch|band|pad|tab|tablet|book|case|cover|charger)\b/.test(t) ? 'phone' : 'other';
  const kind = detectCategory(text, category === 'other' && kindHint ? kindHint : category); // kindHint: learnt from the listings (refineFromListings)
  const brand = kind === 'book' ? null : BRANDS.find((b) => toks.includes(b)) || toks.map((x) => BRAND_ALIAS[x]).find(Boolean) || null; // "Kindle Edition" is a format, not the brand
  const { storage, ram } = extractStorage(t);
  const isStorageTok = (x) => /^\d{1,4}(gb|tb)$/.test(x) || /^(gb|tb)$/.test(x);
  const colours = toks.filter((x) => COLOURS.has(x));
  const variants = variantsIn(toks, kind);
  const network = toks.find((x) => NETWORK.has(x)) || null;
  const sneaker = SNEAKER.test(t) && kind !== 'clothing';
  // Core model tokens: the run right after the brand (or from the start) up to the first colour, network, storage or marketing word.
  let i = brand ? toks.findIndex((x) => x === brand || BRAND_ALIAS[x] === brand) : 0;
  if (i < 0) i = 0;
  const core = [];
  for (let j = toks[i] === brand ? i + 1 : i; j < toks.length && core.length < 8; j++) {
    const x = toks[j];
    if (skipTok(x, kind, toks[j - 1])) continue;
    if (COLOURS.has(x) || NETWORK.has(x) || isStorageTok(x) || /^\d{1,4}$/.test(x) && toks[j + 1] && /^(gb|tb)$/.test(toks[j + 1])) break;
    if (NOISE.has(x)) { if (core.length) break; continue; } // a leading "The" or "New" is not the end of the name
    core.push(x);
    if (sneaker && /^(low|high|mid)$/.test(x)) break; // what follows a sneaker's height is its colourway, not its model
  }
  const base = core.filter((x) => !VARIANTS.has(x));
  const size = sneaker ? extractSize(text) : null;
  const attrs = attrsOf(text, kind);
  // Extra key parts only when present, so a phone's key (and its price history) is unchanged.
  const extra = ['inches', 'caseMM', 'cpu', 'conn', 'edition', 'kit', 'capacity', 'isbn', 'format'].filter((k) => attrs[k] != null).map((k) => `${k}=${[].concat(attrs[k])[0]}`);
  if (ram && kind !== 'phone' && category !== 'phone') extra.push(`ram=${ram}`);
  return { text: String(text || '').trim(), brand, core, base, variants, network, storageGB: storage, ramGB: ram, colours, category, kind, size, attrs, codes: codesOf(toks),
    key: [brand || '', base.join(' '), variants.join('+'), storage || '', ...extra].join('|'),
    display: [brand && cap(brand), ...core.map(cap)].filter(Boolean).join(' ') };
}

function isAccessory(product, title) {
  const pt = ' ' + norm(product.text) + ' ';
  const s = String(title || '').toLowerCase()
    .replace(/\s(?:with|w\/|incl\.?|including|includes)\s.*$/, '').replace(/\s\+\s.*$/, '') // what comes "with" the product is not the product
    .replace(/\b(aluminium|aluminum|titanium|stainless steel|steel|ceramic|resin|\d{2}\s?mm)\s+case\b/g, ' ') // a watch's case is the watch
    .replace(/\b(gorilla|corning|ceramic shield|dragontrail)\s+glass\b|\bglass back\b/g, ' ') // a phone's own glass is a feature, not a protector
    .replace(/\b[a-z]{1,2}[- ]mount\b/g, ' ').replace(/\b(long|short|half|full)[- ]sleeves?\b/g, ' ');
  for (const m of s.matchAll(ACCESSORY_G)) if (!pt.includes(' ' + norm(m[0]) + ' ')) return true; // "Smart Band" is fine when the product is a band
  const nt = ' ' + norm(title) + ' ', c0 = product.core[0];
  return !!c0 && (nt.includes(` for ${c0} `) || !!product.brand && nt.includes(` for ${product.brand} ${c0} `));
}

const fmtGB = (gb) => (gb >= 1024 ? gb / 1024 + 'TB' : gb + 'GB');
const cpuLabel = (c) => c.split(' ').map((w) => (/^(m\d|i\d)$/.test(w) ? w.toUpperCase() : cap(w))).join(' ');

// Decide where one listing belongs. Only "exact" is ranked.
export function matchListing(product, title, hint) {
  const lt = tokens(title), toks = new Set(lt), condition = conditionOf(title, hint);
  const V = (label, reason) => ({ group: 'variant', condition, label, reason });
  if (isAccessory(product, title)) return { group: 'rejected', reason: 'accessory or part' };
  const kind = product.kind || 'general', pa = product.attrs || {}, la = attrsOf(title, kind), words = wordSet(lt), codes = product.codes || [];
  let identified = false;
  if (pa.isbn) {
    if (la.isbn === pa.isbn) identified = true;
    else if (la.isbn) return V(`ISBN ${la.isbn}`, 'a different edition (the ISBN differs)');
  }
  if (!identified && codes.length && codes.some((c) => words.has(c) || prefixCode(c, lt))) identified = true;
  if (!identified) {
    // The name without its code. HD9252/90: the 90 belongs to the code; SM-S938B: so does the SM, unless nothing else is left (WH-1000XM5).
    const noCode = product.core.filter((c, i) => !codes.includes(c) && !(/^\d{1,3}$/.test(c) && codes.includes(product.core[i - 1])));
    const noPrefix = noCode.filter((c) => !codes.includes(c + (product.core[product.core.indexOf(c) + 1] || '')));
    const rest = codes.length ? (noPrefix.length ? noPrefix : noCode) : product.core;
    // Match the name without its variant words, so a sibling (S24 Ultra while searching S24 FE) reaches the variant check below.
    const restBase = rest.filter((c) => !VARIANTS.has(c));
    let need = restBase.length ? restBase : rest;
    // Shops often drop the family word ("Samsung S25 5G" for "Samsung Galaxy S25"). Optional only when the brand and a model code like "s25" remain.
    if (product.brand && toks.has(product.brand)) { const n2 = need.filter((c) => BRAND_ALIAS[c] !== product.brand); if (n2.length < need.length && n2.some((c) => /[a-z]/.test(c) && /\d/.test(c))) need = n2; }
    if (!rest.length || !coreMatch(need, words)) return { group: 'rejected', reason: 'different model' };
    if (codes.length) {
      const other = codesOf(lt).filter((c) => !codes.includes(c));
      return other.length ? V(other[0].toUpperCase(), 'a different model number') : V('model number not stated', 'the listing does not state the model number');
    }
    if (pa.isbn) return V('ISBN not stated', 'the listing does not state the ISBN, so the edition is not confirmed');
    // "Nintendo Switch 2" is not "Nintendo Switch"; "AirPods Pro 2" is not "AirPods Pro".
    const last = product.core[product.core.length - 1], idx = lt.lastIndexOf(last), nxt = lt[idx + 1];
    if (idx >= 0 && /^[1-9]$/.test(nxt || '') && !/^(gb|tb|pack|pcs|pieces|x|ton|in)$/.test(lt[idx + 2] || '') && kind !== 'sneakers' && kind !== 'clothing')
      return V([...product.base, nxt].map(cap).join(' '), 'a different generation or model number follows the name');
  }
  const lv = variantsIn([...toks], kind);
  if (lv.join('+') !== product.variants.join('+')) {
    const extra = lv.filter((x) => !product.variants.includes(x)), missing = product.variants.filter((x) => !lv.includes(x));
    return V([...product.base, ...lv].map(cap).join(' ') || 'other variant', `variant differs (${[...extra.map((x) => '+' + x), ...missing.map((x) => '-' + x)].join(' ')})`);
  }
  if ((kind === 'watch' || kind === 'tablet') && (pa.conn || null) !== (la.conn || null)) {
    const on = kind === 'watch' ? 'GPS' : 'Wi-Fi';
    return V(la.conn ? `${on} + Cellular` : `${on} only`, 'different connectivity (cellular models cost more)');
  }
  if (kind === 'console' && (pa.edition || '') !== (la.edition || '')) return V(la.edition ? la.edition.split('+').map(cap).join(' ') + ' edition' : 'standard edition', 'different console edition');
  if (kind === 'camera') {
    const pk = pa.kit || 'body', lk = la.kit;
    if (pk === 'body' && lk && lk !== 'body') return V(cap(lk), 'sold with a lens, not body only');
    if (pa.kit === 'body' && !lk) return V('body or kit not stated', 'the listing does not say body only or with a lens');
    if (pk.startsWith('kit')) {
      if (!lk || lk === 'body') return V(lk ? 'Body only' : 'kit not stated', 'the listing does not include the kit lens');
      if (pk !== 'kit' && lk !== pk) return V(lk === 'kit' ? 'kit lens not stated' : cap(lk), 'a different kit lens');
    }
  }
  const { storage: ls, ram: lram } = extractStorage(title);
  if (product.storageGB) {
    if (!ls) return V('storage not stated', 'listing does not state the storage size');
    if (ls !== product.storageGB) return V(fmtGB(ls), 'different storage size');
  }
  if (product.ramGB && lram && lram !== product.ramGB) return V(`${lram}GB RAM`, 'different RAM');
  if (pa.cpu) {
    if (!la.cpu) return V('processor not stated', 'the listing does not state the processor');
    if (la.cpu !== pa.cpu) return V(cpuLabel(la.cpu), 'different processor');
  }
  if (pa.inches) {
    if (!la.inches) return V('screen size not stated', 'the listing does not state the screen size');
    if (!la.inches.some((x) => sameInch(x, pa.inches[0]))) return V(`${la.inches[0]} inch`, 'different screen size');
  }
  if (pa.caseMM) {
    if (!la.caseMM) return V('case size not stated', 'the listing does not state the case size');
    if (!la.caseMM.includes(pa.caseMM[0])) return V(`${la.caseMM[0]}mm`, 'different case size');
  }
  if (pa.capacity) {
    if (!la.capacity) return V('capacity not stated', 'the listing does not state the capacity');
    if (la.capacity !== pa.capacity) return V(la.capacity.toUpperCase(), 'different capacity');
  }
  if (pa.watts && la.watts && la.watts !== pa.watts) return V(`${la.watts}W`, 'different power rating');
  if (pa.panel && la.panel && la.panel !== pa.panel) return V(la.panel.toUpperCase(), 'different panel type');
  if (pa.format && la.format && la.format !== pa.format) return V(cap(la.format), 'different format');
  let sizeUnconfirmed = false; // most shops list a sneaker or garment once and let you pick the size on the page, so a silent title is kept and flagged
  if (product.size) {
    const sz = extractSize(title);
    if (!sz) sizeUnconfirmed = true;
    else if (!sameSize(sz, product.size)) return V(sizeLabel(sz), 'different size');
  }
  if (pa.clothSize) {
    if (!la.clothSize) sizeUnconfirmed = true;
    else if (!sameCloth(la.clothSize, pa.clothSize)) return V(`Size ${la.clothSize.toUpperCase()}`, 'different size');
  }
  const lc = [...toks].filter((x) => COLOURS.has(x));
  if (product.colours.length && lc.length && !lc.some((c) => product.colours.includes(c))) return { group: 'colour', condition, label: lc.join(' '), reason: 'different colour' };
  return { group: condition === 'new' ? 'exact' : condition, condition, sizeUnconfirmed, attrs: { ...la, storageGB: ls, ramGB: lram } };
}

const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// When the query does not say which of these, and the listings disagree, no price is ranked as "the" price.
const SPLIT = [['storageGB', fmtGB, 'storage'], ['ramGB', (v) => `${v}GB RAM`, 'RAM'], ['inches', (v) => `${v} inch`, 'screen size'], ['caseMM', (v) => `${v}mm`, 'case size'],
  ['cpu', cpuLabel, 'processor'], ['capacity', (v) => v.toUpperCase(), 'capacity'], ['format', cap, 'format']];

// listings: [{ title, price, currency, ... }]
export function groupListings(product, listings) {
  const g = { exact: [], refurbished: [], used: [], colour: [], variant: [], rejected: 0, suspicious: 0, why: {}, split: null };
  const attrsBy = new Map();
  for (const l of listings) {
    const m = matchListing(product, l.title, l.conditionHint);
    if (m.group === 'rejected') { g.rejected++; g.why[m.reason] = (g.why[m.reason] || 0) + 1; continue; }
    const item = { ...l, group: m.group, condition: m.condition || 'new', variantLabel: m.label || null, sizeUnconfirmed: !!m.sizeUnconfirmed };
    if (m.attrs) attrsBy.set(item, m.attrs);
    (g[m.group] ||= []).push(item);
  }
  // Phones are asked "which storage?" by the router before this point; for everything else, split here rather than mix.
  if (product.category !== 'phone') {
    for (const k of ['exact', 'refurbished', 'used']) {
      for (const [dim, label, name] of SPLIT) {
        const want = dim === 'storageGB' || dim === 'ramGB' ? product[dim] : product.attrs?.[dim];
        if (want != null) continue;
        const val = (l) => { const v = attrsBy.get(l)?.[dim]; return v == null ? null : [].concat(v)[0]; };
        const seen = new Set(g[k].map(val).filter((v) => v != null));
        if (seen.size < 2) continue;
        const moved = g[k].map((l) => { const v = val(l); return { ...l, group: 'variant', variantLabel: v == null ? `${name} not stated` : label(v), splitValue: v }; });
        g.variant.push(...moved);
        // The new units disagree on something the query did not say: the router asks "which one?" with these options.
        if (k === 'exact') g.split = { dim, name, options: summariseVariants(moved.filter((l) => l.splitValue != null)).map((o) => ({ ...o, value: o.from.splitValue })) };
        g[k] = [];
      }
    }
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

// A query that names no brand or kind ("Nord CE4") learns them from the listings that match its model name, so the right
// questions are asked (a phone's storage) and the brand's own shop is recognised. Needs 2+ matching listings and a 60% majority.
export function refineFromListings(product, listings) {
  if (product.brand && product.category === 'phone') return product;
  const hits = listings.filter((l) => matchListing(product, l.title).group !== 'rejected').map((l) => parseProduct(l.title));
  if (hits.length < 2) return product;
  const top = (f) => { const c = {}; for (const h of hits) { const v = f(h); if (v) c[v] = (c[v] || 0) + 1; } const [v, n] = Object.entries(c).sort((a, b) => b[1] - a[1])[0] || []; return n >= 0.6 * hits.length ? v : null; };
  const brand = !product.brand && top((h) => h.brand), kind = product.kind === 'general' && top((h) => (h.kind === 'general' ? null : h.kind));
  let p = brand || kind ? parseProduct(brand ? `${brand} ${product.text}` : product.text, kind || undefined) : product; // "Samsung 55 inch Q60D" is a TV: its size then counts
  if (p.category !== 'phone' && top((h) => h.category) === 'phone') p = { ...p, category: 'phone', kind: p.kind === 'general' ? 'phone' : p.kind };
  return p;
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
