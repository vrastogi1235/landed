// "Buy in India or import it?" One answer for the whole question: cost to the door by each legal route, what happens to
// the warranty, the customs traps people fall into, and a plain recommendation. Stateless and free to run (no price search).
// Numbers come from lib/importguide.js (sourced duty) and the visitor's own prices. Facts come from data/warranty-facts.json.
import { readFileSync } from 'node:fs';
import { importQuote, ORIGINS, ALLOWANCE_INR } from './importguide.js';
import { convert } from './fx.js';
import { CATEGORY_LABELS } from './landed.js';

export const FACTS = JSON.parse(readFileSync(new URL('../data/warranty-facts.json', import.meta.url), 'utf8'));
// Our own rule of thumb, shown as such: below this saving, losing the Indian warranty is not worth it.
export const WARRANTY_RISK_MIN_SAVING_PCT = 15;
const r0 = (n) => Math.round(n);

export function warrantyFor(brand, category) {
  const key = String(brand || '').toLowerCase().replace(/[^a-z]/g, '');
  const f = FACTS.brands[key];
  const unknown = { status: 'unknown', text: `We have not read ${brand ? `${String(brand).slice(0, 40)}'s` : 'the brand\'s'} warranty terms for products bought abroad. Check the brand's India warranty page, or call its India support with the model number, before you import.` };
  if (!f) return unknown;
  if (category && !f.appliesTo.includes(category)) return { ...unknown, text: `What we have read from ${f.name} covers ${f.appliesTo.map((c) => CATEGORY_LABELS[c] || c).join(', ')} only. For this kind of product, check ${f.name}'s India warranty page before you import.` };
  return { status: f.abroadInIndia, brand: f.name, text: f.fact, level: f.level, levelText: FACTS.levels[f.level], source: f.source, sourceNote: f.sourceNote, read: f.read };
}

export function decide(b, rates) {
  const origin = String(b.origin || '').toUpperCase();
  if (!ORIGINS[origin]) throw Object.assign(new Error('Pick where it is sold: US, AE, CN, GB or DE'), { status: 400 });
  const category = b.category && b.category in CATEGORY_LABELS ? b.category : undefined;
  const q = importQuote({ price: b.price, currency: b.currency || ORIGINS[origin].cur, shipping: b.shipping || 0, origin, category, title: b.title || '' }, rates, { fxFeePct: Math.min(10, Math.max(0, Number(b.fxFeePct) || 0)) });
  const map = rates.rates, fee = 1 + Math.min(10, Math.max(0, Number(b.fxFeePct) || 0)) / 100;
  const goodsInr = convert(Number(b.price), String(b.currency || ORIGINS[origin].cur).toUpperCase(), 'INR', map) * fee;
  const india = Number(b.indiaPrice);
  if (b.indiaPrice != null && b.indiaPrice !== '' && !(india > 0 && india < 1e9)) throw Object.assign(new Error('The India price must be a number above 0'), { status: 400 });

  const routes = [];
  if (india > 0) routes.push({ id: 'india', label: 'Buy in India', total: r0(india), known: true, note: 'The price you entered from an Indian shop. Bought from an authorised seller, it carries the brand\'s Indian warranty.' });
  routes.push({ id: 'courier', label: `Order from ${ORIGINS[origin].name}, delivered by courier`, total: r0(q.landed.total), known: true, note: `Item, shipping, duty and IGST. Plus a courier clearance fee we cannot quote.`, lines: q.landed.lines });
  if (origin !== 'CN') {
    const within = goodsInr <= ALLOWANCE_INR;
    routes.push({ id: 'carry', label: 'A friend or relative who is really travelling brings it', total: within ? r0(goodsInr) : null, known: within,
      note: within ? `Within the Rs ${ALLOWANCE_INR.toLocaleString('en-IN')} free baggage allowance, if it is their only dutiable goods and is for personal use (CBIC traveller guide). It must be declared if asked.`
        : `Above the Rs ${ALLOWANCE_INR.toLocaleString('en-IN')} free baggage allowance, so duty is due on the excess. We have not read the current baggage duty rate, so no total is shown.` });
  }
  routes.push({ id: 'forwarder', label: 'Use a parcel forwarder', total: null, known: false, note: 'Like the courier route, plus the forwarder\'s own fees. Compare forwarders on the Ship to me page.', href: '/ship-to-me.html' });

  const warranty = warrantyFor(b.brand, category);
  const traps = [{ id: 'gift', title: 'Do not ask the seller to mark it as a gift', text: FACTS.customs.giftTrap.fact, sources: FACTS.customs.giftTrap.sources },
    { id: 'courier_fee', title: 'The courier will charge you before delivery', text: FACTS.customs.courierFee.fact }];
  if (category === 'phone') traps.push({ id: 'imei', title: 'Check the phone\'s IMEI', text: 'Before you pay a seller you do not know, check the IMEI with the government\'s Know Your Mobile service: SMS "KYM <15-digit IMEI>" to 14422.', sources: [{ label: 'Sanchar Saathi, Department of Telecommunications', href: 'https://sancharsaathi.gov.in/' }] });

  return { routes, warranty, traps, recommendation: recommend(routes, warranty), landed: q.landed, ratesDate: q.ratesDate, ratesLive: q.ratesLive, disclaimer: q.disclaimer, legalOnly: 'Every route assumes the true price is declared and the duty is paid.' };
}

export function recommend(routes, warranty) {
  const india = routes.find((r) => r.id === 'india');
  const abroad = routes.filter((r) => r.id !== 'india' && r.known && r.total > 0).sort((a, b) => a.total - b.total)[0];
  if (!india) return { verdict: 'need_india_price', text: 'Add the price in India to get a recommendation. Until then, the courier total above is what the import should cost.' };
  if (!abroad) return { verdict: 'india', text: 'Buy in India: we could not price a legal import route for this.' };
  const saving = india.total - abroad.total, pct = Math.round((saving / india.total) * 100);
  const fmt = (n) => 'Rs ' + Math.abs(n).toLocaleString('en-IN');
  if (saving <= 0) return { verdict: 'india', saving, pct, text: `Buy in India. The cheapest import route costs ${fmt(saving)} more, before the courier's own fee.` };
  const risky = warranty.status === 'may_refuse' || warranty.status === 'chargeable';
  if (risky && pct < WARRANTY_RISK_MIN_SAVING_PCT) return { verdict: 'india', saving, pct, text: `Buy in India. Importing saves about ${fmt(saving)} (${pct}%), but ${warranty.brand} ${warranty.status === 'chargeable' ? 'charges for repairs in India on products bought abroad' : 'may refuse warranty repairs in India'}. Our rule of thumb: below a ${WARRANTY_RISK_MIN_SAVING_PCT}% saving, that risk is not worth it.` };
  const how = abroad.id === 'carry' ? 'if someone you know is really travelling' : 'by courier';
  const warn = warranty.status === 'may_refuse' ? ` The catch: ${warranty.brand} may refuse warranty repairs in India.` : warranty.status === 'chargeable' ? ` The catch: ${warranty.brand} charges for repairs in India on products bought abroad.` : warranty.status === 'unknown' ? ' Check the warranty first: we do not know whether it is honoured in India.' : '';
  return { verdict: 'import', route: abroad.id, saving, pct, text: `Importing ${how} saves about ${fmt(saving)} (${pct}%), ${abroad.id === 'courier' ? 'before the courier\'s clearance fee' : 'if it is within their allowance and declared if asked'}.${warn}` };
}

export function decideHandlers({ json, bad, body, throttle, getRates }) {
  return {
    async decide(req, env) {
      if (req.method !== 'POST') throw bad('Method not allowed', 405);
      await throttle(req, env, 'decide', 60);
      return json(decide(await body(req), await getRates()));
    },
  };
}
