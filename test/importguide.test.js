import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importVerdict, bestByCountry, friendCarry, friendText, orderSteps, rowsOf, LEVERS, LEGAL_ONLY, NOT_DOING, ALLOWANCE_INR, importQuote } from '../lib/importguide.js';

// A server-shaped row. eligible mirrors compare.js: true only for rows the server put in winner/others.
let n = 0;
const row = (country, total, { eligible = true, cur = 'INR', verdict = 'trusted', sellerType = 'authorised_retailer', ships = country === 'IN' ? true : null, incomplete = false, goods, heldReason = null, condition = 'new', title = 'Galaxy S25 256GB' } = {}) => ({
  offer: { id: 'o' + n++, country, retailerName: 'Shop ' + n, sellerType, shipsToDest: ships, condition, title, url: 'https://example.test/' + n },
  landed: { currency: cur, total, incomplete, lines: [{ key: 'goods', label: 'Item price', amount: goods ?? total }] },
  trust: { verdict, score: 80 }, eligible, heldReason, link: { ok: true, url: 'https://example.test/' + n },
});
// Build a compare response the way the server does: trusted rows sorted into winner/others, the rest in held.
const resp = (rows, extra = {}) => {
  const ok = rows.filter((r) => r.eligible).sort((a, b) => a.landed.total - b.landed.total), held = rows.filter((r) => !r.eligible);
  return { dest: 'IN', currency: 'INR', winner: ok[0] || null, others: ok.slice(1), held, ...extra };
};

test('1 India cheaper than a trusted import', () => {
  const v = importVerdict(resp([row('IN', 70000), row('US', 80000, { ships: true })]));
  assert.equal(v.kind, 'india-cheaper'); assert.equal(v.diff, -10000); assert.equal(v.pct, 14.3);
});
test('2 import cheaper than India', () => {
  const v = importVerdict(resp([row('IN', 80000), row('AE', 70000, { ships: true })]));
  assert.equal(v.kind, 'import-cheaper'); assert.equal(v.diff, 10000); assert.equal(v.pct, 12.5); assert.match(v.text, /catch/);
});
test('3 exact tie goes to India', () => { const v = importVerdict(resp([row('IN', 70000), row('US', 70000, { ships: true })])); assert.equal(v.kind, 'tie'); assert.equal(v.diff, 0); });
test('4 near tie within 0.5% goes to India', () => { assert.equal(importVerdict(resp([row('IN', 70000), row('US', 69700, { ships: true })])).kind, 'tie'); });
test('5 just outside the tie band is a real difference', () => { assert.equal(importVerdict(resp([row('IN', 70000), row('US', 69000, { ships: true })])).kind, 'import-cheaper'); });
test('6 no import option at all', () => { const v = importVerdict(resp([row('IN', 70000)])); assert.equal(v.kind, 'no-import'); assert.equal(v.imported, null); });
test('7 untrusted import is never the recommended import', () => {
  const v = importVerdict(resp([row('IN', 70000), row('US', 50000, { eligible: false, verdict: 'caution', heldReason: 'Imported: warranty is not confirmed for your country.' })]));
  assert.equal(v.kind, 'no-import'); assert.equal(v.imported, null);
  assert.ok(v.cheaperUntrusted); assert.match(v.cheaperUntrusted.reason, /warranty/);
});
test('8 a held import never wins even when far cheaper', () => {
  const v = importVerdict(resp([row('IN', 90000), row('US', 85000, { ships: true }), row('GB', 40000, { eligible: false, verdict: 'unverified' })]));
  assert.equal(v.imported.offer.country, 'US'); assert.equal(v.kind, 'import-cheaper'); assert.equal(v.cheaperUntrusted.row.offer.country, 'GB');
});
test('9 an avoid-verdict import is not even mentioned as cheaper', () => {
  const v = importVerdict(resp([row('IN', 70000), row('CN', 20000, { eligible: false, verdict: 'avoid', sellerType: 'gray_market' })]));
  assert.equal(v.cheaperUntrusted, null);
});
test('10 an untrusted import dearer than the trusted reference is not flagged', () => {
  assert.equal(importVerdict(resp([row('IN', 70000), row('US', 90000, { eligible: false, verdict: 'caution' })])).cheaperUntrusted, null);
});
test('11 untrusted domestic offers are not the India price', () => {
  const v = importVerdict(resp([row('IN', 50000, { eligible: false, verdict: 'unverified' }), row('IN', 70000), row('US', 75000, { ships: true })]));
  assert.equal(v.india.landed.total, 70000);
});
test('12 nothing trusted anywhere', () => { assert.equal(importVerdict(resp([row('IN', 70000, { eligible: false, verdict: 'unverified' })])).kind, 'none'); });
test('13 empty response', () => { assert.equal(importVerdict(resp([])).kind, 'none'); assert.equal(importVerdict(null).kind, 'none'); });
test('14 only a trusted import, no Indian offer', () => { assert.equal(importVerdict(resp([row('US', 75000, { ships: true })])).kind, 'no-india'); });
test('15 gated (signed out) response never claims there is no import', () => {
  const v = importVerdict({ ...resp([row('IN', 70000)]), gated: true, locked: { others: 3, held: 5 } });
  assert.equal(v.kind, 'gated'); assert.doesNotMatch(v.text, /No trusted import/);
});
test('16 rows in another currency are skipped, never mixed', () => {
  const v = importVerdict(resp([row('IN', 70000), row('US', 800, { ships: true, cur: 'USD' })]));
  assert.equal(v.kind, 'no-import');
});
test('17 currency comes from the response, falling back to the first row', () => {
  const j = resp([row('IN', 70000), row('US', 60000, { ships: true })]); delete j.currency;
  assert.equal(importVerdict(j).currency, 'INR');
});
test('18 zero or missing totals are ignored', () => {
  const bad = row('US', 0, { ships: true }); const v = importVerdict(resp([row('IN', 70000), bad]));
  assert.equal(v.kind, 'no-import');
});
test('19 import saving is flagged when shipping was not stated', () => {
  const v = importVerdict(resp([row('IN', 80000), row('US', 70000, { ships: true, incomplete: true })]));
  assert.match(v.text, /before international shipping/);
});
test('20 refurbished imports do not beat new units in the verdict', () => {
  const j = resp([row('IN', 70000)]); j.alt = { refurbished: { winner: row('US', 40000, { ships: true, condition: 'refurbished' }), others: [], held: [] } };
  assert.equal(importVerdict(j).kind, 'no-import');
});
test('21 rowsOf keeps refurbished and used labelled and trusted flags from the server', () => {
  const j = resp([row('IN', 70000), row('US', 1, { eligible: false })]); j.alt = { used: { winner: row('GB', 30000), others: [], held: [] } };
  const r = rowsOf(j); assert.equal(r.length, 3); assert.deepEqual(r.map((x) => [x.cond, x.trusted]), [['new', true], ['new', false], ['used', true]]);
});
test('22 a winner row that says eligible:false is not treated as trusted', () => {
  const j = resp([]); j.winner = row('US', 60000, { eligible: false }); j.held = [];
  assert.equal(importVerdict({ ...j, others: [row('IN', 70000)] }).kind, 'no-import');
});
test('23 percent is against the Indian price', () => {
  const v = importVerdict(resp([row('IN', 100000), row('US', 75000, { ships: true })])); assert.equal(v.pct, 25); assert.equal(v.diff, 25000);
});

test('24 bestByCountry: one entry per foreign country, trusted first, counts listings', () => {
  const j = resp([row('IN', 70000), row('US', 80000, { eligible: false, verdict: 'caution' }), row('US', 85000, { ships: true }), row('GB', 60000, { eligible: false, verdict: 'unverified' })]);
  const b = bestByCountry(j);
  assert.deepEqual(b.map((x) => x.row.offer.country), ['US', 'GB']);
  assert.equal(b[0].trusted, true); assert.equal(b[0].row.landed.total, 85000); assert.equal(b[0].count, 2);
});
test('25 bestByCountry prefers a new unit over a cheaper refurbished one at equal trust', () => {
  const j = resp([row('US', 80000, { ships: true })]); j.alt = { refurbished: { winner: row('US', 50000, { ships: true, condition: 'refurbished' }), others: [], held: [] } };
  const b = bestByCountry(j); assert.equal(b[0].cond, 'new'); assert.equal(b[0].count, 2);
});
test('26 bestByCountry ignores India and other currencies', () => {
  assert.equal(bestByCountry(resp([row('IN', 1), row('AE', 3000, { cur: 'AED' })])).length, 0);
});
test('27 bestByCountry on a gated response is empty, not an error', () => { assert.deepEqual(bestByCountry({ gated: true, dest: 'IN', currency: 'INR', winner: row('IN', 1) }), []); });

test('28 friendCarry: within the allowance', () => {
  const f = friendCarry(resp([row('IN', 80000), row('US', 74000, { eligible: false, verdict: 'unverified', goods: 57000 })]));
  assert.equal(f.goods, 57000); assert.equal(f.withinAllowance, true); assert.equal(f.excess, 0);
  assert.match(friendText(f), /75,000/); assert.match(friendText(f), /sales tax/);
});
test('29 friendCarry: above the allowance reports the excess, no invented duty', () => {
  const f = friendCarry(resp([row('GB', 120000, { eligible: false, goods: 95000 })]));
  assert.equal(f.excess, 95000 - ALLOWANCE_INR); assert.match(friendText(f), /could not verify/); assert.doesNotMatch(friendText(f), /sales tax/);
});
test('30 friendCarry skips unknown and gray-market sellers', () => {
  assert.equal(friendCarry(resp([row('US', 50000, { eligible: false, sellerType: null }), row('CN', 1000, { eligible: false, verdict: 'avoid', sellerType: 'gray_market' })])), null);
  assert.equal(friendText(null), null);
});

test('31 orderSteps: unconfirmed shipping points to a forwarder or friend; phones get warranty and eSIM notes', () => {
  const s = orderSteps(row('US', 70000, { title: 'Apple iPhone 17 256GB' }).valueOf()).join(' ');
  assert.match(s, /could not confirm/); assert.match(s, /real price/); assert.match(s, /eSIM/); assert.match(s, /unverified/i);
});
test('32 orderSteps: confirmed shipping, refurbished, non-phone', () => {
  const s = orderSteps(row('AE', 3000, { ships: true, condition: 'refurbished', title: 'Sony WH-1000XM6' }), { category: 'audio' }).join(' ');
  assert.match(s, /still ships to India/); assert.match(s, /refurbished unit/); assert.doesNotMatch(s, /eSIM/);
});

test('33 every lever names a source and a verified flag; key figures are present', () => {
  for (const l of LEVERS) { assert.ok(l.source, l.id); assert.equal(typeof l.verified, 'boolean'); }
  const all = LEVERS.map((l) => l.text).join(' ');
  assert.match(all, /75,000/); assert.match(all, /9804/); assert.match(all, /85%/); assert.match(all, /cannot pool/);
  assert.match(LEGAL_ONLY, /legal/); assert.match(NOT_DOING, /does not buy, ship, forward or clear/);
});
test('34 the old calculator export still works', () => {
  const q = importQuote({ price: 100, currency: 'USD', origin: 'US' }, { date: '2026-12-16', live: false, rates: { USD: 1, INR: 85 } });
  assert.ok(q.landed.total > 8500); assert.equal(q.weDoItForYou, false);
});

// The page must never carry advice to dodge duty. Scan every file this feature owns.
const OWNED = ['public/import.js', 'public/import-model.js', 'public/import.html', 'lib/importguide.js', 'docs/IMPORT-GUIDE.md'];
const EVASION = [/undervalu/i, /under-?declar/i, /mark(ed|ing)? (it )?as (a )?gift/i, /(label|call|declare)\w* (it )?(as )?(a )?gift/i, /split(ting)? (the |your )?(parcel|order|shipment)/i,
  /below the (threshold|limit) to avoid/i, /remove (the )?(packaging|box)/i, /look (used|old)/i, /(tell|ask) the (courier|customs) (it is|it's|that)/i, /lower (the )?(invoice|declared) value/i, /avoid (paying )?(the )?duty/i, /evad/i];
test('35 no evasion advice and no em dashes in the import feature files', () => {
  for (const f of OWNED) {
    const s = readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    for (const re of EVASION) assert.doesNotMatch(s, re, `${f} matches ${re}`);
    assert.ok(!s.includes('\u2014'), `${f} contains an em dash`);
  }
});
test('36 bestByCountry shows an established shop before a cheaper unverified one when neither is trusted', () => {
  const b = bestByCountry(resp([row('US', 70000, { eligible: false, verdict: 'unverified', sellerType: null }), row('US', 88000, { eligible: false, verdict: 'caution' })]));
  assert.equal(b[0].row.landed.total, 88000); assert.equal(b[0].count, 2);
});
test('37 a non-Apple phone gets no Apple or iPhone lines', () => {
  const s = orderSteps(row('US', 70000, { title: 'Samsung Galaxy S25 256GB' }), { category: 'phone' }).join(' ');
  assert.doesNotMatch(s, /Apple|iPhone/); assert.match(s, /Phone, unverified/);
});
