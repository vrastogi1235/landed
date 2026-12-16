// Delivery-services directory: data schema, filtering, link safety, no injection, and no claim that Landed ships, insures or endorses.
// No network: the handler is called directly with stand-ins that match lib/router.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import DATA from '../data/forwarders.json' with { type: 'json' };
import { forwarderHandlers, SERVICES, REJECTED, DATA_ERRORS } from '../lib/forwarders.js';
import { validateService, validateData, filterServices, hostMatches, safeLink, deliveryNote, receivesText, customsText, OTHER_DEST, countryName, MONEY_RE, CLAIM_RE, REL, TYPES, ORIGINS, DESTS, NOTICE, STEPS, PICK, SCAMS, DO, COSTS, EXAMPLE, EXAMPLE_NOTE, SAFETY_SOURCES, REPORT } from '../public/ship-model.js';

const S = DATA.services;
const HTML = readFileSync('public/ship-to-me.html', 'utf8');
const JS = readFileSync('public/ship-to-me.js', 'utf8');
const MODEL = readFileSync('public/ship-model.js', 'utf8');
const LIB = readFileSync('lib/forwarders.js', 'utf8');
const DOC = readFileSync('docs/FORWARDERS.md', 'utf8');
const CSS = readFileSync('public/styles.css', 'utf8');
const CSS_BLOCK = CSS.slice(CSS.indexOf('/* ---------- Ship to me'), CSS.indexOf('/* ---------- end Ship to me ---------- */'));
const RAW = readFileSync('data/forwarders.json', 'utf8');
const good = () => structuredClone(S.find((s) => s.id === 'shipito'));
const PAGE_COPY = [NOTICE, REPORT, EXAMPLE_NOTE, ...STEPS.flat(), ...PICK, ...SCAMS, ...DO, ...COSTS, ...EXAMPLE.flat()];

// ---------- schema ----------
test('data file parses and has services and rejected lists', () => { assert.ok(Array.isArray(S) && S.length >= 5); assert.ok(Array.isArray(DATA.rejected)); });
test('whole data set validates with no errors', () => assert.deepEqual(validateData(DATA), []));
test('lib reports no data errors at load', () => assert.deepEqual(DATA_ERRORS, []));
test('every entry has the required string fields', () => {
  for (const s of S) for (const k of ['id', 'name', 'legalName', 'summary', 'insurance', 'customs', 'consolidation', 'verifyDomain']) assert.ok(typeof s[k] === 'string' && s[k].trim(), `${s.id}.${k}`);
});
test('ids are unique', () => assert.equal(new Set(S.map((s) => s.id)).size, S.length));
test('a duplicate id is caught', () => { const d = { services: [good(), good()] }; assert.ok(validateData(d).some((e) => /duplicate/.test(e))); });
test('types are courier or forwarder only', () => S.forEach((s) => assert.ok(TYPES.includes(s.type), s.id)));
test('both types are present for India', () => { const t = new Set(filterServices(S, { dest: 'IN' }).map((s) => s.type)); assert.ok(t.has('courier') && t.has('forwarder')); });
test('every site is https', () => S.forEach((s) => assert.equal(new URL(s.site).protocol, 'https:', s.id)));
test('every site host matches its stated domains', () => S.forEach((s) => assert.ok(hostMatches(s.site, s.domains), s.id)));
test('every source url is https on the stated domains', () => S.forEach((s) => s.sources.forEach((x) => assert.ok(hostMatches(x.url, s.domains), `${s.id} ${x.url}`))));
test('pricing and prohibited urls, when set, are on the stated domains', () => S.forEach((s) => {
  if (s.pricing.url) assert.ok(hostMatches(s.pricing.url, s.domains), s.id);
  if (s.prohibited.url) assert.ok(hostMatches(s.prohibited.url, s.domains), s.id);
}));
test('verified entries have a checkedOn date and at least one source', () => S.filter((s) => s.verified).forEach((s) => {
  assert.match(s.checkedOn, /^\d{4}-\d{2}-\d{2}$/); assert.ok(s.sources.length >= 1, s.id);
}));
test('every source has a claim and a read date', () => S.forEach((s) => s.sources.forEach((x) => { assert.ok(x.claim); assert.match(x.readOn, /^\d{4}-\d{2}-\d{2}$/); })));
test('checked dates are not in the future', () => S.forEach((s) => assert.ok(new Date(s.checkedOn) <= new Date(), s.id)));
test('country codes are two capital letters or *', () => S.forEach((s) => [...s.receivesIn, ...s.shipsTo].forEach((c) => assert.match(c, /^([A-Z]{2}|\*)$/))));
test('no em dashes in the data', () => assert.ok(!/\u2014/.test(RAW)));
test('no price figures anywhere in the data', () => assert.ok(!MONEY_RE.test(RAW)));
test('pricing models carry no digits (prices live on the services\' own sites)', () => S.forEach((s) => assert.ok(!/\d/.test(s.pricing.model), s.id)));
test('no angle brackets in the data', () => assert.ok(!/[<>]/.test(RAW)));
test('rejected entries carry a name, reason and date', () => REJECTED.forEach((r) => { assert.ok(r.name && r.reason); assert.match(r.checkedOn, /^\d{4}-\d{2}-\d{2}$/); }));
test('closed or unfindable services are not listed', () => {
  const names = S.map((s) => s.name.toLowerCase()).join(' ');
  for (const n of ['borderlinx', 'hop delivery', 'parcel monkey']) assert.ok(!names.includes(n), n);
});

// ---------- validator catches bad entries ----------
test('http site is rejected', () => { const e = good(); e.site = 'http://www.shipito.com/'; assert.ok(validateService(e).length); });
test('site on a lookalike domain is rejected', () => { const e = good(); e.site = 'https://shipito.com.evil.example/'; assert.ok(validateService(e).length); });
test('source on another domain is rejected', () => { const e = good(); e.sources[0].url = 'https://example.org/x'; assert.ok(validateService(e).some((m) => /source url/.test(m))); });
test('verified without checkedOn is rejected', () => { const e = good(); delete e.checkedOn; assert.ok(validateService(e).some((m) => /checkedOn/.test(m))); });
test('verified without sources is rejected', () => { const e = good(); e.sources = []; assert.ok(validateService(e).some((m) => /source/.test(m))); });
test('a price in the pricing model with no url is rejected', () => { const e = good(); e.pricing = { model: 'From 9 a pound', url: null }; assert.ok(validateService(e).some((m) => /price figure/.test(m))); });
test('a currency amount anywhere is rejected', () => { const e = good(); e.summary = 'Only $5 per parcel'; assert.ok(validateService(e).length); });
test('an em dash is rejected', () => { const e = good(); e.summary = 'Fast \u2014 cheap'; assert.ok(validateService(e).some((m) => /em dash/.test(m))); });
test('HTML in a field is rejected', () => { const e = good(); e.name = '<img src=x onerror=alert(1)>'; assert.ok(validateService(e).some((m) => /angle/.test(m))); });
test('a Landed ships claim is rejected', () => { const e = good(); e.summary = 'Landed ships it for you'; assert.ok(validateService(e).some((m) => /claim/.test(m))); });
test('a "we insure" claim is rejected', () => { const e = good(); e.insurance = 'We insure every parcel'; assert.ok(validateService(e).length); });
test('a bad type is rejected', () => { const e = good(); e.type = 'partner'; assert.ok(validateService(e).length); });

// ---------- filtering ----------
const fake = [
  { id: 'a', name: 'Zed Courier', type: 'courier', verified: true, receivesIn: ['*'], shipsTo: ['*'] },
  { id: 'b', name: 'Alpha Fwd', type: 'forwarder', verified: true, receivesIn: ['US'], shipsTo: ['IN', '*'] },
  { id: 'c', name: 'Beta Fwd', type: 'forwarder', verified: true, receivesIn: ['GB'], shipsTo: ['IN'] },
  { id: 'd', name: 'Ghost Fwd', type: 'forwarder', verified: false, receivesIn: ['US'], shipsTo: ['IN'] },
];
test('unverified services are never shown', () => assert.ok(!filterServices(fake, {}).some((s) => s.id === 'd')));
test('origin filter keeps matching forwarders and global couriers', () => assert.deepEqual(filterServices(fake, { origin: 'US', dest: 'IN' }).map((s) => s.id), ['b', 'a']));
test('origin GB drops a US-only forwarder', () => assert.deepEqual(filterServices(fake, { origin: 'GB', dest: 'IN' }).map((s) => s.id), ['c', 'a']));
test('type filter works', () => assert.deepEqual(filterServices(fake, { type: 'courier' }).map((s) => s.id), ['a']));
test('OTHER destination needs a worldwide service', () => assert.deepEqual(filterServices(fake, { dest: 'OTHER' }).map((s) => s.id), ['b', 'a']));
test('order is forwarders then couriers, each by name', () => assert.deepEqual(filterServices(fake, { dest: 'IN' }).map((s) => s.id), ['b', 'c', 'a']));
test('default destination is India', () => assert.deepEqual(filterServices(fake).map((s) => s.id), filterServices(fake, { dest: 'IN' }).map((s) => s.id)));
test('real data: a US shop to India returns forwarders that receive in the US', () => {
  const r = filterServices(S, { origin: 'US', dest: 'IN', type: 'forwarder' });
  assert.ok(r.length >= 3); r.forEach((s) => assert.ok(s.receivesIn.includes('US')));
});
test('real data: India Post only appears for India', () => {
  assert.ok(filterServices(S, { dest: 'IN' }).some((s) => s.id === 'india-post'));
  assert.ok(!filterServices(S, { dest: 'GB' }).some((s) => s.id === 'india-post'));
});
test('ranking never reads anything a service could pay for', () => assert.ok(!/affiliate|commission|sponsor|bid|fee/i.test(filterServices.toString())));
test('delivery note says seen on site only for a listed destination', () => {
  assert.match(deliveryNote(fake[1], 'IN'), /seen on its own site/);
  assert.match(deliveryNote(fake[1], 'AU'), /Check that yours/);
});
test('receivesText names countries', () => { assert.equal(receivesText(fake[2]), 'United Kingdom'); assert.match(receivesText(fake[0]), /most countries/); });
test('country names fall back to the code', () => { assert.equal(countryName('IN'), 'India'); assert.equal(countryName('ZZ'), 'ZZ'); });
test('origin and destination lists match the brief', () => { assert.deepEqual(ORIGINS.slice(1), ['US', 'GB', 'AE', 'DE', 'AU', 'CN', 'JP']); assert.equal(DESTS[0], 'IN'); });

// ---------- links and injection ----------
test('safeLink refuses javascript:, http and foreign hosts', () => {
  assert.equal(safeLink('javascript:alert(1)', ['shipito.com']), null);
  assert.equal(safeLink('http://www.shipito.com/', ['shipito.com']), null);
  assert.equal(safeLink('https://evilshipito.com/', ['shipito.com']), null);
  assert.equal(safeLink('https://user:pw@www.shipito.com/', ['shipito.com']), null);
  assert.equal(safeLink('https://www.shipito.com/en/', ['shipito.com']), 'https://www.shipito.com/en/');
});
test('rel is noopener noreferrer nofollow', () => assert.equal(REL, 'noopener noreferrer nofollow'));
test('every new-tab link in the page script uses REL', () => {
  const blanks = JS.match(/target\s*=\s*'_blank'/g) || [];
  assert.ok(blanks.length >= 1);
  assert.equal((JS.match(/\.rel\s*=\s*REL/g) || []).length, blanks.length);
  assert.ok(!/rel\s*=\s*'noopener nofollow'/.test(JS));
});
test('external links in the page script go through safeLink or fixed sources', () => {
  for (const m of JS.matchAll(/\bext\(([^)]*)\)/g)) if (!/^text, href/.test(m[1])) assert.ok(/, (pu|pr|u|site)\b/.test(m[1]) || /t, u$/.test(m[1]), m[1]);
});
test('page script never uses innerHTML except for the static nav', () => {
  const uses = JS.match(/innerHTML/g) || [];
  assert.equal(uses.length, 1); assert.match(JS, /\$\('#nav'\)\.innerHTML = NAV;/);
});
test('page script never uses insertAdjacentHTML, document.write or eval', () => assert.ok(!/insertAdjacentHTML|document\.write|eval\(|new Function/.test(JS + MODEL)));
test('page has no inline scripts, handlers or styles (CSP)', () => {
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(HTML));
  assert.ok(!/\son[a-z]+\s*=/.test(HTML));
  assert.ok(!/\sstyle\s*=/.test(HTML));
});
test('static links in the page html that open a new tab carry the right rel', () => {
  for (const m of HTML.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)) assert.match(m[0], /rel="noopener noreferrer nofollow"/);
});
test('safety sources are https', () => SAFETY_SOURCES.forEach(([, u]) => assert.equal(new URL(u).protocol, 'https:')));

// ---------- claims and tone ----------
test('the notice says Landed does not ship, insure or endorse, and the buyer contracts directly', () => {
  assert.match(NOTICE, /does not ship, hold, forward or insure/); assert.match(NOTICE, /does not endorse/); assert.match(NOTICE, /contract with the service directly/); assert.match(NOTICE, /no affiliate/);
});
test('the notice is placed in the page as an always visible note', () => { assert.match(HTML, /id="notice" role="note"/); assert.match(JS, /\$\('#notice'\)\.textContent = NOTICE/); });
test('no affirmative claim that Landed or "we" ship, insure or endorse, in data, copy or page', () => {
  for (const t of [RAW, HTML, ...PAGE_COPY]) assert.ok(!CLAIM_RE.test(t), String(t.match(CLAIM_RE)));
});
test('no text recommends undervaluing or gift labels', () => {
  for (const t of [RAW, ...PAGE_COPY]) assert.ok(!/(mark|label|declare)\s+(it\s+)?as\s+a\s+gift\s+to|declare\s+a\s+lower|under-?declare\s+to\s+save/i.test(t));
  assert.ok(DO.some((t) => /true contents and the true value/.test(t)));
});
test('worked example uses placeholders only, no figures', () => EXAMPLE.flat().concat(EXAMPLE_NOTE).forEach((t) => assert.ok(!/\d/.test(t), t)));
test('five steps in the flow, ending at the door', () => { assert.equal(STEPS.length, 5); assert.match(STEPS[4][0], /door/); });
test('safety advice covers card or PayPal, domains, KYC and insurance', () => {
  const all = [...PICK, ...SCAMS, ...DO].join(' ');
  for (const w of ['PayPal', 'domain', 'KYC', 'Insure', 'personal bank account']) assert.ok(all.includes(w), w);
});
test('report uses the contact line, not an invented email', () => {
  assert.match(HTML, /id="contactLine"/); assert.match(JS, /from '\.\/common\.js'/);
  assert.ok(!/mailto:|@[a-z0-9-]+\.[a-z]/i.test(HTML + REPORT));
});
test('no em dashes in any file of this feature', () => { for (const t of [HTML, JS, MODEL, LIB, DOC, CSS_BLOCK]) assert.ok(!/\u2014/.test(t)); });
test('css block is clearly marked', () => assert.ok(CSS_BLOCK.length > 100));

// ---------- API handler ----------
function h() {
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  const bad = (m, status = 400) => Object.assign(new Error(m), { status });
  let throttled = 0; const throttle = async () => { throttled++; };
  return { ...forwarderHandlers({ json, bad, throttle }), count: () => throttled };
}
test('GET /api/forwarders returns verified services and the rejected list', async () => {
  const x = h(), r = await x.forwarders(new Request('http://localhost/api/forwarders'), {}), j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.services.length, SERVICES.length); assert.ok(j.services.every((s) => s.verified)); assert.ok(j.rejected.length >= 1); assert.equal(x.count(), 1);
});
test('POST to /api/forwarders is refused', async () => {
  await assert.rejects(h().forwarders(new Request('http://localhost/api/forwarders', { method: 'POST', body: '{}' }), {}), (e) => e.status === 405);
});
test('router patch is documented, not applied by this feature', () => {
  assert.match(DOC, /import \{ forwarderHandlers \} from '\.\/forwarders\.js';/);
  assert.match(DOC, /Object\.assign\(handlers, forwarderHandlers\(\{ json, bad, throttle \}\)\);/);
});

// ---------- customs text by destination ----------
test('customs text for India is the researched entry text', () => S.forEach((s) => assert.equal(customsText(s, 'IN'), s.customs)));
test('customs text outside India never shows Indian KYC or IGST rules', () => {
  for (const d of ['GB', 'AE', 'DE', 'AU', 'US', 'OTHER']) S.forEach((s) => { const t = customsText(s, d); assert.ok(!/IGST|KYC|India/.test(t), d + ' ' + t); assert.match(t, /not researched/); });
});
test('customs text names the chosen country, or says your country for OTHER', () => {
  assert.match(customsText(S[0], 'GB'), /United Kingdom/); assert.match(customsText(S[0], 'OTHER'), /your country/);
});
test('page has a generic section for other destinations', () => {
  assert.match(HTML, /id="otherDest"/); assert.match(OTHER_DEST, /only Indian customs rules were researched/); assert.ok(!CLAIM_RE.test(OTHER_DEST) && !/—/.test(OTHER_DEST));
});
test('the page script uses customsText for the customs row', () => assert.match(JS, /customsText\(s, dest\)/));
