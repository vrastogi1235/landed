import { classifySpecialist } from './specialists.js';
// Seller-TYPE classification from the listing's shop name. Data-driven: add a retailer by adding a name to a table below
// (see docs/RETAILER-KNOWLEDGE.md). Everything here is an INFERENCE from the name and is returned with inferred: true.
// This file says what KIND of seller a name probably is. It never states return days, warranty, authenticity or any policy:
// those need the retailer's own page (see docs/DATA-SOURCES.md). Unknown names stay unknown (sellerType null).
export const LAST_REVIEWED = '2026-12-16';
const ALL = ['IN', 'US', 'GB', 'AE', 'DE'];

// E(kind, 'IN US', 'name one|name two', { subseller, note, platformKind, condition })
// kinds: marketplace | retailer | cross_border | wholesale | resale | refurb
const E = (kind, countries, names, o = {}) => ({ kind, countries: countries === 'ALL' ? ALL : countries.split(' '), names: names.split('|'), ...o });

export const RETAILER_TABLE = [
  // Major marketplaces and hybrids: the seller behind a listing can be a third party. "subseller" = labels like "eBay - shopname".
  E('marketplace', 'ALL', 'amazon|amazon warehouse', { subseller: true }),
  E('marketplace', 'IN', 'flipkart'),
  E('marketplace', 'US GB DE', 'ebay', { subseller: true }),
  E('marketplace', 'AE', 'noon'),
  E('marketplace', 'US GB DE', 'etsy'),
  E('marketplace', 'US', 'newegg', { subseller: true }),
  E('marketplace', 'GB', 'onbuy'),
  E('marketplace', 'DE', 'kaufland'),
  E('marketplace', 'IN', 'snapdeal|paytm mall|meesho|jiomart|myntra|ajio|tata cliq'),
  E('marketplace', 'US GB DE AE IN', 'farfetch'),
  // Quick-commerce and grocery platforms in India (read 2026-12-16). Hybrid stock and third-party sellers, so marketplace, the cautious choice.
  // protection: null because no buyer-protection terms were read for them (other marketplaces keep the older inferred true).
  E('marketplace', 'IN', 'zepto', { protection: null, source: 'https://www.zepto.com/terms-of-service', read: '2026-12-16' }), // Zepto Marketplace Private Limited; terms call it an online marketplace between users and sellers
  E('marketplace', 'IN', 'blinkit', { protection: null, source: 'https://www.eternal.com/', read: '2026-12-16' }), // listed by its parent Eternal (formerly Zomato) as its quick-commerce business
  E('marketplace', 'IN', 'swiggy instamart|instamart', { protection: null, source: 'https://www.swiggy.com/terms-and-conditions', read: '2026-12-16' }), // run by Swiggy Instamart Private Limited, sells groceries and electronics
  E('marketplace', 'IN', 'bigbasket', { protection: null, source: 'https://www.bigbasket.com/terms-and-conditions/', read: '2026-12-16' }), // Innovative Retail Concepts Pvt Ltd; terms name third-party sellers for electronics
  // Cross-border reseller: Dubai company that sources abroad (US, UK, UAE) and imports to you. Never brand-authorised; not shipped from China.
  E('cross_border', 'IN AE', 'desertcart', { shipsFrom: 'AE', dutiesIncluded: true, source: 'https://www.desertcart.in/support/about', read: '2026-12-16',
    note: 'Cross-border reseller based in Dubai (Desertcart Online General Trading LLC). Items are usually sourced abroad and imported to you, so delivery is longer and it is not a brand-authorised seller.' }),
  // Cross-border and wholesale marketplaces (shipped from China or sold in bulk).
  E('cross_border', 'ALL', 'aliexpress|ali express|temu|dhgate|banggood|shein|lightinthebox|light in the box|gearbest|zaful|romwe|tmall|tmall global|taobao'),
  E('wholesale', 'ALL', 'alibaba|1688|made in china|global sources|indiamart|tradeindia'),
  // Resale, classifieds and refurbished platforms. Authenticity or grading, if any, is the platform's own claim.
  E('resale', 'GB DE US', 'vinted', { condition: 'used' }),
  E('resale', 'GB US', 'depop', { condition: 'used' }),
  E('resale', 'US', 'poshmark|mercari|the realreal|grailed|offerup|craigslist', { condition: 'used' }),
  E('resale', 'ALL', 'vestiaire collective|facebook marketplace', { condition: 'used' }),
  E('resale', 'IN', 'olx|quikr', { condition: 'used', platformKind: 'classifieds' }),
  E('resale', 'AE', 'dubizzle', { condition: 'used', platformKind: 'classifieds' }),
  E('resale', 'DE', 'kleinanzeigen|ebay kleinanzeigen|momox', { condition: 'used', platformKind: 'classifieds' }),
  E('resale', 'GB', 'gumtree', { condition: 'used', platformKind: 'classifieds' }),
  E('refurb', 'DE', 'refurbed|rebuy', { condition: 'refurbished' }),
  E('refurb', 'GB', 'cex', { condition: 'used' }),
  E('refurb', 'IN', 'budli', { condition: 'refurbished', source: 'https://buy.budli.in/pages/about-us', read: '2026-12-16' }),
  E('refurb', 'IN', 'yaantra', { condition: 'refurbished', source: 'https://www.yaantra.com/', read: '2026-12-16' }), // its site links to "Flipkart Reset for business"; ownership not confirmed
  // Established electronics and general retailers, by country.
  E('retailer', 'IN', 'croma|reliance digital|vijay sales|poorvika|poorvika mobiles|sangeetha|sangeetha mobiles|iplanet|imagine|unicorn|aptronix'),
  E('retailer', 'IN', 'bajaj electronics|lot mobiles|happi mobiles|big c mobiles|celekt|pai international|girias|sathya|great eastern|nandilath g mart|vasanth and co|reliance smart|jio mart digital'),
  // Apple Premium Partners / Premium Resellers, each from the shop's OWN site (read 2026-12-16). Exact labels only: a listing title or
  // a longer name with "Apple Premium Reseller" in it is not matched. "maple store" is the one row where "Store" is part of the real
  // name (maplestore.in); "maple" alone is not a name here, so "Maple Store" plus a spoof word still fails.
  E('retailer', 'IN', 'imagine apple premium reseller|imagine online store', { source: 'https://www.imagineonline.store/', read: '2026-12-16' }),
  E('retailer', 'IN', 'maple store|maple apple premium reseller', { source: 'https://location.maplestore.in/', read: '2026-12-16' }),
  E('retailer', 'IN', 'unicorn apple premium partner', { source: 'https://shop.unicornstore.in/', read: '2026-12-16' }),
  E('retailer', 'IN', 'aditya vision', { source: 'https://www.adityavision.in/company/overview.html', read: '2026-12-16' }), // listed multi-brand electronics chain, Patna
  E('retailer', 'IN', 'lenskart', { source: 'https://www.lenskart.com/corporate/investorrelations', read: '2026-12-16' }), // Lenskart Solutions Limited, sells its own eyewear
  E('retailer', 'IN', 'nykaa|shoppers stop|lifestyle|westside|pantaloons|hamleys|firstcry|home centre|hometown'),
  E('retailer', 'US', 'best buy|target|costco|sams club|b and h|b and h photo|b and h photo video|adorama|micro center|gamestop|staples|office depot|crutchfield|sweetwater|neiman marcus|bloomingdales'),
  E('retailer', 'US', 'macys|kohls|nordstrom|zappos|rei|rei co op'),
  E('retailer', 'US', 'walmart', { subseller: true }),
  E('retailer', 'GB', 'argos|currys|currys pc world|john lewis|john lewis and partners|ao|very|box|laptops direct|ebuyer|scan|scan computers|overclockers|richer sounds|hughes|hughes electrical|appliances direct|marks electrical|tesco|asda|boots'),
  E('retailer', 'DE', 'mediamarkt|media markt|saturn|otto|cyberport|notebooksbilliger|alternate|mindfactory|caseking|conrad|conrad electronic|euronics|computeruniverse|thalia'),
  E('retailer', 'AE', 'sharaf dg|jumbo|jumbo electronics|lulu|lulu hypermarket|carrefour|emax|axiom telecom|jackys|jackys electronics|virgin megastore|mumzworld'),
  // Fashion and sneaker retailers.
  E('retailer', 'ALL', 'asos|zalando|jd sports|decathlon|sneakersnstuff|solebox|mytheresa|ssense|net a porter'),
  E('retailer', 'IN', 'superkicks'),
  E('retailer', 'US', 'finish line|hibbett|hibbett sports|champs sports|dicks sporting goods'),
  E('retailer', 'GB DE US', 'end|end clothing'),
  E('retailer', 'GB', 'sports direct|foot asylum|schuh|offspring|selfridges|harrods|next|marks and spencer'),
  E('retailer', 'DE', 'about you|breuninger|galeria|asphaltgold|overkill|afew|kickz'),
  E('retailer', 'AE', 'namshi|ounass|6thstreet|6th street|level shoes|sun and sand sports|geekay|geekay games'),
  // Home and appliance retailers.
  E('retailer', 'ALL', 'ikea'),
  E('retailer', 'IN', 'pepperfry|urban ladder'),
  E('retailer', 'US', 'home depot|lowes|wayfair|crate and barrel|williams sonoma'),
  E('retailer', 'GB', 'b and q|wickes|dunelm|halfords'),
  E('retailer', 'DE', 'bauhaus|obi|hornbach'),
  E('retailer', 'AE', 'danube home|pan home'),
];

// Price-comparison, deal and coupon sites list products but do not sell them: not shops, excluded. Regex fragments.
const AGG = ['desidime', '91mobiles', 'smartprix', 'pricebaba', 'mysmartprice', 'pricehistory', 'idealo', 'pricerunner', 'shopmania', 'nextag', 'google shopping', 'pricegrabber', 'dealsmagnet', 'dealtargaryen',
  'pricedekho', 'pricena', 'pricespy', 'geizhals', 'billiger', 'guenstiger', 'check24', 'preisvergleich', 'kelkoo', 'shopzilla', 'skinflint', 'hotukdeals', 'mydealz', 'slickdeals', 'dealnews', 'camelcamelcamel', 'lyst'];
export const AGGREGATORS = new RegExp(`\\b(${AGG.join('|')})\\b`, 'i');

// ---- name handling -------------------------------------------------------------------------------------------------
const NEUTRAL = new Set('india usa us uk gb germany deutschland uae ae de in global international intl inc ltd limited llc gmbh pvt private plc co corp company kg ag se'.split(' '));
const CLAIMS = new Set('official authorised authorized genuine authentic original certified verified trusted legit'.split(' '));
// Brand names that the brand's own corporate shops use. Only added when sure. Keys and values are normalised.
const BRAND_ALIASES = { levi: ['levi strauss', 'levi strauss and co'], levis: ['levi strauss', 'levi strauss and co'], hp: ['hewlett packard'], lg: ['lg electronics'], samsung: ['samsung electronics'], sony: ['sony electronics'], dell: ['dell technologies'], asus: ['asustek'] };

// Lowercase, strip accents, tld, punctuation, a leading "the", and geography and legal words. Returns tokens.
export function nameTokens(s) {
  const t = String(s ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/&/g, ' and ').replace(/['’`]/g, '')
    .replace(/^www\./, '').replace(/\.(com|co\.in|co\.uk|in|uk|de|ae|net|org)(?=\s|$)/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  if (t[0] === 'the' && t.length > 1) t.shift();
  return t.filter((w) => !NEUTRAL.has(w));
}
const joined = (s) => nameTokens(s).join('');

const BY_NAME = new Map();
for (const e of RETAILER_TABLE) for (const n of e.names) { const k = joined(n); if (k && !BY_NAME.has(k)) BY_NAME.set(k, e); }
const SPECIALIST_OK = (sp, j) => j === joined(sp.name) || j === joined(sp.domain); // a specialist must match the whole name, not a word inside it

const oneEdit = (a, b) => {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return a.slice(a.length >= b.length ? i + 1 : i) === b.slice(b.length >= a.length ? i + 1 : i); // substitution, insertion or deletion
};

const NOTES = {
  marketplace: 'Major marketplace. The seller behind this listing is not verified and could be a third party.',
  retailer: 'Established retailer, inferred from its name. Check that it is an authorised seller of this brand.',
  cross_border: 'Cross-border marketplace, usually shipped from China. Expect longer delivery and possible import duty. The authenticity of branded goods is not verified.',
  wholesale: 'Wholesale marketplace. Prices usually need a minimum order, so it is not compared as a consumer price.',
  resale: 'Resale or classifieds platform with third-party sellers. Any authentication or grading is the platform\'s own claim, not verified by Landed.',
  refurb: 'Refurbished or pre-owned seller. Any grading is the seller\'s own claim, not verified by Landed.',
};

function fromEntry(e, how) {
  const base = { inferred: true, kind: e.kind, matchedBy: how, knownCountries: e.countries, reviewed: LAST_REVIEWED };
  const note = e.note || NOTES[e.kind];
  if (e.kind === 'marketplace') return { ...base, sellerType: 'marketplace_unverified', buyerProtection: e.protection === undefined ? true : e.protection, note }; // kept for scoring compatibility, still only a guess from the name
  if (e.kind === 'retailer') return { ...base, sellerType: 'authorised_retailer', buyerProtection: null, note };
  if (e.kind === 'wholesale') return { ...base, sellerType: 'marketplace_third_party', buyerProtection: null, platformKind: 'wholesale', shipsFrom: 'CN', note };
  if (e.kind === 'cross_border') return { ...base, sellerType: 'marketplace_third_party', buyerProtection: null, platformKind: 'cross_border', shipsFrom: e.shipsFrom || 'CN', ...(e.dutiesIncluded ? { dutiesIncluded: true } : {}), note };
  return { ...base, sellerType: 'resale_platform', buyerProtection: null, platformKind: e.platformKind || (e.kind === 'refurb' ? 'refurb_platform' : 'resale_platform'), conditionHint: e.condition || 'used',
    authenticity: "Platform's own claim. Not verified by Landed.", note };
}

export function classifyRetailer(shopName, brand) {
  const name = String(shopName || '').trim();
  const toks = nameTokens(name), j = toks.join('');
  const none = { sellerType: null, buyerProtection: null, inferred: false, note: null, kind: null, reviewed: LAST_REVIEWED };
  if (!j) return none;
  if (AGGREGATORS.test(name)) return { ...none, excluded: true, kind: 'aggregator', note: 'Price-comparison or deals site. It lists products but does not sell them, so it is not treated as a seller.' };

  const sp = classifySpecialist(name);
  if (sp && SPECIALIST_OK(sp, j)) {
    return { sellerType: sp.kind === 'retailer' ? 'authorised_retailer' : 'resale_platform', buyerProtection: null, inferred: true, platformKind: sp.kind, conditionHint: sp.condition, specialist: sp.name, matchedBy: 'specialist', reviewed: LAST_REVIEWED,
      authenticity: sp.kind === 'resale_platform' || sp.kind === 'refurb_platform' ? "Platform's own claim. Not verified by Landed." : null, note: sp.note };
  }
  const exact = BY_NAME.get(j);
  if (exact) return fromEntry(exact, 'name');
  // "eBay - shopname" or "Walmart - HotDeals": a third-party seller on a marketplace. The head must be a known marketplace.
  const head = name.split(/\s+[-\u2013\u2014|]\s+/);
  if (head.length > 1) {
    const e = BY_NAME.get(joined(head[0]));
    if (e && e.subseller) return { ...fromEntry({ ...e, kind: 'marketplace', note: `Third-party seller on ${head[0].trim()}, read from the shop label. The seller is not verified.` }, 'subseller'), kind: 'marketplace' };
  }
  const bj = joined(brand || ''), bt = nameTokens(brand || '').join(' ');
  if (bj.length >= 2 && (j === bj || (BRAND_ALIASES[bj] || []).some((a) => joined(a) === j))) {
    return { sellerType: 'brand_official', buyerProtection: null, inferred: true, kind: 'brand', matchedBy: 'brand', reviewed: LAST_REVIEWED, note: `Shop name matches the brand "${brand}". Check that it is the brand's own store.` };
  }

  // Unknown. Never upgraded. Say why it looks suspicious, if it does.
  const signals = [];
  if (toks.some((w) => CLAIMS.has(w))) signals.push('trust-claim word');
  const ascii = String(name).normalize('NFKD').replace(/\p{M}/gu, '');
  if (/[a-z]/i.test(ascii) && /[^\x00-\x7F]/.test(ascii.replace(/[^\p{L}]/gu, ''))) signals.push('mixed-script');
  let lookalikeOf = null;
  if (bt && ` ${toks.join(' ')} `.includes(` ${bt} `)) lookalikeOf = brand;
  else for (const k of BY_NAME.keys()) if (k.length >= 5 && (j.includes(k) || oneEdit(j, k))) { lookalikeOf = BY_NAME.get(k).names[0]; break; }
  if (lookalikeOf) signals.push('lookalike');
  const note = signals.length ? `Unknown seller. The name ${lookalikeOf ? `resembles or contains "${lookalikeOf}" but is not it` : 'has unusual features'}${signals.includes('trust-claim word') ? ' and uses a trust word' : ''}; words in a shop name are not proof of who it is, so it is not upgraded.` : null;
  return { ...none, note, spoofSignals: signals, lookalikeOf };
}
