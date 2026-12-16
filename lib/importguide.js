// "Import to India" helper: what it costs to bring an item from the US, Dubai (UAE), China, the UK or Germany, and what the steps are.
// Landed only ESTIMATES and explains. It does not buy, ship, forward or clear goods for anyone, and the page says so.
import { landedCost, CATEGORY_LABELS } from './landed.js';
import { convert } from './fx.js';
// The verdict, per-country and "how to order" helpers live in public/ so the page can load them; tests import them from here.
export * from '../public/import-model.js';

export const ORIGINS = {
  US: { name: 'United States', cur: 'USD', how: 'Many US shops do not ship to India at all. Check "ships to India" on the listing before you pay. US customs does not charge you for exporting.' },
  AE: { name: 'Dubai / UAE', cur: 'AED', how: 'UAE shops often ship to India by courier. Prices are usually shown with 5% UAE VAT, which some shops refund to overseas buyers: ask the seller, because it is their policy.' },
  CN: { name: 'China', cur: 'USD', how: 'Chinese marketplaces ship by post or courier. Branded goods sold far below normal price are often fakes. The item may not carry the brand\'s Indian warranty.' },
  GB: { name: 'United Kingdom', cur: 'GBP', how: 'UK shops that ship abroad usually remove UK VAT for overseas buyers at checkout. Confirm on the checkout page.' },
  DE: { name: 'Germany / EU', cur: 'EUR', how: 'EU shops usually remove local VAT for non-EU buyers at checkout. Confirm on the checkout page.' },
};

const STEPS = [
  'Check the seller ships to India and quotes shipping in the checkout. A listing that hides shipping is not a price.',
  'Pay the seller in their currency. Your card may add a foreign-transaction fee that Landed cannot see.',
  'A courier (DHL, FedEx, UPS and similar) normally files the customs entry for you. They collect duty and IGST from you, often before delivery or at the door, and may charge a handling fee on top.',
  'Keep the seller\'s invoice. Customs value is based on it, and an invoice that does not match the real price can hold the parcel.',
  'Be ready to show ID. Couriers often ask for identity details for customs. Ask the carrier what they need.',
  'Electronics with a radio, such as phones, earbuds and watches, may need Indian compliance approvals. Ask the seller and the courier before ordering.',
];

const NOT_DOING = 'Landed does not buy, ship, forward or clear goods for anyone. It shows what an import should cost so you can compare it with buying in India. To bring something in, order directly from the seller, or use a parcel forwarder or courier of your own choosing and check their fees.';

export function importQuote({ price, currency, shipping = 0, origin, category, title = '' }, rates, { fxFeePct = 0 } = {}) {
  const o = ORIGINS[origin];
  if (!o) throw Object.assign(new Error('Pick where it ships from: US, AE, CN, GB or DE'), { status: 400 });
  const p = Number(price), s = Number(shipping || 0);
  if (!Number.isFinite(p) || p <= 0 || p > 1e9) throw Object.assign(new Error('Enter the item price'), { status: 400 });
  if (!Number.isFinite(s) || s < 0 || s > 1e9) throw Object.assign(new Error('Shipping must be zero or more'), { status: 400 });
  const cur = String(currency || o.cur).toUpperCase();
  if (!/^[A-Z]{3}$/.test(cur) || !(cur in (rates?.rates || {}))) throw Object.assign(new Error(`No exchange rate for ${cur}. Use USD, EUR, GBP, AED or INR.`), { status: 400 });
  if (category && !(category in CATEGORY_LABELS)) throw Object.assign(new Error('Unknown category'), { status: 400 });
  const offer = { price: p, currency: cur, shipping: s, country: origin, shippingKnown: s > 0, ...(category ? { category } : {}), title: String(title).slice(0, 200) };
  const map = rates.rates; // the flat { USD: 1, INR: 85, ... } table the landed-cost code expects
  const imp = landedCost(offer, 'IN', map, { fxFeePct });
  const goodsInr = convert(p, cur, 'INR', map);
  const extra = Math.round((imp.total - goodsInr) * 100) / 100;
  return {
    origin: { code: origin, name: o.name, note: o.how },
    landed: imp, extraOverItem: extra, extraPercent: Math.round((extra / goodsInr) * 1000) / 10,
    ratesDate: rates.date, ratesLive: !!rates.live,
    steps: STEPS, weDoItForYou: false, weDoItNote: NOT_DOING,
    disclaimer: 'An estimate from rough duty rates, not a customs ruling. Real duty depends on the exact tariff code and what the courier charges. Several rates here are marked unverified in the lines above.',
  };
}
