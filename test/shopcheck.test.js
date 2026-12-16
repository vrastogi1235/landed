import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseShopInput, registrable, assess, checkShop, shopHandlers, HEADLINES, CANNOT_PROVE, HELP, REPLICA, CHEAP_TLDS } from '../lib/shopcheck.js';
import { lookupDomain, parseRdap, rdapCache, RDAP_SERVERS } from '../lib/rdap.js';

const NOW = Date.parse('2026-12-16T00:00:00Z');
const ago = (days) => new Date(NOW - days * 86400000).toISOString();
const found = (days, extra = {}) => async () => ({ status: 'found', created: ago(days), registrar: 'Example Registrar', ...extra });
const ids = (r) => r.signals.map((s) => s.id);
const run = (input, lookup = found(4000), more = {}) => checkShop({ input, ...more }, { lookup, now: NOW });

// ---------- parsing ----------
const parses = [
  ['https://www.flipkart.com/item/p/123', 'flipkart.com'],
  ['flipkart.com', 'flipkart.com'],
  ['WWW.Amazon.IN/dp/B0', 'amazon.in'],
  ['shop.example.co.in/x', 'example.co.in'],
  ['a.b.example.co.uk', 'example.co.uk'],
  ['http://deals.example.com:8080/x?y=1', 'example.com'],
  ['example.shop', 'example.shop'],
];
for (const [inp, reg] of parses) test(`parse: ${inp} -> ${reg}`, () => assert.equal(parseShopInput(inp).registrable, reg));

test('parse: a plain shop name is treated as a name', () => assert.deepEqual(parseShopInput('Croma'), { name: 'Croma' }));
test('parse: empty input is an error', () => assert.ok(parseShopInput('  ').error));
test('parse: javascript and ftp addresses are refused', () => { assert.ok(parseShopInput('javascript://x.com').error); assert.ok(parseShopInput('ftp://x.com').error); });
test('parse: http is recorded as not https', () => assert.equal(parseShopInput('http://x.com').https, false));
test('parse: IP addresses are recognised', () => assert.equal(parseShopInput('http://10.0.0.1/x').ip, true));
test('parse: punycode and non-English letters are flagged', () => { assert.equal(parseShopInput('xn--pple-43d.com').nonAscii, true); assert.equal(parseShopInput('https://аpple.com').nonAscii, true); });
test('registrable: two-level suffixes keep three labels', () => { assert.equal(registrable('a.shop.co.in'), 'shop.co.in'); assert.equal(registrable('x.y.com'), 'y.com'); });

// ---------- verdicts ----------
test('official domain: good sign, no age lookup, never called "safe"', async () => {
  let called = 0;
  const r = await run('https://www.flipkart.com/x', async () => { called++; return {}; });
  assert.equal(r.verdict, 'official'); assert.equal(called, 0); assert.ok(ids(r).includes('official'));
  assert.ok(!/\bsafe\b/i.test(r.headline));
});
test('official subdomain still counts as official', async () => assert.equal((await run('seller.amazon.in')).verdict, 'official'));
test('official short-link domain says it can point to any seller', async () => assert.ok(ids(await run('https://amzn.to/abc')).includes('official_short')));
test('same name, different ending is a red flag', async () => { const r = await run('flipkart.shop'); assert.equal(r.verdict, 'red_flags'); assert.ok(ids(r).includes('other_ending')); });
test('one-letter typo of a long name is a red flag', async () => assert.ok(ids(await run('myntraa.com')).includes('typo')));
test('digit swap (amaz0n) is a red flag', async () => assert.ok(ids(await run('amaz0n.in')).includes('typo')));
test('digit swap inside a longer name (amaz0n-deals) is a red flag', async () => assert.ok(ids(await run('amaz0n-deals.in')).includes('brand_deal')));
test('rn for m swap is caught', async () => assert.ok(ids(await run('arnazon.com')).includes('typo')));
test('short real words one letter off are NOT called typos (chroma vs croma)', async () => assert.ok(!ids(await run('chroma.com')).includes('typo')));
test('brand word plus sale word is a red flag', async () => assert.ok(ids(await run('flipkart-bigbillion-sale.com')).includes('brand_deal')));
test('brand word alone is only a warning', async () => { const r = await run('samsungcases.com'); assert.ok(ids(r).includes('brand_word')); assert.equal(r.verdict, 'caution'); });
test('a brand word hidden inside a longer word is not flagged (pineapple)', async () => assert.equal((await run('pineapple.com')).verdict, 'no_red_flags'));
test('a sale word as the whole site is a warning', async () => assert.ok(ids(await run('megadiscount.com')).includes('deal_word')));
test('cheap endings are a warning, not a red flag', async () => { const r = await run('myshoes.xyz'); assert.ok(ids(r).includes('cheap_tld')); assert.equal(r.verdict, 'caution'); });
test('link shorteners are a warning and are not looked up', async () => { let c = 0; const r = await run('bit.ly/abc', async () => { c++; return {}; }); assert.ok(ids(r).includes('shortener')); assert.equal(c, 0); });
test('IP address hosts are red flags', async () => assert.equal((await run('http://192.168.1.1/shop')).verdict, 'red_flags'));
test('http without https is a warning', async () => assert.ok(ids(await run('http://oldshop.com')).includes('no_https')));
test('homograph addresses are red flags', async () => assert.ok(ids(await run('xn--pple-43d.com')).includes('homograph')));
test('an old ordinary domain gets "no red flags", with the not-proof headline', async () => { const r = await run('someoldshop.com'); assert.equal(r.verdict, 'no_red_flags'); assert.match(r.headline, /not proof/); });

// ---------- domain age ----------
test('age: under 90 days is red and names the date and registrar', async () => { const r = await run('newshop.com', found(20)); const s = r.signals.find((x) => x.id === 'age_new'); assert.ok(s); assert.match(s.text, /20 days/); assert.match(s.text, /Example Registrar/); });
test('age: under a year is a warning', async () => assert.ok(ids(await run('newshop.com', found(200))).includes('age_young')));
test('age: old domains are only a note, and say it is not proof', async () => { const s = (await run('newshop.com', found(3000))).signals.find((x) => x.id === 'age_old'); assert.match(s.text, /not proof/); });
test('age: privacy-redacted owner is called normal', async () => assert.ok(ids(await run('newshop.com', found(3000, { redacted: true }))).includes('redacted')));
test('age: registry has no record is a warning (likely a typo), not a red flag', async () => { const r = await run('ghost.com', async () => ({ status: 'not_found', tld: 'com' })); assert.ok(ids(r).includes('age_missing')); assert.equal(r.verdict, 'caution'); });

// ---------- platforms and subdomains ----------
test('platform: a Shopify store is a warning and the platform age is never looked up', async () => { let c = 0; const r = await run('https://cool-gadgets.myshopify.com', async () => { c++; return {}; }); assert.ok(ids(r).includes('platform')); assert.equal(c, 0); assert.notEqual(r.verdict, 'no_red_flags'); });
test('platform: brand plus sale word in the store name is red', async () => assert.equal((await run('flipkart-sale.myshopify.com')).verdict, 'red_flags'));
test('platform: brand name as the store name is red', async () => assert.ok(ids(await run('amazon.myshopify.com')).includes('other_ending')));
test('platform: an Instagram page is judged by its handle', async () => { const r = await run('https://www.instagram.com/iphone_sale_offer'); assert.ok(ids(r).includes('platform')); assert.equal(r.verdict, 'red_flags'); });
test('platform: Google Sites is matched on the host', async () => { let c = 0; const r = await run('https://sites.google.com/view/shop', async () => { c++; return {}; }); assert.ok(ids(r).includes('platform')); assert.equal(c, 0); });
test('platform: wa.me is a platform, not a shortener', async () => { const r = await run('https://wa.me/919999999999'); assert.ok(ids(r).includes('platform')); assert.ok(!ids(r).includes('shortener')); });
test('subdomain: flipkart.com.offer-zone.xyz is red even if the domain is old', async () => { const r = await run('https://flipkart.com.offer-zone.xyz/item'); assert.ok(ids(r).includes('brand_in_subdomain')); assert.equal(r.verdict, 'red_flags'); });
test('subdomain: a brand word in the subdomain is red', async () => assert.ok(ids(await run('amazon-india.deals-hub.com')).includes('brand_in_subdomain')));
test('subdomain: an ordinary subdomain of an ordinary site is not flagged', async () => assert.equal((await run('shop.someoldshop.com')).verdict, 'no_red_flags'));
test('parse: subdomain and first path segment are kept', () => { const p = parseShopInput('https://a.b.example.com/Page/x'); assert.equal(p.sub, 'a.b'); assert.equal(p.page, 'page'); });
test('official list holds no domain twice', () => { const all = JSON.parse(readFileSync(new URL('../data/official-domains.json', import.meta.url), 'utf8')).shops.flatMap((s) => s.domains); assert.equal(new Set(all).size, all.length); });
test('age: unsupported ending is said plainly, not guessed', async () => { const r = await run('shop.de', async () => ({ status: 'unsupported', reason: 'Registration dates for .de are not published through RDAP, so we cannot show this domain\'s age.' })); assert.ok(ids(r).includes('age_unsupported')); assert.equal(r.verdict, 'no_red_flags'); });
test('age: registry error does not turn into a verdict', async () => { const r = await run('shop.com', async () => ({ status: 'error', reason: 'registry did not answer in time' })); assert.equal(r.verdict, 'no_red_flags'); assert.ok(ids(r).includes('age_error')); });
test('age: found without a date says so', async () => assert.ok(ids(await run('shop.com', async () => ({ status: 'found', created: null }))).includes('age_unknown')));

// ---------- price and wording ----------
test('price 70% below usual is a red flag', async () => assert.ok(ids(await run('oldshop.com', found(4000), { price: 3000, typicalPrice: 10000 })).includes('price_implausible')));
test('price 45% below usual is a warning', async () => assert.ok(ids(await run('oldshop.com', found(4000), { price: 5500, typicalPrice: 10000 })).includes('price_low')));
test('price 20% below usual raises nothing', async () => assert.equal((await run('oldshop.com', found(4000), { price: 8000, typicalPrice: 10000 })).verdict, 'no_red_flags'));
test('bad price numbers are ignored, not crashed on', async () => assert.equal((await run('oldshop.com', found(4000), { price: 'abc', typicalPrice: -1 })).verdict, 'no_red_flags'));
for (const w of ['First Copy Nike shoes', 'replica watch', '7A quality bag', 'master copy', '1st-copy airpods']) test(`replica wording is a red flag: ${w}`, () => assert.ok(REPLICA.test(w)));
test('replica wording in the product title makes the verdict red', async () => assert.equal((await run('oldshop.com', found(4000), { product: 'Rolex first copy' })).verdict, 'red_flags'));
test('ordinary titles are not mistaken for replicas', () => assert.ok(!REPLICA.test('Apple iPhone 17 256GB Black')));

// ---------- names ----------
test('name: a known marketplace name is only a note, asking for the address', async () => { const r = await run('Flipkart'); assert.ok(ids(r).includes('name_known')); });
test('name: trust words are a warning', async () => assert.ok(ids(await run('Genuine Official Store')).includes('trust_word')));
test('name: unknown names are a note', async () => assert.ok(ids(await run('Ravi Mobiles Corner')).includes('name_unknown')));

// ---------- output contract ----------
test('every result carries the cannot-prove line and official help contacts', async () => {
  const r = await run('oldshop.com');
  assert.equal(r.cannotProve, CANNOT_PROVE); assert.match(r.cannotProve, /cannot prove/);
  assert.ok(r.help.some((h) => /1930/.test(h.label))); assert.ok(r.help.some((h) => /1915/.test(h.label)));
  for (const h of HELP) assert.match(h.href, /^https:\/\/[a-z.]+\.gov\.in\//);
});
test('no headline ever claims a shop is safe or trusted', () => { for (const h of Object.values(HEADLINES)) assert.ok(!/\b(safe|trusted|legit|verified)\b/i.test(h.replace(/not proof/, ''))); });
test('bad input throws a 400', async () => { await assert.rejects(checkShop({ input: '' }), (e) => e.status === 400); });
test('cheap TLD list contains the two Which? names', () => { assert.ok(CHEAP_TLDS.has('xyz')); assert.ok(CHEAP_TLDS.has('shop')); });

// ---------- RDAP ----------
const rdapBody = { events: [{ eventAction: 'registration', eventDate: '2026-11-01T10:00:00Z' }, { eventAction: 'expiration', eventDate: '2027-11-01T10:00:00Z' }],
  entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['version', {}, 'text', '4.0'], ['fn', {}, 'text', 'GoodReg Inc']]] }], remarks: [{ title: 'REDACTED FOR PRIVACY' }] };
test('rdap: parses registration, expiry, registrar and redaction', () => assert.deepEqual(parseRdap(rdapBody), { created: '2026-11-01T10:00:00.000Z', expires: '2027-11-01T10:00:00.000Z', registrar: 'GoodReg Inc', redacted: true }));
test('rdap: parse survives an empty object', () => assert.deepEqual(parseRdap({}), { created: null, expires: null, registrar: null, redacted: false }));
test('rdap: queries only the fixed server for the ending, with the domain in the path', async () => {
  let url; const r = await lookupDomain('example.com', { fetchFn: async (u) => { url = u; return new Response(JSON.stringify(rdapBody), { status: 200 }); }, cache: rdapCache() });
  assert.equal(url, RDAP_SERVERS.com + 'domain/example.com'); assert.equal(r.status, 'found'); assert.equal(r.registrar, 'GoodReg Inc');
});
test('rdap: unsupported endings make no request', async () => { let c = 0; const r = await lookupDomain('shop.de', { fetchFn: async () => { c++; }, cache: rdapCache() }); assert.equal(r.status, 'unsupported'); assert.equal(c, 0); });
test('rdap: invalid names make no request', async () => { for (const d of ['../etc', 'a b.com', 'x', 'evil.com/../../', 'аpple.com']) assert.equal((await lookupDomain(d, { fetchFn: async () => { throw new Error('no'); }, cache: rdapCache() })).status, 'error'); });
test('rdap: 404 means not found, and is cached', async () => { let c = 0; const cache = rdapCache(); const f = async () => { c++; return new Response('', { status: 404 }); }; await lookupDomain('gone.com', { fetchFn: f, cache }); const r = await lookupDomain('gone.com', { fetchFn: f, cache }); assert.equal(r.status, 'not_found'); assert.equal(c, 1); });
test('rdap: errors are not cached, so a retry can work', async () => { let c = 0; const cache = rdapCache(); const f = async () => { c++; return new Response('', { status: 503 }); }; await lookupDomain('x.com', { fetchFn: f, cache }); await lookupDomain('x.com', { fetchFn: f, cache }); assert.equal(c, 2); });
test('rdap: a slow registry times out cleanly', async () => { const r = await lookupDomain('slow.com', { timeoutMs: 20, cache: rdapCache(), fetchFn: (u, o) => new Promise((_, rej) => o.signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' })))) }); assert.equal(r.status, 'error'); assert.match(r.reason, /in time/); });
test('rdap: refuses redirects', async () => { let opts; await lookupDomain('r.com', { fetchFn: async (u, o) => { opts = o; return new Response('{}'); }, cache: rdapCache() }); assert.equal(opts.redirect, 'error'); });
test('rdap: cache expires after a day', async () => { let t = 0; const cache = rdapCache({ now: () => t }); cache.set('a', { status: 'found' }); t = 23 * 3600e3; assert.ok(cache.get('a')); t = 25 * 3600e3; assert.equal(cache.get('a'), null); });

// ---------- handler ----------
const deps = { json: (b, s = 200) => ({ status: s, body: b }), bad: (m, s = 400) => Object.assign(new Error(m), { status: s }), body: async (req) => JSON.parse(await req.text()), throttle: async () => {}, lookup: found(4000) };
test('handler: POST returns a verdict', async () => { const r = await shopHandlers(deps).shopcheck(new Request('http://x/api/shopcheck', { method: 'POST', body: '{"input":"flipkart.shop"}' }), {}); assert.equal(r.body.verdict, 'red_flags'); });
test('handler: GET is refused', async () => { await assert.rejects(shopHandlers(deps).shopcheck(new Request('http://x/api/shopcheck'), {}), (e) => e.status === 405); });
test('handler: throttle runs before any work', async () => { const d = { ...deps, throttle: async () => { throw Object.assign(new Error('Too many'), { status: 429 }); } }; await assert.rejects(d && shopHandlers(d).shopcheck(new Request('http://x/api/shopcheck', { method: 'POST', body: '{"input":"a.com"}' }), {}), (e) => e.status === 429); });

// ---------- house rules for the new files ----------
const NEW = ['lib/shopcheck.js', 'lib/rdap.js', 'lib/decide.js', 'lib/watch.js', 'lib/value.js', 'public/shop-check.html', 'public/shop-check.js', 'public/decide.html', 'public/decide.js', 'public/watch.html', 'public/watch.js', 'public/value-ui.js',
  'data/official-domains.json', 'data/rdap-bootstrap.json', 'data/warranty-facts.json', 'docs/PAIN-POINTS.md', 'docs/VALUE-PROP.md', 'scripts/watch-alerts.mjs'];
test('no em dashes in any of the new files', () => { for (const f of NEW) assert.ok(!readFileSync(new URL('../' + f, import.meta.url), 'utf8').includes('—'), f); });
test('new pages have no inline scripts or handlers (CSP)', () => { for (const f of NEW.filter((x) => x.endsWith('.html'))) { const t = readFileSync(new URL('../' + f, import.meta.url), 'utf8'); assert.ok(!/<script(?![^>]*\bsrc=)/i.test(t), f); assert.ok(!/\son[a-z]+=/i.test(t), f); } });
test('new page scripts never use innerHTML with server data', () => { for (const f of ['public/shop-check.js', 'public/decide.js', 'public/watch.js', 'public/value-ui.js']) { const t = readFileSync(new URL('../' + f, import.meta.url), 'utf8'); assert.ok(!/innerHTML\s*=(?!\s*NAV\b)/.test(t), f); } });
