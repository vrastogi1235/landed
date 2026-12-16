import { convert } from './fx.js';
import { detectCategory } from './specialists.js';

// Duty and tax ESTIMATES per destination and product category. Real duty depends on the exact HS code, the origin and the day.
// Every figure carries its source, the date it was read and whether it was confirmed from an official page (see docs/DUTY-SOURCES.md).
// Not included anywhere: brokerage or carrier handling fees, US state and local sales tax, anti-dumping or origin-specific extra duties.
const ASOF = '2026-12-16';
const SRC = {
  ukPhone: 'https://www.trade-tariff.service.gov.uk/commodities/8517130000',
  ukShoe: 'https://www.trade-tariff.service.gov.uk/commodities/6404110000',
  ukTv: 'https://www.trade-tariff.service.gov.uk/commodities/8528722000',
  ukLow: 'https://www.gov.uk/goods-sent-from-abroad/tax-and-duty',
  ukTariff: 'https://www.trade-tariff.service.gov.uk/find_commodity',
  euLow: 'https://taxation-customs.ec.europa.eu/news/guidance-and-legal-text-temporary-flat-fee-low-value-imports-which-will-apply-until-1-july-2028-2026-06-08_en',
  euTaric: 'https://ec.europa.eu/taxation_customs/dds2/taric/taric_consultation.jsp',
  deVat: 'https://www.zoll.de/',
  usDeMin: 'https://www.cbp.gov/sites/default/files/2025-08/factsheet_suspension_of_duty-free_de_minimis_treatment.pdf',
  usHts: 'https://hts.usitc.gov/',
  inPersonal: 'https://chennaicustoms.gov.in/wp-content/uploads/2025/10/Faq.pdf',
  aeVat: 'https://mof.gov.ae/en/public-finance/tax/vat/',
};

export const CATEGORY_LABELS = { phone: 'smartphones', laptop: 'laptops and tablets', audio: 'audio devices', watch: 'watches', camera: 'cameras', console: 'game consoles', tv: 'TVs', sneakers: 'footwear', clothing: 'clothing', appliance: 'small appliances', general: 'general goods' };

// [duty, verified, source, basis]. Missing categories fall back to `general`.
const r = (duty, verified, source, basis) => ({ duty, verified, source, basis });
const DEST = {
  GB: { tax: 0.2, taxVerified: true, taxSource: SRC.ukPhone,
    deMinimis: { goodsUpTo: 135, flatDuty: 0, verified: true, source: SRC.ukLow, note: 'No customs duty on non-excise goods worth £135 or less; the seller normally charges 20% VAT at checkout' },
    rates: { general: r(0.04, false, SRC.ukTariff, 'typical UK tariff band'), phone: r(0, true, SRC.ukPhone, 'UK tariff 8517 13'), laptop: r(0, false, SRC.ukTariff, 'UK tariff 8471 30'),
      audio: r(0.02, false, SRC.ukTariff, 'UK tariff 8518 30'), watch: r(0.04, false, SRC.ukTariff, 'UK tariff 9102'), camera: r(0, false, SRC.ukTariff, 'UK tariff 8525 89'),
      console: r(0, false, SRC.ukTariff, 'UK tariff 9504 50'), tv: r(0.14, true, SRC.ukTv, 'UK tariff 8528 72'), sneakers: r(0.16, true, SRC.ukShoe, 'UK tariff 6404 11'),
      clothing: r(0.12, false, SRC.ukTariff, 'UK tariff ch. 61/62'), appliance: r(0.02, false, SRC.ukTariff, 'UK tariff 8509/8516') } },
  DE: { tax: 0.19, taxVerified: false, taxSource: SRC.deVat,
    deMinimis: { goodsUpTo: 150, flatDuty: 3, verified: true, source: SRC.euLow, note: 'EU flat €3 duty per item on parcels worth €150 or less (temporary rule, 1 Jul 2026 to 1 Jul 2028, one item assumed); VAT may be charged at checkout via IOSS' },
    rates: { general: r(0.04, false, SRC.euTaric, 'typical EU tariff'), phone: r(0, false, SRC.euTaric, 'EU tariff 8517 13'), laptop: r(0, false, SRC.euTaric, 'EU tariff 8471 30'),
      audio: r(0.02, false, SRC.euTaric, 'EU tariff 8518 30'), watch: r(0.045, false, SRC.euTaric, 'EU tariff 9102'), camera: r(0, false, SRC.euTaric, 'EU tariff 8525 89'),
      console: r(0, false, SRC.euTaric, 'EU tariff 9504 50'), tv: r(0.14, false, SRC.euTaric, 'EU tariff 8528 72'), sneakers: r(0.169, false, SRC.euTaric, 'EU tariff 6404 11'),
      clothing: r(0.12, false, SRC.euTaric, 'EU tariff ch. 61/62'), appliance: r(0.027, false, SRC.euTaric, 'EU tariff 8509/8516') } },
  US: { tax: 0, taxVerified: false, taxSource: null, deMinimis: null,
    rates: { general: r(0.05, false, SRC.usHts, 'typical US MFN rate'), phone: r(0, false, SRC.usHts, 'HTS 8517.13'), laptop: r(0, false, SRC.usHts, 'HTS 8471.30'),
      audio: r(0.049, false, SRC.usHts, 'HTS 8518.30'), watch: r(0.064, false, SRC.usHts, 'HTS 9102, conservative'), camera: r(0, false, SRC.usHts, 'HTS 8525.89'),
      console: r(0, false, SRC.usHts, 'HTS 9504.50'), tv: r(0.05, false, SRC.usHts, 'HTS 8528.72'), sneakers: r(0.2, false, SRC.usHts, 'HTS 6404.11'),
      clothing: r(0.165, false, SRC.usHts, 'HTS ch. 61/62'), appliance: r(0.034, false, SRC.usHts, 'HTS 8509/8516') } },
  // India: personal imports by post or courier are assessed under heading 9804 whatever the product: 10% basic duty + 10% social welfare surcharge on it, then 18% IGST.
  IN: { tax: 0.18, taxVerified: true, taxSource: SRC.inPersonal, deMinimis: null,
    rates: { general: r(0.11, true, SRC.inPersonal, 'personal import, heading 9804: 10% basic duty plus 10% surcharge on it') } },
  AE: { tax: 0.05, taxVerified: false, taxSource: SRC.aeVat, deMinimis: null,
    rates: { general: r(0.05, false, SRC.aeVat, 'GCC common 5% duty on CIF value') } },
};

export const REGIONS = {
  IN: { name: 'India', currency: 'INR', taxName: 'IGST' },
  US: { name: 'United States', currency: 'USD', taxName: 'sales tax (varies by state, not added)', dutyOnShipping: false }, // US customs value excludes international freight
  GB: { name: 'United Kingdom', currency: 'GBP', taxName: 'VAT' },
  DE: { name: 'Germany', currency: 'EUR', taxName: 'VAT' },
  AE: { name: 'UAE', currency: 'AED', taxName: 'VAT' },
};
// One row per destination and category: { duty, tax, deMinimis, source, asOf, verified, taxSource, taxVerified, basis }.
export const DUTY_TABLE = {};
for (const [d, D] of Object.entries(DEST)) {
  DUTY_TABLE[d] = Object.fromEntries(Object.keys(CATEGORY_LABELS).map((c) => {
    const x = D.rates[c] || D.rates.general;
    return [c, { duty: x.duty, tax: D.tax, deMinimis: D.deMinimis, source: x.source, asOf: ASOF, verified: x.verified, taxSource: D.taxSource, taxVerified: D.taxVerified, basis: x.basis }];
  }));
  Object.assign(REGIONS[d], { duty: DUTY_TABLE[d].general.duty, tax: D.tax, deMinimis: D.deMinimis, source: DUTY_TABLE[d].general.source, asOf: ASOF, verified: DUTY_TABLE[d].general.verified });
}

const EXTRA = [['laptop', /\b(ipad|tablet|galaxy tab)\b/i], ['clothing', /\b(t-?shirt|shirt|hoodie|jacket|jeans|dress|sweater|trousers|shorts)\b/i],
  ['appliance', /\b(blender|kettle|toaster|hair ?dryer|air fryer|vacuum|coffee maker|mixer|trimmer|shaver|iron)\b/i]];
// shortcut: keyword guess, so a smartwatch counts as a watch and a Nike T-shirt as footwear; upgrade by passing offer.category from a real classifier.
export function dutyCategory(offer) {
  if (CATEGORY_LABELS[offer.category]) return offer.category;
  const t = String(offer.title || '');
  const c = detectCategory(t, offer.category);
  if (CATEGORY_LABELS[c] && c !== 'general') return c;
  return EXTRA.find(([, re]) => re.test(t))?.[0] || 'general';
}

const r2 = (n) => Math.round(n * 100) / 100;
const pct = (x) => `${+(x * 100).toFixed(2)}%`;
const check = `checked ${ASOF}, verify at customs`;

// Total landed cost in the buyer's currency. Duty and tax are estimates and say so.
export function landedCost(offer, dest, rates, { fxFeePct = 0 } = {}) {
  const R = REGIONS[dest];
  if (!R) throw new Error('Unsupported destination ' + dest);
  const imported = offer.country !== dest;
  const goods = convert(offer.price, offer.currency, R.currency, rates);
  const ship = convert(offer.shipping || 0, offer.currency, R.currency, rates);
  const covered = imported && offer.dutiesIncluded; // seller says duties are prepaid; we cannot check
  const chargeable = imported && !covered;
  const cat = dutyCategory(offer);
  const E = DUTY_TABLE[dest][cat];
  const low = E.deMinimis && r2(goods) <= E.deMinimis.goodsUpTo; // threshold is on the goods value, not shipping
  const duty = !chargeable ? 0 : low ? E.deMinimis.flatDuty : (goods + (R.dutyOnShipping === false ? 0 : ship)) * E.duty;
  const tax = chargeable ? (goods + ship + duty) * E.tax : 0;
  const fxFee = imported ? ((goods + ship) * fxFeePct) / 100 : 0;
  const lines = [
    { key: 'goods', label: 'Item price', amount: r2(goods), estimated: false },
    { key: 'shipping', label: 'Shipping', amount: r2(ship), estimated: false, ...(offer.shippingKnown === false ? { note: 'Not stated by the seller, so NOT included. Check before you buy.' } : {}) },
  ];
  if (imported) {
    const dutyNote = low ? `${E.deMinimis.note}, ${check}`
      : `${E.verified ? 'Rough' : 'Unverified estimate:'} ${pct(E.duty)} basic duty for ${CATEGORY_LABELS[cat]} (${E.basis}), ${check}${dest === 'US' ? '. Extra US tariffs may apply depending on where it was made' : ''}`;
    const taxNote = E.tax === 0 ? 'US sales tax depends on your state and is not added'
      : `${E.taxVerified ? 'Rough' : 'Unverified estimate:'} ${pct(E.tax)} ${R.taxName} on goods, shipping and duty, ${check}`;
    lines.push({ key: 'duty', label: 'Import duty', amount: r2(duty), estimated: true, note: covered ? 'Seller says duties are prepaid. We cannot check that.' : dutyNote });
    lines.push({ key: 'tax', label: R.taxName, amount: r2(tax), estimated: true, note: covered ? 'Seller says taxes are prepaid. We cannot check that.' : taxNote });
    if (fxFeePct) lines.push({ key: 'fxfee', label: 'Card foreign-transaction fee', amount: r2(fxFee), estimated: true, note: `${fxFeePct}% you entered` });
  } else {
    lines.push({ key: 'tax', label: R.taxName, amount: 0, estimated: false, note: 'Domestic: tax already inside the listed price' });
  }
  const total = r2(lines.reduce((s, l) => s + l.amount, 0));
  return { currency: R.currency, imported, lines, total, hasEstimates: lines.some((l) => l.estimated && l.amount > 0), incomplete: offer.shippingKnown === false };
}
