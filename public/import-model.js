// Pure helpers for the "Import to India" page: no DOM, so Node tests them (re-exported by lib/importguide.js).
// They never change a price or a trust verdict from the server. "Trusted" means the server put the row in winner/others.
import { statusOf } from './results-model.js';

export const READ_ON = '2026-12-16'; // date every source below was read
export const LEGAL_ONLY = 'Landed only shows legal routes: every option here assumes the true price is declared and the duty is paid.';
export const NOT_DOING = 'Landed does not buy, ship, forward or clear goods. You order from the seller yourself, and the seller, courier or customs decide the final charges.';

const SRC = {
  traveller: 'https://www.cbic.gov.in/resources/htdocs-cbec/travellerguide_atithi.pdf',
  cco: 'https://bangalorecustoms.gov.in/wp-content/uploads/2026/02/cco_faq_2026.pdf',
  chennai: 'https://chennaicustoms.gov.in/wp-content/uploads/2025/10/Faq.pdf',
  uaeRefund: 'https://u.ae/en/information-and-services/finance-and-investment/taxation/vat/tax-refund-for-tourists',
  appleWarranty: 'https://www.apple.com/legal/warranty/products/ios-warranty-document-us.html',
  appleSpecs: 'https://support.apple.com/specs/iphone',
  atithi: 'https://www.icegate.gov.in',
};
export const SOURCES = SRC;

const SAFE_SELLERS = new Set(['brand_official', 'authorised_retailer', 'factory_outlet', 'marketplace_first_party']);
const COUNTRY = { IN: 'India', US: 'United States', GB: 'United Kingdom', DE: 'Germany', AE: 'UAE', AU: 'Australia', CN: 'China', JP: 'Japan', SG: 'Singapore', CA: 'Canada', FR: 'France' };
export const countryName = (c) => COUNTRY[c] || c || 'Unknown country';

// Every offer row the server sent, flattened: new units plus refurbished and used, each marked trusted or not.
export function rowsOf(j) {
  if (!j) return [];
  const mk = (cond, rows, trusted) => (rows || []).filter(Boolean).map((row) => ({ row, cond, trusted: trusted && row.eligible !== false, status: statusOf(row, trusted && row.eligible !== false, j.dest) }));
  const out = [...mk('new', [j.winner], true), ...mk('new', j.others, true), ...mk('new', j.held, false)];
  for (const k of ['refurbished', 'used']) { const a = j.alt?.[k]; if (a) out.push(...mk(k, [a.winner], true), ...mk(k, a.others, true), ...mk(k, a.held, false)); }
  return out;
}

const total = (it) => it.row.landed.total;
const cheapest = (list) => list.reduce((m, it) => (m && total(m) <= total(it) ? m : it), null);
const round = (n) => Math.round(n * 100) / 100;

// Rows we can compare: right currency and a real number. A row in another currency is skipped, never converted here.
function comparable(j) {
  const rows = rowsOf(j), cur = j?.currency || rows[0]?.row.landed?.currency;
  return { cur, rows: rows.filter((it) => it.row.landed && it.row.landed.currency === cur && Number.isFinite(it.row.landed.total) && it.row.landed.total > 0) };
}

// The headline: best trusted price bought in India against best trusted price imported. New units only, like the main ranking.
// A tie (within 0.5% or 1 rupee) goes to India: same money, local warranty, no customs.
export function importVerdict(j, dest = 'IN') {
  if (!j) return { kind: 'none', text: 'No result.' };
  if (j.gated) return { kind: 'gated', text: 'Sign in (free) to see the import options. Signed-out searches show only the single cheapest trusted offer.' };
  const { cur, rows } = comparable(j);
  const fresh = rows.filter((it) => it.cond === 'new');
  const india = cheapest(fresh.filter((it) => it.trusted && it.row.offer.country === dest));
  const imp = cheapest(fresh.filter((it) => it.trusted && it.row.offer.country !== dest));
  const untrustedImp = cheapest(fresh.filter((it) => !it.trusted && it.row.offer.country !== dest && it.row.trust?.verdict !== 'avoid'));
  const base = { currency: cur, india: india?.row || null, imported: imp?.row || null, cheaperUntrusted: null };
  const ref = imp || india;
  if (untrustedImp && (!ref || total(untrustedImp) < total(ref))) base.cheaperUntrusted = { row: untrustedImp.row, status: untrustedImp.status, reason: untrustedImp.row.heldReason || 'It did not pass the trust checklist.' };
  if (!india && !imp) return { ...base, kind: 'none', text: 'We found no trusted offer for this exact item, in India or abroad, so we recommend none.' };
  if (!imp) return { ...base, kind: 'no-import', text: 'No trusted import option found. Buy in India, or check the import listings below yourself: none passed our checks.' };
  const shipNote = imp.row.landed.incomplete ? ' This is before international shipping, which the seller did not state.' : '';
  if (!india) return { ...base, kind: 'no-india', text: `Importing is the only trusted option we found.${shipNote}` };
  const diff = round(total(india) - total(imp)), pct = Math.round((Math.abs(diff) / total(india)) * 1000) / 10;
  const out = { ...base, diff, pct };
  if (Math.abs(diff) <= Math.max(1, total(india) * 0.005)) return { ...out, kind: 'tie', diff: 0, pct: 0, text: 'Importing costs about the same as buying in India after duty and IGST, so buy in India: local warranty and no customs.' };
  if (diff < 0) return { ...out, kind: 'india-cheaper', text: `Buying in India is cheaper by ${pct}% after import costs.` };
  return { ...out, kind: 'import-cheaper', text: `Importing saves about ${pct}% after duty and IGST, here is the catch: warranty, delivery time and courier fees.${shipNote}` };
}

// The best import option per seller country: trusted first, new before refurbished or used, then by trust verdict, then cheapest.
export function bestByCountry(j, dest = 'IN') {
  const vr = (it) => ({ trusted: 0, caution: 1, unverified: 2 }[it.row.trust?.verdict] ?? 3); // an established shop before an unknown one
  const rank = (a, b) => (b.trusted - a.trusted) || ((a.cond !== 'new') - (b.cond !== 'new')) || vr(a) - vr(b) || total(a) - total(b);
  const by = new Map();
  for (const it of comparable(j).rows.filter((x) => x.row.offer.country && x.row.offer.country !== dest).sort(rank)) {
    const c = it.row.offer.country;
    if (by.has(c)) by.get(c).count++; else by.set(c, { ...it, count: 1 });
  }
  return [...by.values()].sort(rank);
}

// What a friend or relative who is really travelling would pay: the shop price abroad, with the baggage allowance applied.
// Only established shops count (buying in person, so shipping to India does not matter). The duty rate on the excess is not
// computed because we could not read the current baggage rate on an official page.
export const ALLOWANCE_INR = 75000; // resident or tourist of Indian origin, arriving other than by land (CBIC CCO FAQ 2026, Q2)
export function friendCarry(j, dest = 'IN') {
  const { rows } = comparable(j);
  const pick = cheapest(rows.filter((it) => it.cond === 'new' && it.row.offer.country && it.row.offer.country !== dest && SAFE_SELLERS.has(it.row.offer.sellerType) && it.row.trust?.verdict !== 'avoid'));
  if (!pick) return null;
  const goods = pick.row.landed.lines?.find((l) => l.key === 'goods')?.amount;
  if (!Number.isFinite(goods) || goods <= 0) return null;
  return { row: pick.row, goods: round(goods), withinAllowance: goods <= ALLOWANCE_INR, excess: round(Math.max(0, goods - ALLOWANCE_INR)), courierTotal: pick.row.landed.total };
}

// "How to order this": steps for one import option. Only what we can state; anything else is labelled unverified.
export function orderSteps(row, { category } = {}) {
  const o = row.offer || {}, apple = /\b(iphone|apple)\b/i.test(o.title || ''), phone = apple || category === 'phone' || /\b(galaxy|pixel|phone|smartphone)\b/i.test(o.title || '');
  const s = [];
  s.push(o.shipsToDest === true ? `Open the listing and confirm ${o.retailerName || 'the seller'} still ships to India at checkout, with the shipping price shown.` : `We could not confirm ${o.retailerName || 'this seller'} ships to India. Check the checkout page. If it does not, a friend there or a parcel forwarder you choose can receive it (see "Forwarder or friend" below).`);
  s.push('Pay in the seller\'s currency on the seller\'s own site. Your card may add a foreign transaction fee that is not in our total.');
  s.push('Courier route (DHL, FedEx, UPS, Aramex and similar): the authorised courier files the customs entry for you and collects duty and IGST, usually before delivery. It also charges handling or service fees that vary by courier (CBIC CCO FAQ 2026); we do not know the amount, so ask before you order.');
  s.push('Postal route (India Post): customs assesses the parcel and the duty is usually collected on delivery. Unverified: ask India Post about fees and timing.');
  s.push('The invoice must show the real price you paid, the seller, and what the item is. Keep it, your payment receipt and the tracking number: customs value is based on them. Couriers also ask for ID (KYC).');
  if (o.condition && o.condition !== 'new') s.push(`This is a ${o.condition} unit. Ask the seller for the grade and any warranty in writing before you pay.`);
  s.push('Warranty: an imported unit may not be serviced in India. Check the brand\'s warranty terms for the country you buy in.');
  s.push('Electronics with a radio (phones, earbuds, watches) may need Indian compliance approvals. Unverified: ask the courier before ordering.');
  if (apple) {
    s.push(`iPhone: Apple says it may restrict iPhone warranty service to the country where Apple or its authorised distributors sold it (Apple warranty terms, read ${READ_ON}).`);
    s.push('iPhone, unverified: recent US models are reported to have no physical SIM slot (eSIM only). Check Apple\'s tech specs for the exact model, that your Indian carrier supports eSIM, and that its 5G and LTE bands match Indian networks.');
  } else if (phone) s.push('Phone, unverified: check the brand\'s warranty terms for the country you buy in, whether the model takes a physical SIM or only eSIM, and that its 5G and LTE bands match Indian networks.');
  return s;
}

// The legal levers, each with its source and whether we read it on an official page.
export const LEVERS = [
  { id: 'cheapest', title: 'Buy the cheapest trusted landed offer, new or refurbished', verified: true, source: 'This page: prices from the search, duty and IGST added',
    text: 'The comparison above already counts duty and IGST. A refurbished unit from an authorised seller is often the biggest legal saving, but it is not the same product: check the grade and warranty.' },
  { id: 'india', title: 'Buy in India when India is cheaper', verified: true, source: 'This page',
    text: 'With 11% duty and then 18% IGST, a courier import costs about 31% more than its foreign price before shipping and courier fees. Indian prices already include GST, so the gap is often smaller than it looks. When the numbers above show India is cheaper, buy here: local warranty, easier returns, no customs.' },
  { id: 'courier', title: 'How courier duty is worked out for personal imports', verified: true, source: SRC.cco, source2: SRC.chennai,
    text: 'Goods for personal use sent by courier or post go under heading 9804. From 1 April 2026 the rate is 10% basic duty plus a 10% social welfare surcharge on that duty (11% in all), then 18% IGST on value plus duty. The same rates apply to gifts from abroad. The courier adds its own handling fee.' },
  { id: 'baggage', title: 'A friend or relative who is really travelling', verified: true, source: SRC.traveller, source2: SRC.cco,
    text: 'Under the Baggage Rules, 2026 (in force from 2 February 2026), a resident or tourist of Indian origin arriving other than by land may bring new articles worth up to Rs 75,000 duty free (Rs 25,000 for a tourist of foreign origin). One passenger cannot pool allowances with another. A passenger aged 18 or over is allowed one new laptop or notepad duty free (whether that is on top of the Rs 75,000 is not stated in the FAQ we read: check). Televisions are excluded. Goods must be bona fide baggage, not commercial quantities. Duty is charged on the value above the allowance, which must be declared (electronically on ICEGATE or the Atithi app, up to three days before arrival) and duty paid.' },
  { id: 'excess', title: 'Duty on baggage above the allowance', verified: false, source: SRC.cco,
    text: 'We could not read the current baggage duty rate on an official page (it is set by Notification 26/2016-Customs as amended by 04/2026-Customs). Check the current rate before you count on a saving.' },
  { id: 'uae', title: 'UAE tourist VAT refund', verified: true, source: SRC.uaeRefund,
    text: 'A visitor aged 18 or over who buys in a shop that is part of the Tax Refund for Tourists scheme can claim back 85% of the 5% VAT, less AED 4.80 per tax-free tag, on a minimum spend of AED 250. Validate it when leaving (airport, seaport or land border) within 90 days of purchase, with the goods, invoice and tags. The goods must be in the traveller\'s possession when they leave, so it applies to someone shopping in person.' },
  { id: 'export-vat', title: 'UK and EU shops removing VAT for overseas delivery', verified: false, source: 'Seller policy',
    text: 'Many UK and EU shops remove their VAT when they ship outside their country. It is the seller\'s policy, so confirm the price at checkout. Not verified by us.' },
  { id: 'forwarder', title: 'Forwarder or friend in the country', verified: false, source: 'General guidance, no official source',
    text: 'When a shop will not ship to India, a parcel forwarder or a friend there can receive it and send it on. Treat it only as a logistics choice: the parcel is declared at the real price you paid and duty is paid as normal. Risks: extra shipping and forwarder fees, no shop returns from India, and the warranty problem above.' },
  { id: 'timing', title: 'Timing: sales, trade-in and card offers', verified: false, source: 'General guidance, no figures',
    text: 'Indian sale seasons, exchange or trade-in deals and bank card discounts can lower the Indian price below any import. They change often, so check them on the day. We do not invent their value.' },
];

// One honest paragraph for the friend route, built from the numbers.
export function friendText(f) {
  if (!f) return null;
  const tax = f.row.offer.country === 'US' ? ' US shop prices usually leave out state sales tax, which is added at the till and is not in this figure (unverified).' : '';
  const head = 'If a friend or relative who is travelling anyway buys it in person and carries it in their own baggage';
  if (f.withinAllowance) return `${head}, the shop price fits inside their Rs 75,000 duty-free allowance, so there is no duty as long as all the new articles they bring stay within that allowance. The saving is the duty and IGST, not the price itself, and it only works within one passenger's allowance.${tax}`;
  return `${head}, the first Rs 75,000 is covered by their allowance and the rest (about Rs ${Math.round(f.excess).toLocaleString('en-IN')}) must be declared and taxed at the baggage rate, which we could not verify. Allowances cannot be pooled between passengers.${tax}`;
}
