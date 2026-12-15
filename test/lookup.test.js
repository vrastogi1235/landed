import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHelp } from '../lib/lookup.js';
import { parseProduct } from '../lib/product.js';
import { specialistByHost } from '../lib/specialists.js';
import { route } from '../lib/router.js';

const LINK = 'https://www.culture-circle.com/products/all/converse-isabel-marant-chuck-70-low-red-vanilla-ice?gad_source=1&gad_campaignid=22206582925&gclid=Cj0KCQiAic_YBhDZARIsAK9OqTtCKGr6i4CPMX_i1LSsR-eUOSVC-be7kZMGDRokzRY2bksa1yOumLEaAlB_EALw_wcB';

test('a Culture Circle link: product recognised, platform recognised, brand found, tracking junk ignored', async () => {
  const r = await (await route(new Request('http://x/api/resolve', { method: 'POST', body: JSON.stringify({ type: 'link', value: LINK }) }), {})).json();
  assert.equal(r.name, 'converse isabel marant chuck 70 low red vanilla ice');
  assert.equal(r.attrs.brand, 'converse'); assert.equal(r.attrs.category, 'sneakers'); assert.deepEqual(r.attrs.colours, ['red']);
  assert.equal(r.foundOn.name, 'Culture Circle'); assert.equal(r.foundOn.kind, 'resale_platform'); assert.match(r.foundOn.note, /not verified by Landed/);
  assert.equal(specialistByHost('www.culture-circle.com').name, 'Culture Circle');
  assert.deepEqual(parseProduct(r.name).core.slice(0, 3), ['isabel', 'marant', 'chuck']);
});

test('with no live source the page still helps: safe, encoded search links, your country first, sneaker specialists included', async () => {
  const res = await route(new Request('http://x/api/compare', { method: 'POST', body: JSON.stringify({ query: 'converse isabel marant chuck 70 low red vanilla ice', dest: 'IN' }) }), { SOURCE_MODE: 'none' });
  const j = await res.json();
  assert.equal(j.unavailable, true); assert.ok(!j.winner && !j.others); // never invents a result
  const titles = j.help.sections.map((s) => s.title);
  assert.match(titles[1], /India \(your country\)/);
  assert.ok(titles.some((t) => /Specialist sellers for sneakers/.test(t)));
  const links = j.help.sections.flatMap((s) => s.links);
  for (const l of links) { const u = new URL(l.url); assert.equal(u.protocol, 'https:'); assert.ok(!/\s/.test(l.url)); }
  const spec = j.help.sections.find((s) => /Specialist/.test(s.title)).links.map((l) => l.name);
  assert.ok(['Culture Circle', 'VegNonVeg', 'StockX', 'GOAT'].every((n) => spec.includes(n)));
  assert.ok(!spec.includes('Cashify')); // not a sneaker seller
  const cc = j.help.sections.flatMap((s) => s.links).find((l) => l.name === 'Culture Circle');
  assert.match(decodeURIComponent(cc.url), /site:culture-circle\.com/); assert.match(j.help.note, /not checked prices/);
});

test('help links cannot be turned into attacks by a hostile product name', () => {
  const h = buildHelp('"><script>alert(1)</script> & x=1 https://evil.test', 'US');
  for (const l of h.sections.flatMap((s) => s.links)) { assert.ok(!/<|>|"/.test(l.url)); assert.ok(/^https:\/\/(www\.)?[a-z.]+\//.test(l.url)); }
  assert.equal(h.sections[1].links[0].name, 'Amazon US'); // the destination country leads
});
