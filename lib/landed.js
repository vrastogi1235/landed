import { convert } from './fx.js';

// ROUGH defaults for general consumer goods. Real duty depends on the HS code and the day. Edit for your categories.
export const REGIONS = {
  IN: { name: 'India', currency: 'INR', duty: 0.2, tax: 0.18, taxName: 'IGST' },
  US: { name: 'United States', currency: 'USD', duty: 0.05, tax: 0, taxName: 'sales tax (varies by state, not added)' },
  GB: { name: 'United Kingdom', currency: 'GBP', duty: 0.04, tax: 0.2, taxName: 'VAT' },
  DE: { name: 'Germany', currency: 'EUR', duty: 0.04, tax: 0.19, taxName: 'VAT' },
  AE: { name: 'UAE', currency: 'AED', duty: 0.05, tax: 0.05, taxName: 'VAT' },
};

const r2 = (n) => Math.round(n * 100) / 100;

// Total landed cost in the buyer's currency. Duty and tax are estimates and say so.
export function landedCost(offer, dest, rates, { fxFeePct = 0 } = {}) {
  const R = REGIONS[dest];
  if (!R) throw new Error('Unsupported destination ' + dest);
  const imported = offer.country !== dest;
  const goods = convert(offer.price, offer.currency, R.currency, rates);
  const ship = convert(offer.shipping || 0, offer.currency, R.currency, rates);
  const covered = imported && offer.dutiesIncluded; // seller says duties are prepaid; we cannot check
  const chargeable = imported && !covered;
  const duty = chargeable ? (goods + ship) * R.duty : 0;
  const tax = chargeable ? (goods + ship + duty) * R.tax : 0;
  const fxFee = imported ? ((goods + ship) * fxFeePct) / 100 : 0;
  const lines = [
    { key: 'goods', label: 'Item price', amount: r2(goods), estimated: false },
    { key: 'shipping', label: 'Shipping', amount: r2(ship), estimated: false, ...(offer.shippingKnown === false ? { note: 'Not stated by the seller, so NOT included. Check before you buy.' } : {}) },
  ];
  if (imported) {
    lines.push({ key: 'duty', label: 'Import duty', amount: r2(duty), estimated: true,
      note: covered ? 'Seller says duties are prepaid. We cannot check that.' : `Rough ${R.duty * 100}% rate, check customs${offer.category === 'phone' ? '. Phones are often charged differently: confirm the current rate' : ''}` });
    lines.push({ key: 'tax', label: R.taxName, amount: r2(tax), estimated: true,
      note: covered ? 'Seller says taxes are prepaid. We cannot check that.' : `Rough ${R.tax * 100}% on goods, shipping and duty` });
    if (fxFeePct) lines.push({ key: 'fxfee', label: 'Card foreign-transaction fee', amount: r2(fxFee), estimated: true, note: `${fxFeePct}% you entered` });
  } else {
    lines.push({ key: 'tax', label: R.taxName, amount: 0, estimated: false, note: 'Domestic: tax already inside the listed price' });
  }
  const total = r2(lines.reduce((s, l) => s + l.amount, 0));
  return { currency: R.currency, imported, lines, total, hasEstimates: lines.some((l) => l.estimated && l.amount > 0), incomplete: offer.shippingKnown === false };
}
