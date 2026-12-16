// Ship to me: pure helpers and page copy for the delivery-services directory. No DOM, so Node tests import it too.
// Landed does not ship, hold, forward or insure anything. This file only describes services run by other companies.

export const TYPES = ['courier', 'forwarder'];
export const TYPE_LABEL = { courier: 'International courier', forwarder: 'Parcel forwarder' };
export const COUNTRY = { IN: 'India', US: 'United States', GB: 'United Kingdom', AE: 'UAE', DE: 'Germany', AU: 'Australia', CN: 'China', JP: 'Japan', AT: 'Austria', FR: 'France', IT: 'Italy', ES: 'Spain', HK: 'Hong Kong', SG: 'Singapore', TR: 'Turkey' };
export const ORIGINS = ['', 'US', 'GB', 'AE', 'DE', 'AU', 'CN', 'JP']; // '' = any country
export const DESTS = ['IN', 'AE', 'GB', 'DE', 'AU', 'US', 'OTHER']; // OTHER = a country not listed here
export const REL = 'noopener noreferrer nofollow';
export const countryName = (c) => (c === '*' ? 'Many countries' : c === 'OTHER' ? 'Another country' : COUNTRY[c] || c);

// ---------- validation (used by lib/forwarders.js at load and by the tests) ----------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/, CC_RE = /^[A-Z]{2}$/, ID_RE = /^[a-z0-9-]{2,40}$/;
export const MONEY_RE = /(?:[$£€¥₹]\s?\d|\b(?:USD|INR|GBP|EUR|AED|Rs\.?)\s?\d|\d\s?(?:USD|INR|GBP|EUR|AED)\b)/i;
export const CLAIM_RE = /\b(?:Landed|we)\s+(?:will\s+|can\s+)?(?:ships?|insures?|endorses?|forwards?|holds?|guarantees?|delivers?)\b/i;
export const EM_DASH = /\u2014/;

export function hostMatches(url, domains) {
  let u; try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  const h = u.hostname.toLowerCase();
  return (domains || []).some((d) => h === d || h.endsWith('.' + d));
}
const strings = (v, out = []) => { if (typeof v === 'string') out.push(v); else if (v && typeof v === 'object') Object.values(v).forEach((x) => strings(x, out)); return out; };

export function validateService(e) {
  const err = [], at = (m) => err.push(`${e?.id || '?'}: ${m}`);
  if (!e || typeof e !== 'object') return ['not an object'];
  if (!ID_RE.test(e.id || '')) at('id must be lowercase letters, digits and hyphens');
  for (const k of ['name', 'legalName', 'summary', 'insurance', 'customs', 'consolidation', 'verifyDomain']) if (typeof e[k] !== 'string' || !e[k].trim()) at(k + ' is required');
  if (!TYPES.includes(e.type)) at('type must be courier or forwarder');
  if (!Array.isArray(e.domains) || !e.domains.length || e.domains.some((d) => !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d))) at('domains must be bare host names');
  if (!hostMatches(e.site, e.domains)) at('site must be https on one of its domains');
  for (const k of ['receivesIn', 'shipsTo']) if (!Array.isArray(e[k]) || !e[k].length || e[k].some((c) => c !== '*' && !CC_RE.test(c))) at(k + ' must list country codes or *');
  if (!e.pricing || typeof e.pricing.model !== 'string' || !e.pricing.model) at('pricing.model is required');
  else {
    if (e.pricing.url != null && !hostMatches(e.pricing.url, e.domains)) at('pricing.url must be https on its domains');
    if ((/\d/.test(e.pricing.model) || MONEY_RE.test(e.pricing.model)) && !e.pricing.url) at('a price figure needs a source url');
  }
  if (!e.prohibited || typeof e.prohibited.note !== 'string') at('prohibited.note is required');
  else if (e.prohibited.url != null && !hostMatches(e.prohibited.url, e.domains)) at('prohibited.url must be https on its domains');
  if (!Array.isArray(e.pitfalls)) at('pitfalls must be a list');
  if (typeof e.verified !== 'boolean') at('verified must be true or false');
  if (e.checkedOn != null && !DATE_RE.test(e.checkedOn)) at('checkedOn must be YYYY-MM-DD');
  if (!Array.isArray(e.sources)) at('sources must be a list');
  if (e.verified) {
    if (!DATE_RE.test(e.checkedOn || '')) at('a verified entry needs checkedOn');
    if (!e.sources?.length) at('a verified entry needs a source');
  }
  for (const s of e.sources || []) {
    if (!hostMatches(s.url, e.domains)) at('source url must be https on its domains: ' + s.url);
    if (!DATE_RE.test(s.readOn || '')) at('source needs readOn');
    if (typeof s.claim !== 'string' || !s.claim) at('source needs a claim');
  }
  for (const t of strings(e)) {
    if (EM_DASH.test(t)) at('no em dashes');
    if (/[<>]/.test(t)) at('no angle brackets');
    if (MONEY_RE.test(t)) at('no price figures in the data: ' + t.slice(0, 40));
    if (CLAIM_RE.test(t)) at('must not claim Landed or "we" ship, insure or endorse: ' + t.slice(0, 40));
  }
  return err;
}

export function validateData(d) {
  if (!d || !Array.isArray(d.services)) return ['services must be a list'];
  const err = d.services.flatMap(validateService), seen = new Set();
  for (const e of d.services) { if (seen.has(e.id)) err.push('duplicate id ' + e.id); seen.add(e.id); }
  for (const t of strings(d.rejected || []).concat(strings(d.about || ''))) if (EM_DASH.test(t) || CLAIM_RE.test(t) || MONEY_RE.test(t) || /[<>]/.test(t)) err.push('bad text: ' + t.slice(0, 40));
  return err;
}

// ---------- filtering ----------
// Only verified services. Order is type then name, never anything a service could pay for.
export function filterServices(services, { origin = '', dest = 'IN', type = '' } = {}) {
  return (services || [])
    .filter((s) => s.verified === true)
    .filter((s) => !type || s.type === type)
    .filter((s) => !origin || s.receivesIn.includes('*') || s.receivesIn.includes(origin))
    .filter((s) => (dest === 'OTHER' ? s.shipsTo.includes('*') : s.shipsTo.includes(dest) || s.shipsTo.includes('*')))
    .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'forwarder' ? -1 : 1));
}

// How sure the listing is that the service delivers to the chosen place.
export function deliveryNote(s, dest) {
  if (dest !== 'OTHER' && s.shipsTo.includes(dest)) return `Delivers to ${countryName(dest)}: seen on its own site.`;
  return 'Delivers to many countries by its own description. Check that yours is on its list before you buy.';
}
// India is the only destination whose customs rules were researched; elsewhere the card must not show Indian KYC or IGST.
export const customsText = (s, dest) => (dest === 'IN' ? s.customs : `Customs, tax and ID rules for ${countryName(dest).replace(/^Another country$/, 'your country')} were not researched for this listing. Ask the service, and check that country's customs authority before you buy.`);
export const OTHER_DEST = 'Outside India: the couriers and forwarders above also deliver to many other countries, but only Indian customs rules were researched here. Before you buy, check your own country\'s customs authority for duty, import tax, ID checks and banned items, and ask the service who pays duty and when. The safety advice below applies everywhere.';
export const receivesText = (s) => (s.receivesIn.includes('*') ? 'Accepts parcels in most countries through its own network' : s.receivesIn.map(countryName).join(', '));
export function safeLink(url, domains) { return hostMatches(url, domains) ? url : null; }

// ---------- page copy (plain text, set with textContent) ----------
export const NOTICE = 'Landed does not ship, hold, forward or insure anything, and does not endorse any service on this page. It lists only services whose facts it could check on their own websites, or on a search engine copy of those pages, with the date checked. You make the contract with the service directly, and its terms apply. Landed has no affiliate deal with any of them and is not paid to list them.';
export const STEPS = [
  ['Buy and send it to a forwarder address', 'Sign up with a parcel forwarder in the shop\'s country. It gives you an address there. Use that address as the delivery address at checkout.'],
  ['The forwarder receives and repacks', 'It logs your parcel, can photograph it, and can combine several parcels into one box to cut the shipping weight.'],
  ['It ships to you with tracking', 'You choose a carrier, declare the true contents and value, and pay the forwarder for shipping. You get a tracking number.'],
  ['Duty and IGST are paid on arrival', 'Indian customs charges duty and IGST. The courier or India Post collects it, after you complete KYC if the courier asks for it.'],
  ['You receive it at your door', 'The courier or India Post delivers it. Keep the invoices for warranty and for any claim.'],
];
export const PICK = [
  'Type the address yourself and check the exact domain against the one on the card. Lookalike spellings and extra words in the domain are a warning sign.',
  'Look up the company on an independent review site and read the recent complaints, not just the score.',
  'Read its published insurance, liability and customs pages before you buy. No published policy, no deal.',
  'Pay by credit card or PayPal, which give you a way to dispute a charge. Never send a bank wire or UPI payment to a person\'s account.',
  'Check the forwarder\'s prohibited items list and the courier\'s rules before you buy anything with a battery, a liquid, a perfume or a radio.',
];
export const SCAMS = [
  'A text or email says your parcel is held and asks for a small customs or redelivery fee through a link. Couriers say they ask for duty only on parcels you are expecting. DHL says it sends an OTP to your registered contact first, and FedEx India says its duty SMS comes from the header FDXIND.',
  'A caller says your parcel was seized and threatens police action unless you pay. FedEx India warns about exactly this.',
  'Someone asks you to pay duty into a personal bank account or wallet. Real duty is paid to the courier or India Post through its own site or invoice.',
  'A forwarder site you have not heard of, with prices far below everyone else and payment only by bank transfer.',
  'A "gift" parcel from an online contact that needs fees before it can be released. The US FTC describes this pattern.',
];
export const DO = [
  'Declare the true contents and the true value. Marking a purchase as a gift or writing a lower value is customs fraud and can get the parcel seized. Gifts are taxed in India anyway.',
  'Keep the shop invoice and the forwarder receipt. Customs, insurers and the warranty all ask for them.',
  'Insure anything you could not afford to lose. Without insurance, some forwarders deny all claims.',
  'Ask the forwarder for photos when the parcel arrives, and photograph it again when it reaches you, before opening.',
  'Track it until it is delivered, and do the courier KYC as soon as it is requested.',
  'Keep the original receipt: warranty service abroad may be limited to the country of sale.',
];
export const COSTS = [
  'The shop price, plus US state sales tax if the shop charges it for the forwarder\'s state.',
  'The forwarder\'s membership or service fee, if it has one.',
  'Consolidation, repacking or photo fees, if you use them.',
  'International shipping, set by weight, size and carrier.',
  'Insurance, if you buy it.',
  'Customs duty and IGST in India, paid on arrival.',
  'The courier\'s clearance or handling fee for duty it pays on your behalf, if any.',
];
export const EXAMPLE = [
  ['Paid to the shop', '[item price] + [sales tax, if charged]'],
  ['Paid to the forwarder', '[forwarder fee] + [repack fee, if used] + [international shipping] + [insurance, if bought]'],
  ['Paid on arrival in India', '[customs duty] + [IGST] + [courier handling fee, if any]'],
  ['Your total', 'the three lines above added together'],
];
export const EXAMPLE_NOTE = 'Placeholders only: Landed does not know these services\' prices. Get each number from the service\'s own calculator. For a duty and IGST estimate on a real price, use the Import to India page.';
export const SAFETY_SOURCES = [
  ['DHL fraud awareness (India)', 'https://www.dhl.com/in-en/home/footer/fraud-awareness.html'],
  ['FedEx India: recognise and report fraud', 'https://www.fedex.com/en-in/trust-center/report-fraud.html'],
  ['US FTC: top text scams of 2024', 'https://www.ftc.gov/news-events/data-visualizations/data-spotlight/2025/04/top-text-scams-2024'],
  ['US FTC: package delivery scam', 'https://consumer.ftc.gov/consumer-alerts/2014/12/package-delivery-scam-delivered-your-inbox'],
  ['Apple warranty may be limited to the country of sale', 'https://www.apple.com/legal/warranty/products/ios-warranty-document-us.html'],
  ['India customs FAQ on personal imports and IGST', 'https://chennaicustoms.gov.in/wp-content/uploads/2025/10/Faq.pdf'],
];
export const REPORT = 'Found a wrong fact, a dead link or a scam using one of these names? Tell the site operator with the service name and what you saw.';
