// Which shops deliver abroad, and where. Consulted for EVERY cross-border offer (lib/compare.js). See docs/LISTING-QUALITY.md.
// Rules: a value only counts when the row is `verified` against the retailer's own page (source + checked date per row).
// Where the page refuses automated fetches (Costco, Kohl's, Flipkart, Argos, noon), it was read through a web search's copy of
// that same page, quoting the retailer's own words. Re-check those rows by hand in a browser when reviewing.
// An unverified 'yes' or 'no' is treated as 'unknown': we never guess. 'partial' (some items or sellers) and 'unknown' behave
// the same way (held, "Delivery to you not confirmed"), so a partial claim is kept even when it is not yet verified.
import { nameTokens, RETAILER_TABLE } from './retailers.js';

export const LAST_REVIEWED = '2026-12-16';
export const DESTS = ['IN', 'US', 'GB', 'DE', 'AE'];
export const COUNTRY_NAME = { IN: 'India', US: 'the United States', GB: 'the United Kingdom', DE: 'Germany', AE: 'the UAE', CN: 'China', JP: 'Japan', AU: 'Australia' };
const VALUES = new Set(['yes', 'no', 'partial', 'unknown']);

// ships: per destination. most: the "ships to most countries" flag. within: what "delivers only within ..." should say.
const homeOnly = (origin) => Object.fromEntries(DESTS.map((d) => [d, d === origin ? 'yes' : 'no']));
const all = (v, origin) => Object.fromEntries(DESTS.map((d) => [d, d === origin ? 'yes' : v]));
const R = (origins, names, ships, most, verified, source, note, extra = {}) => ({ origins: origins.split(' '), names: names.split('|'), ships, most, verified, source, checked: LAST_REVIEWED, note, ...extra });

export const COVERAGE = [
  // ---- verified on the retailer's own page or announcement (checked 2026-12-16)
  R('US', 'walmart', homeOnly('US'), 'no', true, 'https://corporate.walmart.com/news/2026/06/11/walmart-opens-walmartcom-to-international-customers-unlocking-access-to-hundreds-of-thousands-of-items-with-shipping-available-to-mexico',
    'Walmart.com ships within the United States and, since June 2026, to Mexico only. Marketplace sellers on Walmart.com follow the same delivery area.', { within: 'the United States (and Mexico)' }),
  R('US', 'target', homeOnly('US'), 'no', true, 'https://www.target.com/help/article/000062907', 'Target says it does not ship to international freight forwarders or addresses outside the United States.'),
  R('US', 'best buy|bestbuy', homeOnly('US'), 'no', true, 'https://www.bestbuy.com/site/help-topics/shipping-delivery/pcmcat204400050011.c?id=pcmcat204400050011', 'Best Buy says international customers can have orders shipped to any U.S. address or U.S. store.'),
  R('US', 'costco', homeOnly('US'), 'no', true, 'https://www.costco.com/online-shopping.html', 'Costco.com says it ships within the United States only and does not deliver to international addresses.'),
  R('US', 'kohls', homeOnly('US'), 'no', true, 'https://www.kohls.com/faq/article/2552', 'Kohl\'s says it ships only to U.S. and APO/FPO addresses.'),
  R('US', 'apple|apple store', homeOnly('US'), 'no', true, 'https://www.apple.com/shop/help/shipping_delivery', 'Apple\'s U.S. online store says no shipments to addresses outside the United States.'),
  R('AE', 'apple|apple store', homeOnly('AE'), 'no', true, 'https://www.apple.com/ae/shop/help/shipping_delivery', 'Apple\'s UAE store says it will not ship to an address outside the UAE.'),
  R('IN', 'flipkart', homeOnly('IN'), 'no', true, 'https://www.flipkart.com/pages/shipping', 'Flipkart says the delivery address must be in India.'),
  R('GB', 'argos', homeOnly('GB'), 'no', true, 'https://www.argos.co.uk/static/StaticDisplay/includeName/FAQ.htm', 'Argos takes orders only for delivery in the UK and Northern Ireland.'),
  R('AE', 'noon', homeOnly('AE'), 'no', true, 'https://www.noon.com/bahrain-en/terms-of-use/', 'noon delivers within its Gulf and Egypt markets (UAE, Saudi Arabia, Egypt and some GCC states), not to India, the UK, Germany or the US.', { within: 'the Gulf states and Egypt' }),
  R('US', 'newegg', { ...all('unknown', 'US'), IN: 'partial' }, 'partial', true, 'https://kb.newegg.com/knowledge-base/international-shipping/', 'Newegg Global ships some items to India (items marked as shipping internationally); other items do not.'),
  R('US', 'b and h|b and h photo|b and h photo video|bh photo video', all('partial', 'US'), 'partial', false, 'https://www.bhphotovideo.com/find/HelpCenter/International.jsp', 'Not verified: the page blocks automated checks. Search summaries of it say B&H ships most international orders by DHL, with some items barred from export.'),
  // ---- seller-dependent by design, or not verifiable on the retailer's own page yet
  R('US GB DE', 'ebay', all('partial', null), 'partial', false, 'https://www.ebay.com/help/buying/shipping-delivery/buying-items-internationally?id=4652', 'eBay delivery abroad depends on each seller and listing (eBay international shipping programmes cover only some).'),
  R('US GB DE', 'etsy', all('partial', null), 'partial', false, 'https://www.etsy.com/help', 'Etsy delivery abroad is set by each seller.'),
  R('US', 'amazon|amazon com', { ...all('unknown', 'US'), IN: 'partial' }, 'partial', false, 'https://www.amazon.com/gp/help/customer/display.html?nodeId=GTAUZZB4LCYGCB9Q', 'AmazonGlobal ships only eligible items abroad. The India list could not be read on Amazon\'s page (blocked to automated checks).'),
  R('GB DE AE IN', 'amazon', all('unknown', null), 'unknown', false, 'https://www.amazon.co.uk/gp/help/customer/display.html', 'Each Amazon country site has its own export list. Not verified.'),
  R('CN', 'aliexpress|ali express', { ...all('unknown', 'CN') }, 'partial', false, 'https://www.aliexpress.com/', 'Not verified. India blocked the AliExpress app in 2020 (IT Act section 69A order) and sellers often refuse Indian addresses.'),
  R('CN', 'temu', { ...all('unknown', 'CN') }, 'unknown', false, 'https://www.temu.com/', 'Not verified. No India storefront was found.'),
  R('CN', 'shein', { ...all('unknown', 'CN') }, 'unknown', false, 'https://www.shein.com/', 'Not verified. The SHEIN app was blocked in India in 2020; an India app now runs through a local partner.'),
  R('US', 'home depot', homeOnly('US'), 'no', false, 'https://www.homedepot.com/c/Shipping_Options', 'Not verified on Home Depot\'s own page (third-party sources say US only).'),
  R('US', 'lowes', homeOnly('US'), 'no', false, 'https://www.lowes.com/l/about/shipping-delivery', 'Not verified on Lowe\'s own page (third-party sources say US only).'),
  R('US', 'adorama', all('unknown', 'US'), 'unknown', false, 'https://www.adorama.com/', 'Not verified.'),
  R('GB', 'currys|currys pc world', homeOnly('GB'), 'no', false, 'https://www.currys.co.uk/services/delivery-and-installation/delivery-information.html', 'Not verified: Currys\' delivery page refuses automated checks.'),
  R('GB', 'john lewis|john lewis and partners', all('unknown', 'GB'), 'unknown', false, 'https://www.johnlewis.com/customer-services/delivery-information/international-delivery', 'Not verified: the international delivery page did not list countries.'),
];

const key = (s) => nameTokens(s).join('');
const INDEX = new Map(); // "origin:name" -> row
for (const r of COVERAGE) {
  for (const d of DESTS) if (!VALUES.has(r.ships[d])) throw new Error(`shipping-coverage: bad value for ${r.names[0]} ${d}`);
  for (const o of r.origins) for (const n of r.names) INDEX.set(`${o}:${key(n)}`, r);
}

// Every retailer we know of, by origin, with its coverage row or 'unknown'. Used by the docs and tests to report counts.
export function coverageTable() {
  const out = [], seen = new Set();
  for (const r of COVERAGE) for (const o of r.origins) { seen.add(`${o}:${key(r.names[0])}`); out.push({ origin: o, name: r.names[0], ships: r.ships, most: r.most, verified: r.verified, source: r.source, checked: r.checked }); }
  for (const e of RETAILER_TABLE) for (const o of e.countries) {
    const k = `${o}:${key(e.names[0])}`;
    if (seen.has(k) || INDEX.has(`${o}:${key(e.names[0])}`)) continue;
    seen.add(k); out.push({ origin: o, name: e.names[0], ships: all('unknown', o), most: 'unknown', verified: false, source: null, checked: LAST_REVIEWED });
  }
  return out;
}

// Coverage for one offer and destination. Domestic is always 'yes' and the table is never consulted.
// Returns { value: 'yes'|'no'|'partial'|'unknown', domestic, verified, source, checked, note, within, origin }.
export function shipCoverage(offer, dest) {
  const origin = offer?.country || null;
  if (!origin || origin === dest) return { value: 'yes', domestic: true, verified: true, origin };
  const name = String(offer?.retailerName || '');
  const head = name.split(/\s+[-\u2013\u2014|]\s+/)[0]; // "eBay - shopname", "Walmart - Seller": the marketplace decides delivery
  const row = INDEX.get(`${origin}:${key(name)}`) || INDEX.get(`${origin}:${key(head)}`);
  if (!row) return { value: 'unknown', domestic: false, verified: false, source: null, origin };
  const raw = row.ships[dest] || 'unknown';
  const value = !row.verified && (raw === 'yes' || raw === 'no') ? 'unknown' : raw; // never act on an unverified yes or no
  return { value, domestic: false, verified: row.verified, source: row.source, checked: row.checked, note: row.note, within: row.within || COUNTRY_NAME[origin] || origin, origin };
}

// Visitor text for a shop that does not deliver to the destination.
export function forwarderNote(cov, dest) {
  const to = COUNTRY_NAME[dest] || dest;
  return `This shop only delivers within ${cov.within}. To get it to ${to} you would send it to a parcel forwarder first.`;
}
