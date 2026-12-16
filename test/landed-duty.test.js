import test from 'node:test';
import assert from 'node:assert/strict';
import { landedCost, REGIONS, DUTY_TABLE, CATEGORY_LABELS, dutyCategory } from '../lib/landed.js';

const R = { USD: 1, INR: 100, EUR: 0.5, GBP: 0.5, AED: 4 }; // 1 USD = 100 INR = 0.5 EUR = 0.5 GBP = 4 AED
const off = (o) => ({ country: 'US', currency: 'USD', price: 100, shipping: 10, ...o });
const amt = (l, k) => l.lines.find((x) => x.key === k)?.amount;
const sum = (l) => Math.round(l.lines.reduce((s, x) => s + x.amount, 0) * 100) / 100;

// ---- India: personal imports under heading 9804, 10% duty + 10% surcharge on it (11%), then 18% IGST, same for every category
test('IN general: 11% duty on goods+shipping, 18% IGST on top', () => {
  const l = landedCost(off({}), 'IN', R); // 10000 + 1000, duty 1210, IGST 18% of 12210 = 2197.8
  assert.equal(amt(l, 'duty'), 1210); assert.equal(amt(l, 'tax'), 2197.8); assert.equal(l.total, 14407.8); assert.equal(l.currency, 'INR');
});
test('IN phone uses the same personal-import rate and names the category', () => {
  const l = landedCost(off({ category: 'phone' }), 'IN', R);
  assert.equal(l.total, 14407.8); assert.match(l.lines.find((x) => x.key === 'duty').note, /smartphones/);
});
test('IN sneakers: same 9804 rate', () => assert.equal(landedCost(off({ category: 'sneakers' }), 'IN', R).total, 14407.8));
test('IN has no low-value relief modelled: a tiny parcel still pays duty', () => {
  const l = landedCost(off({ price: 1, shipping: 0 }), 'IN', R); // 100, duty 11, IGST 18% of 111 = 19.98
  assert.equal(amt(l, 'duty'), 11); assert.equal(l.total, 130.98);
});

// ---- United Kingdom: £135 relief, category rates from the UK tariff
test('GB phone over £135: 0% duty, 20% VAT', () => {
  const l = landedCost(off({ price: 400, shipping: 20, category: 'phone' }), 'GB', R); // 200 + 10, VAT 42
  assert.equal(amt(l, 'duty'), 0); assert.equal(amt(l, 'tax'), 42); assert.equal(l.total, 252);
});
test('GB sneakers over £135: 16% duty then VAT on goods+ship+duty', () => {
  const l = landedCost(off({ price: 400, shipping: 20, category: 'sneakers' }), 'GB', R); // duty 33.6, VAT 48.72
  assert.equal(amt(l, 'duty'), 33.6); assert.equal(amt(l, 'tax'), 48.72); assert.equal(l.total, 292.32);
});
test('GB TV: 14% duty', () => {
  const l = landedCost(off({ price: 1000, shipping: 0, category: 'tv' }), 'GB', R); // 500, duty 70, VAT 114
  assert.equal(l.total, 684);
});
test('GB exactly £135: no duty, VAT still charged', () => {
  const l = landedCost(off({ price: 270, shipping: 0, category: 'sneakers' }), 'GB', R);
  assert.equal(amt(l, 'duty'), 0); assert.equal(amt(l, 'tax'), 27); assert.equal(l.total, 162);
  assert.match(l.lines.find((x) => x.key === 'duty').note, /£135/);
});
test('GB just over £135: full category duty applies', () => {
  const l = landedCost(off({ price: 270.02, shipping: 0, category: 'sneakers' }), 'GB', R); // 135.01, duty 21.60, VAT 31.32
  assert.equal(amt(l, 'duty'), 21.6); assert.equal(amt(l, 'tax'), 31.32); assert.equal(l.total, 187.93);
});
test('GB threshold looks at goods value only, not shipping', () => {
  const l = landedCost(off({ price: 260, shipping: 40, category: 'sneakers' }), 'GB', R); // 130 + 20, no duty, VAT 30
  assert.equal(amt(l, 'duty'), 0); assert.equal(l.total, 180);
});
test('GB unknown category over £135 falls back to 4% general', () => {
  const l = landedCost(off({ price: 400, shipping: 0, category: 'other', title: 'mystery box' }), 'GB', R); // 200, duty 8, VAT 41.6
  assert.equal(l.total, 249.6); assert.match(l.lines.find((x) => x.key === 'duty').note, /general goods/);
});

// ---- Germany: EU €3 flat duty per item up to €150, then category rates, 19% VAT
test('DE under €150: flat €3 duty, VAT 19% on goods+ship+duty', () => {
  const l = landedCost(off({ price: 200, shipping: 20 }), 'DE', R); // 100 + 10, duty 3, VAT 21.47
  assert.equal(amt(l, 'duty'), 3); assert.equal(amt(l, 'tax'), 21.47); assert.equal(l.total, 134.47);
  assert.match(l.lines.find((x) => x.key === 'duty').note, /€3/);
});
test('DE exactly €150 still takes the flat €3 even for a 0% phone', () => {
  assert.equal(amt(landedCost(off({ price: 300, shipping: 0, category: 'phone' }), 'DE', R), 'duty'), 3);
});
test('DE just over €150 phone: 0% duty, 19% VAT', () => {
  const l = landedCost(off({ price: 302, shipping: 0, category: 'phone' }), 'DE', R); // 151, VAT 28.69
  assert.equal(amt(l, 'duty'), 0); assert.equal(l.total, 179.69);
});
test('DE sneakers over €150: 16.9% duty', () => {
  const l = landedCost(off({ price: 400, shipping: 0, category: 'sneakers' }), 'DE', R); // 200, duty 33.8, VAT 44.42
  assert.equal(amt(l, 'duty'), 33.8); assert.equal(l.total, 278.22);
});
test('DE converts from GBP through the supplied rates', () => {
  const l = landedCost({ country: 'GB', currency: 'GBP', price: 400, shipping: 0, category: 'watch' }, 'DE', R); // 400 GBP = 400 EUR, duty 4.5% = 18, VAT 79.42
  assert.equal(amt(l, 'goods'), 400); assert.equal(amt(l, 'duty'), 18); assert.equal(l.total, 497.42);
});

// ---- United States: no de minimis, duty on goods only (customs value excludes international freight), sales tax not added
test('US general: 5% on goods only, no tax added', () => {
  const l = landedCost({ country: 'GB', currency: 'GBP', price: 100, shipping: 10 }, 'US', R); // 200 + 20, duty 10
  assert.equal(amt(l, 'duty'), 10); assert.equal(amt(l, 'tax'), 0); assert.equal(l.total, 230);
});
test('US audio: 4.9%', () => assert.equal(landedCost({ country: 'GB', currency: 'GBP', price: 100, shipping: 10, category: 'audio' }, 'US', R).total, 229.8));
test('US has no de minimis: a $10 parcel still pays duty', () => {
  assert.equal(amt(landedCost({ country: 'GB', currency: 'GBP', price: 5, shipping: 0 }, 'US', R), 'duty'), 0.5);
});
test('US notes warn about origin tariffs and unadded sales tax', () => {
  const l = landedCost({ country: 'DE', currency: 'EUR', price: 100, shipping: 0 }, 'US', R);
  assert.match(l.lines.find((x) => x.key === 'duty').note, /Extra US tariffs/); assert.match(l.lines.find((x) => x.key === 'tax').note, /not added/);
});

// ---- UAE: 5% + 5%, labelled unverified
test('AE: 5% duty on CIF then 5% VAT', () => {
  const l = landedCost(off({}), 'AE', R); // 400 + 40, duty 22, VAT 23.1
  assert.equal(amt(l, 'duty'), 22); assert.equal(amt(l, 'tax'), 23.1); assert.equal(l.total, 485.1);
});
test('AE rates are marked unverified in the table and the note', () => {
  assert.equal(DUTY_TABLE.AE.general.verified, false);
  assert.match(landedCost(off({}), 'AE', R).lines.find((x) => x.key === 'duty').note, /Unverified estimate/);
});

// ---- domestic, prepaid, fees
for (const d of ['IN', 'US', 'GB', 'DE', 'AE']) {
  test(`domestic ${d}: no duty line, tax inside the price`, () => {
    const l = landedCost({ country: d, currency: REGIONS[d].currency, price: 1000, shipping: 0, category: 'sneakers' }, d, R);
    assert.equal(l.imported, false); assert.equal(l.total, 1000); assert.ok(!l.lines.some((x) => x.key === 'duty'));
    assert.match(l.lines.find((x) => x.key === 'tax').note, /Domestic/);
  });
}
test('dutiesIncluded: nothing added, notes say we cannot check', () => {
  const l = landedCost(off({ price: 400, shipping: 20, category: 'sneakers', dutiesIncluded: true }), 'GB', R);
  assert.equal(l.total, 210); assert.match(l.lines.find((x) => x.key === 'duty').note, /cannot check/); assert.match(l.lines.find((x) => x.key === 'tax').note, /cannot check/);
});
test('dutiesIncluded under the EU low-value rule adds no flat €3', () => assert.equal(landedCost(off({ price: 200, shipping: 0, dutiesIncluded: true }), 'DE', R).total, 100));
test('card fee is on goods+shipping only', () => assert.equal(amt(landedCost(off({}), 'GB', R, { fxFeePct: 2 }), 'fxfee'), 1.1));
test('unsupported destination throws', () => assert.throws(() => landedCost(off({}), 'JP', R)));

// ---- category inference
test('category comes from the title when not given', () => {
  assert.equal(dutyCategory({ title: 'Apple iPad Air 11' }), 'laptop');
  assert.equal(dutyCategory({ title: 'Nike Air Max 90' }), 'sneakers');
  assert.equal(dutyCategory({ title: 'Cotton hoodie grey' }), 'clothing');
  assert.equal(dutyCategory({ title: 'Philips air fryer XL' }), 'appliance');
  assert.equal(dutyCategory({ title: 'Sony WH-1000XM5' }), 'audio');
  assert.equal(dutyCategory({ title: 'Sony PS5 Slim' }), 'console');
});
test('explicit category wins; unknown or missing falls back to general', () => {
  assert.equal(dutyCategory({ category: 'tv', title: 'Nike Air Max' }), 'tv');
  assert.equal(dutyCategory({ category: 'other' }), 'general');
  assert.equal(dutyCategory({}), 'general');
});
test('inferred category changes the duty: TV title into GB uses 14%', () => {
  assert.equal(amt(landedCost(off({ price: 1000, shipping: 0, title: 'LG 55 inch OLED TV' }), 'GB', R), 'duty'), 70);
});

// ---- rounding and honesty
test('each line is rounded to 2 decimals and total is the sum of rounded lines', () => {
  const l = landedCost(off({ price: 33.33, shipping: 0 }), 'IN', R); // 3333, duty 366.63, IGST 665.93
  assert.equal(amt(l, 'duty'), 366.63); assert.equal(amt(l, 'tax'), 665.93); assert.equal(l.total, 4365.56); assert.equal(l.total, sum(l));
});
test('total equals the sum of rounded lines across awkward prices', () => {
  for (const d of ['IN', 'US', 'GB', 'DE', 'AE']) for (const p of [0.07, 19.99, 133.33, 777.77]) {
    const l = landedCost(off({ price: p, shipping: 3.33, category: 'watch' }), d, R, { fxFeePct: 1.7 });
    assert.equal(l.total, sum(l)); for (const x of l.lines) assert.equal(x.amount, Math.round(x.amount * 100) / 100);
  }
});
test('every estimated line carries a note, for every destination and category', () => {
  for (const d of Object.keys(REGIONS)) for (const c of Object.keys(CATEGORY_LABELS)) {
    const l = landedCost(off({ country: d === 'US' ? 'GB' : 'US', price: 1000, category: c }), d, R, { fxFeePct: 1 });
    for (const x of l.lines.filter((y) => y.estimated)) assert.ok(x.note && x.note.length > 10, `${d} ${c} ${x.key}`);
    assert.match(l.lines.find((x) => x.key === 'duty').note, /verify at customs|de minimis|£135|€3/);
  }
});
test('every table entry has duty, tax, source, asOf and a boolean verified', () => {
  for (const d of Object.keys(DUTY_TABLE)) for (const [c, e] of Object.entries(DUTY_TABLE[d])) {
    assert.equal(typeof e.duty, 'number', `${d} ${c}`); assert.equal(typeof e.tax, 'number');
    assert.match(e.source, /^https:\/\//); assert.match(e.asOf, /^\d{4}-\d{2}-\d{2}$/); assert.equal(typeof e.verified, 'boolean');
  }
});
test('REGIONS keeps its old fields', () => {
  for (const d of ['IN', 'US', 'GB', 'DE', 'AE']) for (const k of ['name', 'currency', 'duty', 'tax', 'taxName']) assert.ok(k in REGIONS[d], `${d}.${k}`);
});
test('verified rows say Rough, unverified rows say Unverified', () => {
  assert.match(landedCost(off({ price: 400, category: 'sneakers' }), 'GB', R).lines.find((x) => x.key === 'duty').note, /^Rough 16%/);
  assert.match(landedCost(off({ price: 400, category: 'audio' }), 'GB', R).lines.find((x) => x.key === 'duty').note, /^Unverified estimate: 2%/);
});
