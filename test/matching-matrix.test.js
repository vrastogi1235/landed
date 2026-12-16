// Query matrix: brand-less, misspelt, spaced and under-specified queries against realistic listing sets (test/fixtures).
// For every query where matching listings exist, the response must rank them (after the "which version?" question if one is
// asked) or show labelled closest matches. Never an empty page. Wrong-family items are never ranked as the exact model, and
// accessories are never ranked at all. No network: the search API is mocked (test/fixtures/harness.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareLive } from './fixtures/harness.js';
import { S25, SETS } from './fixtures/serp-listings.js';
import { parseSerp, finalizeForDest } from '../lib/live.js';
import { toSerp } from './fixtures/harness.js';

// The product's own case (a charging case, a watch's aluminium case) and what comes "with" it are not accessories.
const bare = (t) => t.replace(/\s(with|\+)\s.*$/i, '').replace(/\b(charging|magsafe|aluminium|aluminum|titanium)\s+case\b/gi, '');
const ACC = /\b(case|cover|adapter|protector|controller|ear ?pads|ear tips|sleeve|bracket|laces|filter|basket|tempered|plates)\b/i;
const S25_BASE = /\bs25\b(?!\s*(ultra|\+|plus|edge|fe)\b)/i;
const IN = (k) => ({ in: SETS[k] });
// [query, listings by market, what ranked rows must be (regex) | 'closest' | 'unmatched']
const CASES = [
  ['S25', S25, S25_BASE], ['Samsung S25', S25, S25_BASE], ['samsung s 25', S25, S25_BASE], ['galaxy s25', S25, S25_BASE], ['Galaxy S25', S25, S25_BASE],
  ['Samsung Galaxy S25', S25, S25_BASE], ['galxy s25', S25, S25_BASE], ['glaxy s25 5g', S25, S25_BASE], ['S25 256gb', S25, S25_BASE], ['s25 256 gb', S25, S25_BASE],
  ['SAMSUNG GALAXY S25 256GB', S25, S25_BASE], ['Samsung S25 128GB', S25, S25_BASE], ['S25 5G', S25, S25_BASE], ['सैमसंग S25', S25, S25_BASE],
  ['Samsung Galaxy S25 Navy 256GB', S25, S25_BASE], ['samsumg s25', S25, S25_BASE],
  ['s25 ultra', S25, /s25 ultra/i], ['S25 Ultra 512GB', S25, /s25 ultra/i], ['s25+', S25, /s25(\+| plus)/i], ['S25 Plus', S25, /s25(\+| plus)/i],
  ['s25 edge', S25, /s25 edge/i], ['S25 FE', S25, /s25 fe/i], ['s25 1tb', S25, 'closest'], ['S26', S25, 'unmatched'],
  ['iPhone 16', IN('iphone16'), /iphone 16\b(?! (plus|pro))/i], ['iphone16', IN('iphone16'), /iphone 16\b(?! (plus|pro))/i], ['apple iphone 16 128gb', IN('iphone16'), /iphone 16\b(?! (plus|pro))/i],
  ['Iphone 16 256 GB', IN('iphone16'), /iphone 16\b(?! (plus|pro))/i], ['iphne 16', IN('iphone16'), /iphone 16\b(?! (plus|pro))/i], ['iphone 16 pro', IN('iphone16'), /iphone 16 pro\b(?! max)/i],
  ['iPhone 16 Pro Max', IN('iphone16'), /16 pro max/i], ['iphone 16 plus', IN('iphone16'), /16 plus/i],
  ['Pixel 9', IN('pixel9'), /pixel 9\b(?! pro)/i], ['pixel 9 256gb', IN('pixel9'), /pixel 9\b(?! pro)/i], ['pixle 9', IN('pixel9'), /pixel 9\b(?! pro)/i],
  ['Pixel 9 Pro', IN('pixel9'), /pixel 9 pro\b(?! (xl|fold))/i], ['pixel 9 pro xl', IN('pixel9'), /9 pro xl/i],
  ['OnePlus 13', IN('oneplus13'), /oneplus 13\b(?!r)/i], ['one plus 13', IN('oneplus13'), /oneplus 13\b(?!r)/i], ['oneplus 13 512gb', IN('oneplus13'), /oneplus 13\b(?!r)/i],
  ['Redmi Note 14', IN('redmiNote14'), /note 14 5g/i], ['redmi note 14 128gb', IN('redmiNote14'), /note 14 5g/i], ['Redmi Note 14 Pro', IN('redmiNote14'), /note 14 pro 5g/i],
  ['redmi note 14 pro+', IN('redmiNote14'), /note 14 pro\+/i],
  ['AirPods Pro 2', IN('airpodsPro2'), /airpods pro (2|\(2nd)/i], ['air pods pro 2', IN('airpodsPro2'), /airpods pro (2|\(2nd)/i], ['airpods pro 2nd generation', IN('airpodsPro2'), /airpods pro (2|\(2nd)/i],
  ['PS5', IN('ps5'), 'any'], ['ps 5', IN('ps5'), 'any'], ['playstation 5', IN('ps5'), 'any'], ['PS5 Slim Digital', IN('ps5'), /digital/i], ['PS5 Pro', IN('ps5'), /5 pro/i],
  ['WH-1000XM5', IN('xm5'), /1000xm5/i], ['sony wh1000xm5', IN('xm5'), /1000xm5/i], ['wh 1000 xm5', IN('xm5'), /1000xm5/i],
  ['MacBook Air M3', IN('macbookAirM3'), /air.*m3|m3.*air/i], ['macbook air m3 16gb 512gb', IN('macbookAirM3'), /air.*m3|m3.*air/i], ['mac book air m3', IN('macbookAirM3'), /air.*m3|m3.*air/i],
  ['Galaxy Buds 3', IN('budsGalaxy3'), /buds ?3\b(?! pro)/i], ['galaxy buds3', IN('budsGalaxy3'), /buds ?3\b(?! pro)/i], ['Samsung Buds 3', IN('budsGalaxy3'), /buds ?3\b(?! pro)/i],
  ['Galaxy Buds 3 Pro', IN('budsGalaxy3'), /buds ?3 pro/i],
  ['Kindle', IN('kindle'), /^(amazon kindle|all-new kindle)/i], ['kindle 16gb', IN('kindle'), /^(amazon kindle|all-new kindle)/i], ['Kindle Paperwhite', IN('kindle'), /paperwhite/i],
  ['Switch OLED', IN('switchOled'), /switch \(?oled/i], ['Nintendo Switch OLED', IN('switchOled'), /switch \(?oled/i], ['switch lite', IN('switchOled'), /switch lite/i],
  ['Samsung 55 inch Q60D', IN('tvQ60D'), /55.*q60d|q60d.*55/i], ['samsung q60d', IN('tvQ60D'), /q60d/i],
  ['Apple Watch Series 10 46mm GPS', IN('watch10'), /series 10.*gps.*46|series 10.*46.*gps|series 10 \[gps 46/i], ['apple watch series 10', IN('watch10'), /series 10/i],
  ['Nike Air Force 1 07 UK 8', IN('af1'), /air force 1/i], ['Philips Air Fryer HD9252/90', IN('airfryer'), /hd9252/i], ['philips hd9252', IN('airfryer'), /hd9252/i],
  ['Atomic Habits Paperback', IN('book'), /paperback/i], ['Dyson V15 Detect', IN('dysonV15'), /v15 detect/i], ['dyson v15', IN('dysonV15'), /v15/i],
];

const ranked = (j) => [j.winner, ...(j.others || []), ...(j.held || [])].filter(Boolean);
const total = (gl) => Object.values(gl).reduce((n, rows) => n + rows.length, 0);

test('matrix has at least 60 queries', () => assert.ok(CASES.length >= 60, String(CASES.length)));

for (const [q, gl, want] of CASES) {
  test(`query "${q}" finds the product, never an empty page`, async () => {
    let j = await compareLive(q, gl);
    for (let hop = 0; j.needsVariant && hop < 3; hop++) { // answer "which version?" with the most-listed option, as a shopper would
      assert.ok(j.options.length >= 2, `${q}: a question needs a real choice`);
      const o = [...j.options].sort((a, b) => b.count - a.count)[0];
      j = await compareLive(o.query, gl);
    }
    const rows = ranked(j);
    const sum = (j.coverage || []).reduce((n, c) => n + c.count, 0);
    assert.equal(sum, total(gl), 'coverage counts every listing fetched');
    if (want === 'unmatched') {
      assert.equal(rows.length, 0); assert.equal(j.unmatched.found, sum, 'the message count agrees with coverage');
      const r = j.unmatched.reasons; assert.equal(r.accessory + r.otherModel + r.implausiblyCheap + r.wholesale, sum, 'every listing is accounted for');
      assert.ok(j.help.sections.length, 'where-to-look links'); assert.doesNotMatch(j.unmatched.message, /\u2014/);
      return;
    }
    if (want === 'closest') {
      assert.equal(j.winner ?? null, null, 'closest matches are never crowned'); assert.ok(j.closest.rows.length && j.closest.count > 0);
      assert.ok(j.closest.rows.every((r) => !ACC.test(r.offer.title) && r.offer.variantLabel));
      return;
    }
    if (want === 'any' && !ranked(j).length && j.closest) { assert.ok(j.closest.rows.length); assert.equal(j.winner ?? null, null); return; } // e.g. PS5: every listing names an edition
    const alt = j.alt ? Object.values(j.alt).reduce((n, v) => n + v.count, 0) : 0;
    assert.ok(rows.length || alt, `${q}: nothing ranked (${JSON.stringify({ noMatch: j.noMatch, closest: !!j.closest, unmatched: j.unmatched?.message })})`);
    for (const r of rows) {
      assert.doesNotMatch(bare(r.offer.title), ACC, `${q}: accessory ranked`);
      if (want instanceof RegExp) assert.match(r.offer.title, want, `${q}: wrong model ranked`);
      if (r.offer.currency === 'INR') { // destination IN: rupee listings are domestic, no import duty
        assert.equal(r.offer.country, 'IN'); assert.equal(r.offer.shipsToDest, true); assert.ok(!r.landed.lines.some((l) => l.key === 'duty'));
      }
    }
  });
}

test('signed-out visitors also get labelled closest matches (one row), never an empty page', async () => {
  const j = await compareLive('s25 1tb', S25, { signedIn: false });
  assert.equal(j.closest.rows.length, 1); assert.ok(j.closest.locked > 0); assert.equal(j.winner ?? null, null);
});

test('nothing fetched: the message says so and still gives the where-to-look links', async () => {
  const j = await compareLive('Samsung Galaxy S25', {});
  assert.equal(j.unmatched.found, 0); assert.match(j.unmatched.message, /No shop listings came back/); assert.ok(j.help.sections.length);
});

test('an Indian shop priced in rupees is domestic for an Indian buyer, even when another market returned it', () => {
  const [l] = parseSerp(toSerp([['Samsung Galaxy S25 256GB Navy', '₹80,999', 'Croma']]), 'US', 'samsung', 'T');
  const o = finalizeForDest(l, 'IN');
  assert.equal(o.country, 'IN'); assert.equal(o.shipsToDest, true);
  const [u] = parseSerp(toSerp([['Samsung Galaxy S25 256GB Navy', 799, 'Best Buy']]), 'US', 'samsung', 'T');
  assert.equal(finalizeForDest(u, 'IN').country, 'US'); // a US shop stays an import
});
