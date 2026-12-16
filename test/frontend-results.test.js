import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sectionsOf, viewSections, sortItems, facets, statusOf, isDefaultView, DEFAULT_VIEW } from '../public/results-model.js';

const row = (id, total, country, o = {}, t = {}) => ({ offer: { id, country, shipsToDest: true, ...o }, landed: { total }, trust: { score: 80, verdict: 'trusted', ...t } });
const j = {
  dest: 'IN',
  winner: row('w', 100, 'IN'), others: [row('a', 120, 'US', {}, { score: 90 }), row('b', 110, 'IN', {}, { score: 70 })],
  held: [row('h1', 90, 'US', { shipsToDest: null }, { verdict: 'caution' }), row('h2', 95, 'IN', {}, { verdict: 'unverified' }), row('h3', 80, 'IN', {}, { verdict: 'avoid' })],
  alt: { refurbished: { winner: row('r1', 60, 'IN'), others: [], held: [] }, used: { winner: null, others: [], held: [row('u1', 40, 'GB', { shipsToDest: true }, { verdict: 'unverified' })] } },
};

test('statuses tell trusted, unverified, unconfirmed imports and held-back offers apart', () => {
  assert.deepEqual(sectionsOf(j)[0].items.map((i) => i.status), ['trusted', 'trusted', 'trusted', 'noship', 'unverified', 'held']);
  assert.equal(statusOf(row('x', 1, 'US', { shipsToDest: true }, { verdict: 'caution' }), false, 'IN'), 'caution');
});

test('refurbished and used stock stays in its own section', () => {
  assert.deepEqual(sectionsOf(j).map((s) => s.cond), ['new', 'refurbished', 'used']);
});

test('the default view is trusted first, cheapest first, and hides nothing', () => {
  const v = viewSections(sectionsOf(j), DEFAULT_VIEW);
  assert.ok(isDefaultView(DEFAULT_VIEW));
  assert.deepEqual(v[0].items.map((i) => i.row.offer.id), ['w', 'b', 'a', 'h3', 'h1', 'h2']);
  assert.equal(v.length, 3);
});

test('filters: trusted only, country, condition', () => {
  const ids = (v) => viewSections(sectionsOf(j), { ...DEFAULT_VIEW, ...v }).flatMap((s) => s.items.map((i) => i.row.offer.id));
  assert.deepEqual(ids({ trustedOnly: true, conds: ['new'] }), ['w', 'b', 'a']);
  assert.deepEqual(ids({ countries: ['GB'] }), ['u1']);
  assert.deepEqual(ids({ conds: ['refurbished'] }), ['r1']);
});

test('sort by trust and by price across all offers', () => {
  const items = sectionsOf(j)[0].items;
  assert.equal(sortItems(items, 'trust')[0].row.offer.id, 'a');
  assert.equal(sortItems(items, 'all')[0].row.offer.id, 'h3');
});

test('facets count what the server returned; missing fields do not break the model', () => {
  const f = facets(sectionsOf(j));
  assert.deepEqual(f.conds, { new: 6, refurbished: 1, used: 1 }); assert.equal(f.countries.IN, 5);
  assert.deepEqual(sectionsOf({ dest: 'IN' }), []);
  assert.equal(statusOf({ offer: {}, landed: { total: 1 } }, false, 'IN'), 'held');
});

test('page keeps a status live region, a timeout and reduced-motion handling', () => {
  const app = readFileSync('public/app.js', 'utf8'), html = readFileSync('public/index.html', 'utf8');
  assert.ok(/id="srStatus"[^>]*aria-live="polite"/.test(html) && !/\son\w+\s*=/.test(html));
  assert.ok(/AbortController/.test(app) && /prefers-reduced-motion/.test(app) && /results-model\.js/.test(app));
});
