// Browser extension: manifest, page extraction, domain matching, the extcheck/extconfig API, the zip, and the public pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { inflateRawSync } from 'node:zlib';
import '../extension/src/core.js';
import '../extension/src/extract.js';
import '../extension/src/view.js';
import { extHandlers, cleanCheck, corsHeaders, allowedOrigins, extLimits } from '../lib/ext.js';
import { route } from '../lib/router.js';
import { getStore } from '../lib/store.js';
import { signToken, verifyToken } from '../lib/plans.js';
import { SECURITY_HEADERS } from '../lib/security.js';
import { zip, extensionFiles } from '../scripts/pack-extension.mjs';
import { crc32 } from '../scripts/make-icons.mjs';
import { installButton, pickExtensionId } from '../public/extension-model.js';

globalThis.fetch = async () => { throw new Error('no network in tests'); }; // FX falls back to the bundled sample rates
const X = globalThis.LandedExt;
const read = (p) => readFileSync(p, 'utf8');
const MANIFEST = JSON.parse(read('extension/manifest.json'));
const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const EXT_TEXT = walk('extension').filter((f) => !f.endsWith('.png')).map((f) => [f, read(f)]);

// ------------------------------------------------------------------ manifest
test('manifest is valid MV3 with a service worker, popup, options page and all four icons', () => {
  assert.equal(MANIFEST.manifest_version, 3);
  assert.match(MANIFEST.version, /^\d+\.\d+\.\d+$/);
  assert.equal(MANIFEST.version, X.VERSION);
  assert.equal(MANIFEST.background.service_worker, 'background.js');
  assert.equal(MANIFEST.action.default_popup, 'popup.html');
  assert.equal(MANIFEST.options_page, 'options.html');
  for (const s of ['16', '32', '48', '128']) {
    const b = readFileSync('extension/' + MANIFEST.icons[s]);
    assert.deepEqual([...b.subarray(1, 4)].map((c) => String.fromCharCode(c)).join(''), 'PNG');
    assert.equal(b.readUInt32BE(16), Number(s)); // IHDR width
  }
  assert.ok(MANIFEST.description.length <= 132); // store limit for the manifest description
});
test('manifest asks only for storage, and host access only to the Landed API', () => {
  assert.deepEqual(MANIFEST.permissions, ['storage']);
  assert.deepEqual(MANIFEST.host_permissions, ['https://landed-wheat.vercel.app/*']);
  for (const p of ['tabs', 'history', 'cookies', 'webRequest', 'scripting', 'activeTab', '<all_urls>', 'clipboardRead']) assert.ok(!JSON.stringify(MANIFEST).includes(`"${p}"`), p);
});
test('content scripts run only on the supported shop domains, derived from the shared list', () => {
  assert.deepEqual(MANIFEST.content_scripts[0].matches, X.matchPatterns());
  assert.ok(MANIFEST.content_scripts[0].matches.every((m) => /^https:\/\/\*\.[a-z.]+\/\*$/.test(m)));
  assert.deepEqual(MANIFEST.content_scripts[0].js, ['src/core.js', 'src/extract.js', 'src/view.js', 'content.js']);
});
test('only the Landed site can message the extension from a web page', () => {
  assert.deepEqual(MANIFEST.externally_connectable, { matches: ['https://landed-wheat.vercel.app/*'] });
});
test('extension pages have a strict CSP and every file the manifest names exists', () => {
  assert.match(MANIFEST.content_security_policy.extension_pages, /^script-src 'self'; object-src 'none'/);
  for (const f of [MANIFEST.background.service_worker, MANIFEST.action.default_popup, MANIFEST.options_page, ...MANIFEST.content_scripts[0].js]) assert.ok(statSync('extension/' + f).isFile(), f);
});
test('no remote code: no eval, no Function(), no remote script tags, no inline scripts or handlers', () => {
  for (const [f, t] of EXT_TEXT) {
    assert.ok(!/\beval\s*\(|new Function\s*\(|setTimeout\(\s*['"`]|importScripts\(\s*['"]https?:/.test(t), f);
    assert.ok(!/<script[^>]+src=["']https?:/i.test(t), f);
    if (f.endsWith('.html')) { assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(t), f); assert.ok(!/\son\w+\s*=/.test(t), f); }
    assert.ok(!/\.innerHTML\s*=|insertAdjacentHTML|document\.write/.test(t), f);
  }
});
test('the only network address in the extension is the Landed API', () => {
  const urls = EXT_TEXT.flatMap(([, t]) => t.match(/https?:\/\/[a-z0-9.-]+/gi) || []);
  assert.ok(urls.length > 0);
  for (const u of urls) assert.ok(['https://landed-wheat.vercel.app'].includes(u), u);
});
test('no secret ever ships in the extension or the zip', () => {
  const SECRET = /sk_(test|live)_|rk_(test|live)_|sb_secret_|service_role|SERPAPI_KEY\s*[:=]\s*['"]\w|ANTHROPIC_API_KEY|api_key=|AKIA[0-9A-Z]{16}|-----BEGIN|APP_SECRET|eyJ[\w-]{10,}\.eyJ/;
  for (const [f, t] of EXT_TEXT) assert.ok(!SECRET.test(t), f);
  assert.ok(!SECRET.test(readFileSync('public/downloads/landed-extension.zip').toString('latin1')));
});
test('the content script uses a closed Shadow DOM and only textContent for server text', () => {
  const c = read('extension/content.js');
  assert.match(c, /attachShadow\(\{ mode: 'closed' \}\)/);
  assert.ok(!/innerHTML/.test(c));
  assert.match(c, /window\.top !== window/);
});

// ------------------------------------------------------------------ extraction from 12 shop layouts
// Minimal stand-in for what content.js collects from the DOM.
const dec = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function htmlToParts(html, shop) {
  const jsonld = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  const meta = {};
  for (const [tag] of html.matchAll(/<meta\s[^>]*>/gi)) { const k = tag.match(/(?:property|name)=["']([^"']+)["']/i)?.[1], v = tag.match(/content=["']([^"']*)["']/i)?.[1]; if (k && v != null) meta[k] = dec(v); }
  const micro = {};
  if (/itemtype=["'][^"']*schema\.org\/Product/i.test(html)) for (const m of html.matchAll(/<[a-z]+[^>]*itemprop=["'](\w+)["']([^>]*)>([^<]*)/gi)) { if (!(m[1] in micro)) micro[m[1]] = dec(m[2].match(/content=["']([^"']*)["']/i)?.[1] ?? m[3].trim()); }
  const sel = (s) => { if (!s) return null; const kind = s[0] === '#' ? 'id' : 'class', name = s.slice(1).replace(/[-]/g, '\\-');
    const m = html.match(new RegExp(`<[a-z0-9]+[^>]*\\b${kind}=["'](?:[^"']*\\s)?${name}(?:\\s[^"']*)?["'][^>]*>([\\s\\S]*?)</`, 'i')); return m ? dec(m[1].replace(/<[^>]+>/g, ' ').trim()) : null; };
  return { jsonld, meta, micro, title: sel(shop.title), price: sel(shop.price) };
}
const extract = (host, html) => { const shop = X.matchShop(host); return X.extractProduct(htmlToParts(html, shop), shop); };
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;

const PAGES = [
  ['amazon.in visible markup, Indian digit grouping', 'www.amazon.in', `<span id="productTitle" class="a-size-large">  Sony WH-1000XM5 Wireless Headphones, Black </span><span class="a-price"><span class="a-offscreen">₹29,990.00</span></span>`,
    { title: 'Sony WH-1000XM5 Wireless Headphones, Black', price: 29990, currency: 'INR', source: 'visible' }],
  ['amazon.com visible markup, dollar sign', 'www.amazon.com', `<h1><span id="productTitle">Apple AirPods Pro (2nd Generation)</span></h1><span class="a-offscreen">$189.99</span>`,
    { title: 'Apple AirPods Pro (2nd Generation)', price: 189.99, currency: 'USD' }],
  ['flipkart JSON-LD array', 'www.flipkart.com', ld([{ '@type': 'BreadcrumbList' }, { '@context': 'https://schema.org', '@type': 'Product', name: 'SAMSUNG Galaxy S25 (Navy, 256 GB)', brand: { '@type': 'Brand', name: 'SAMSUNG' }, offers: { '@type': 'Offer', price: 80999, priceCurrency: 'INR' } }]),
    { title: 'SAMSUNG Galaxy S25 (Navy, 256 GB)', brand: 'SAMSUNG', price: 80999, currency: 'INR', source: 'jsonld' }],
  ['croma JSON-LD @graph with gtin13', 'www.croma.com', ld({ '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage' }, { '@type': 'Product', name: 'Apple iPhone 16 128GB Black', brand: 'Apple', gtin13: '0195949822278', model: 'MYE73HN/A', offers: [{ '@type': 'Offer', price: '79900.00', priceCurrency: 'INR' }] }] }),
    { title: 'Apple iPhone 16 128GB Black', brand: 'Apple', gtin: '0195949822278', model: 'MYE73HN/A', price: 79900, currency: 'INR' }],
  ['bestbuy JSON-LD with an offers array and sku', 'www.bestbuy.com', ld({ '@type': 'Product', name: 'Nintendo Switch 2', brand: { name: 'Nintendo' }, mpn: 'HEGSKAAAA', offers: [{ '@type': 'Offer', priceCurrency: 'USD', price: 449.99 }] }),
    { title: 'Nintendo Switch 2', brand: 'Nintendo', model: 'HEGSKAAAA', price: 449.99, currency: 'USD' }],
  ['walmart JSON-LD with priceSpecification', 'www.walmart.com', ld({ '@type': ['Product'], name: 'Instant Pot Duo 7-in-1, 6 Quart', offers: { '@type': 'Offer', priceSpecification: { price: 79, priceCurrency: 'USD' } } }),
    { title: 'Instant Pot Duo 7-in-1, 6 Quart', price: 79, currency: 'USD' }],
  ['ebay microdata', 'www.ebay.com', `<div itemscope itemtype="https://schema.org/Product"><h1 itemprop="name">Canon EOS R50 Mirrorless Camera Body</h1><span itemprop="price" content="579.00">US $579.00</span><meta itemprop="priceCurrency" content="USD"><span itemprop="brand">Canon</span></div>`,
    { title: 'Canon EOS R50 Mirrorless Camera Body', brand: 'Canon', price: 579, currency: 'USD', source: 'microdata' }],
  ['currys OpenGraph product meta', 'www.currys.co.uk', `<meta property="og:type" content="product"><meta property="og:title" content="DYSON V15 Detect Absolute Cordless Vacuum"><meta property="product:price:amount" content="599.00"><meta property="product:price:currency" content="GBP">`,
    { title: 'DYSON V15 Detect Absolute Cordless Vacuum', price: 599, currency: 'GBP', source: 'meta' }],
  ['argos AggregateOffer lowPrice', 'www.argos.co.uk', ld({ '@type': 'Product', name: 'Ninja Air Fryer AF100UK', offers: { '@type': 'AggregateOffer', lowPrice: '99.99', priceCurrency: 'GBP' } }),
    { title: 'Ninja Air Fryer AF100UK', price: 99.99, currency: 'GBP' }],
  ['mediamarkt European number format', 'www.mediamarkt.de', ld({ '@type': 'Product', name: 'LG OLED55C47LA 55 Zoll', offers: { price: '1.299,00', priceCurrency: 'EUR' } }),
    { title: 'LG OLED55C47LA 55 Zoll', price: 1299, currency: 'EUR' }],
  ['noon AED JSON-LD nested in mainEntity', 'www.noon.com', ld({ '@type': 'ItemPage', mainEntity: { '@type': 'Product', name: 'Apple Watch Series 10 GPS 42mm', offers: { price: 1599, priceCurrency: 'AED' } } }),
    { title: 'Apple Watch Series 10 GPS 42mm', price: 1599, currency: 'AED' }],
  ['reliance digital: og:title plus visible rupee price', 'www.reliancedigital.in', `<meta property="og:type" content="og:product"><meta property="og:title" content="OnePlus 13 5G 256 GB, Black Eclipse"><span class="pdp__offerPrice">₹69,999.00</span><h1 class="pdp__title">OnePlus 13 5G 256 GB, Black Eclipse</h1>`,
    { title: 'OnePlus 13 5G 256 GB, Black Eclipse', price: 69999, currency: 'INR' }],
];
for (const [name, host, html, want] of PAGES) test('extracts the product: ' + name, () => {
  const p = extract(host, html);
  assert.ok(p, 'no product found');
  for (const [k, v] of Object.entries(want)) assert.equal(p[k], v, k);
});
test('a search page, a category page and a page with broken JSON-LD give no product', () => {
  assert.equal(extract('www.amazon.in', '<div class="s-result-item">Sony headphones ₹29,990</div>'), null);
  assert.equal(extract('www.flipkart.com', ld({ '@type': 'ItemList', itemListElement: [] }) + '<meta property="og:title" content="Mobiles">'), null);
  assert.equal(extract('www.croma.com', '<script type="application/ld+json">{ not json</script>'), null);
});
test('a product with an unsupported currency keeps its name but has no price, never a relabelled one', () => {
  const p = extract('www.ebay.com', ld({ '@type': 'Product', name: 'Lego Technic 42143', offers: { price: 499, priceCurrency: 'CAD' } }));
  assert.equal(p.title, 'Lego Technic 42143'); assert.equal(p.price, null); assert.equal(p.currency, null);
});
test('structured data wins over visible markup', () => {
  const p = extract('www.amazon.in', ld({ '@type': 'Product', name: 'Exact Name From Data', offers: { price: 100, priceCurrency: 'INR' } }) + '<span id="productTitle">Visible Name</span><span class="a-offscreen">₹999</span>');
  assert.equal(p.title, 'Exact Name From Data'); assert.equal(p.price, 100);
});

// ------------------------------------------------------------------ price and currency parsing
const PRICES = [['₹1,29,999.00', 'INR', 129999, 'INR'], ['$1,299.00', 'USD', 1299, 'USD'], ['1.299,00 €', 'EUR', 1299, 'EUR'], ['1 299,00 €', 'EUR', 1299, 'EUR'], ['£12,50', 'GBP', 12.5, 'GBP'],
  ['AED 1,599', 'AED', 1599, 'AED'], ['Rs. 499', 'INR', 499, 'INR'], ['US $579.00', 'USD', 579, 'USD'], ['2499', 'INR', 2499, 'INR']];
for (const [t, shopCur, amount, cur] of PRICES) test(`parses the price "${t}"`, () => assert.deepEqual(X.parsePrice(t, null, shopCur), { amount, currency: cur }));
test('a bare $ outside a US shop is not guessed, and zero or junk is no price', () => {
  assert.equal(X.parsePrice('$499', null, 'AED'), null);
  assert.equal(X.parsePrice('free', null, 'INR'), null);
  assert.equal(X.parsePrice('0.00', null, 'INR'), null);
});

// ------------------------------------------------------------------ domain matching
for (const h of ['www.amazon.in', 'amazon.in', 'm.amazon.com', 'www.flipkart.com', 'dl.flipkart.com', 'WWW.CURRYS.CO.UK', 'www.noon.com.'])
  test('supports ' + h, () => assert.ok(X.matchShop(h)));
for (const h of ['amazon.in.evil.com', 'evil-amazon.in', 'amaz0n.in', 'amazon.com.br', 'flipkart.co', 'xn--amazon-xyz.in', 'notamazon.in', 'amazon.in@evil.com', '', 'localhost'])
  test('refuses lookalike or unsupported host ' + JSON.stringify(h), () => assert.equal(X.matchShop(h), null));
test('shop country and currency come from the domain', () => {
  assert.deepEqual([X.matchShop('www.amazon.de').country, X.matchShop('www.amazon.de').currency], ['DE', 'EUR']);
  assert.deepEqual([X.matchShop('www.noon.com').country, X.matchShop('www.noon.com').currency], ['AE', 'AED']);
});
test('version comparison', () => {
  assert.equal(X.cmpVersion('0.10.0', '0.9.3'), 1); assert.equal(X.cmpVersion('0.1', '0.1.0'), 0); assert.equal(X.cmpVersion('junk', '0.0.1'), -1);
});

// ------------------------------------------------------------------ connect message from the site
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlLXNpZ25hdHVyZQ';
test('connect: accepted only from the Landed origin, with a JWT-shaped token and a future expiry', () => {
  const now = 1e12;
  assert.ok(X.validateConnect({ type: 'landed-connect', access: JWT, exp: now + 3600e3 }, 'https://landed-wheat.vercel.app', now));
  assert.equal(X.validateConnect({ type: 'landed-connect', access: JWT, exp: now + 3600e3 }, 'https://evil.example', now), null);
  assert.equal(X.validateConnect({ type: 'landed-connect', access: 'not a token', exp: now + 3600e3 }, 'https://landed-wheat.vercel.app', now), null);
  assert.equal(X.validateConnect({ type: 'landed-connect', access: JWT, exp: now - 1 }, 'https://landed-wheat.vercel.app', now), null);
});
test('connect: a long expiry from the page is capped at 2 hours, and no refresh token is kept', () => {
  const now = 1e12, s = X.validateConnect({ type: 'landed-connect', access: JWT, exp: now + 30 * 86400e3, refresh: 'r-token-should-not-be-kept' }, 'https://landed-wheat.vercel.app', now);
  assert.equal(s.exp, now + 2 * 3600e3); assert.ok(!('refresh' in s)); assert.ok(!JSON.stringify(s).includes('r-token'));
  assert.ok(!/refresh/.test(read('public/extension.js').replace(/\/\/.*$/gm, '').replace(/refreshes/g, '')));
});
test('the check body sends only the listed fields, and the host, never the page address', () => {
  const b = X.buildCheckBody({ title: 'X'.repeat(400), brand: 'Sony', model: 'WH1000XM5', gtin: '4548736132610', price: 29990, currency: 'INR', secret: 'no' }, 'www.amazon.in', 'IN', false);
  assert.deepEqual(Object.keys(b).sort(), ['auto', 'brand', 'currency', 'dest', 'gtin', 'host', 'model', 'price', 'title']);
  assert.equal(b.title.length, 300); assert.equal(b.host, 'www.amazon.in');
});

// ------------------------------------------------------------------ the API
const SECRET = 'ext-test-secret-ext-test-secret';
const ENV = { SOURCE_MODE: 'demo', EXT_ALLOW_DEMO: '1', APP_SECRET: SECRET };
const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...SECURITY_HEADERS } });
const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const body = async (req) => { try { const j = JSON.parse(await req.text()); if (j && typeof j === 'object' && !Array.isArray(j)) return j; } catch { /* fall through */ } throw bad('Send a JSON body'); };
const acct = (req) => { const p = verifyToken((req.headers.get('authorization') || '').replace(/^Bearer /, ''), SECRET); return p?.kind === 'acct' ? { id: p.email, email: p.email, real: !!p.real } : null; };
let throttled = false;
const throttle = async () => { if (throttled) throw bad('Too many requests. Try again later.', 429); };
const H = extHandlers({ json, bad, body, throttle, acct, getStore, route });
let ipN = 1;
const call = (b, { env = ENV, headers = {}, method = 'POST', name = 'extcheck' } = {}) => H[name](new Request('http://x/api/' + name, { method, headers: { 'x-forwarded-for': '203.0.113.' + ipN++, ...headers }, body: method === 'POST' ? JSON.stringify(b) : undefined }), env);
const tok = (email) => signToken({ kind: 'acct', email, real: true, exp: Date.now() + 1e9 }, SECRET);
const pass = (sid) => signToken({ plan: 'week', sid, exp: Date.now() + 1e9 }, SECRET);
const AURORA = { title: 'Aurora X2 wireless headphones', price: 15000, currency: 'INR', host: 'www.flipkart.com', dest: 'IN' };

test('extcheck: a cheaper trusted offer elsewhere is reported with the landed saving and the page total', async () => {
  const r = await call(AURORA); const j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.state, 'cheaper'); assert.equal(j.reason, 'cheaper_elsewhere');
  assert.equal(j.page.total, 15000); assert.ok(j.best.total < 15000); assert.equal(j.savings, Math.round((15000 - j.best.total) * 100) / 100);
  assert.equal(j.currency, 'INR'); assert.equal(j.demo, true); assert.ok(j.best.trusted);
});
test('extcheck: the response is compact, never the full comparison payload', async () => {
  const j = await (await call(AURORA)).json();
  for (const k of ['winner', 'others', 'held', 'offer', 'lines', 'coverage', 'groups']) assert.ok(!(k in j), k);
  assert.ok(JSON.stringify(j).length < 3000);
  assert.ok(j.alternatives.length >= 1 && j.alternatives.length <= 3);
  for (const a of j.alternatives) assert.deepEqual(Object.keys(a).sort(), ['affiliate', 'country', 'estimate', 'shop', 'total', 'trusted', 'url']);
});
test('extcheck: a signed-out visitor gets one alternative, a signed-in account up to 3', async () => {
  const anon = await (await call(AURORA)).json();
  assert.equal(anon.alternatives.length, 1); assert.equal(anon.gated, true);
  const signed = await (await call(AURORA, { headers: { authorization: 'Bearer ' + tok('alts@x.co') } })).json();
  assert.ok(signed.alternatives.length >= 2 && signed.alternatives.length <= 3);
});
test('extcheck: Amazon links are never tagged by the extension, even with AMAZON_TAG_* and AMAZON_TAG_ON_LIVE set', async () => {
  const env = { ...ENV, AMAZON_TAG_IN: 'ownertag-21', AMAZON_TAG_DE: 'ownertag-21', AMAZON_TAG_ON_LIVE: '1', AFFILIATE_DEFAULT_TEMPLATE: 'https://net.example/r?u={encoded}' };
  const j = await (await call(AURORA, { env, headers: { authorization: 'Bearer ' + tok('amz@x.co') } })).json();
  assert.ok(!JSON.stringify(j).includes('ownertag'));
  for (const a of j.alternatives) if (/amazon\./.test(a.url)) { assert.equal(a.affiliate, false); assert.ok(!/tag=/.test(a.url)); }
});
test('extcheck: a non-Amazon cheaper link is affiliate-wrapped with the disclosure', async () => {
  const env = { ...ENV, AFFILIATE_DEFAULT_TEMPLATE: 'https://net.example/r?u={encoded}' };
  const j = await (await call({ title: 'Ember 1.7L steel kettle', price: 9000, currency: 'INR', host: 'www.flipkart.com', dest: 'IN' }, { env, headers: { authorization: 'Bearer ' + tok('wrap@x.co') } })).json();
  assert.equal(j.state, 'cheaper');
  const wrapped = j.alternatives.filter((a) => a.affiliate);
  assert.ok(wrapped.length >= 1); assert.ok(wrapped.every((a) => a.url.startsWith('https://net.example/r?u=')));
  assert.match(j.disclosure, /commission/);
});
test('extcheck: no cheaper option is said plainly, with no affiliate link and no disclosure', async () => {
  const env = { ...ENV, AFFILIATE_DEFAULT_TEMPLATE: 'https://net.example/r?u={encoded}' };
  const j = await (await call({ ...AURORA, price: 5000 }, { env })).json();
  assert.equal(j.state, 'no_cheaper'); assert.equal(j.reason, 'page_is_cheapest');
  assert.deepEqual(j.alternatives, []); assert.ok(!j.disclosure); assert.equal(j.best.affiliate, false);
});
test('extcheck: a saving under the threshold is not called cheaper', async () => {
  const best = (await (await call(AURORA)).json()).best.total;
  const j = await (await call({ ...AURORA, price: Math.round(best * 1.01) })).json();
  assert.equal(j.state, 'no_cheaper');
});
test('extcheck: the same shop is never offered as the cheaper option', async () => {
  const j = await (await call({ ...AURORA, host: 'www.amazon.de', currency: 'EUR', price: 500, country: 'DE' }, { headers: { authorization: 'Bearer ' + tok('same@x.co') } })).json();
  assert.ok([j.best, ...j.alternatives].filter(Boolean).every((a) => !/amazon\.de/.test(a.url)));
});
test('extcheck: an unknown product gives "could not identify", without a fake result', async () => {
  const j = await (await call({ title: 'Zebra gizmo 9000', price: 100, currency: 'INR', host: 'www.croma.com', dest: 'IN' })).json();
  assert.equal(j.state, 'unidentified'); assert.equal(j.reason, 'no_exact_match'); assert.ok(!j.best);
});
test('extcheck: a page with no usable name costs nothing and says so', async () => {
  const j = await (await call({ title: 'ab', host: 'www.croma.com', dest: 'IN' })).json();
  assert.equal(j.state, 'unidentified'); assert.equal(j.reason, 'no_product_name');
});
test('extcheck: no page price means no savings claim', async () => {
  const j = await (await call({ title: 'Aurora X2 wireless headphones', host: 'www.croma.com', dest: 'IN' })).json();
  assert.equal(j.state, 'no_cheaper'); assert.equal(j.reason, 'page_price_unknown'); assert.equal(j.page, null); assert.ok(!('savings' in j));
});
test('extcheck: fictional demo data is never compared with a real shop page unless EXT_ALLOW_DEMO=1', async () => {
  for (const env of [{ SOURCE_MODE: 'demo', APP_SECRET: SECRET }, { APP_SECRET: SECRET }, { SOURCE_MODE: 'none', APP_SECRET: SECRET }]) {
    const j = await (await call(AURORA, { env })).json();
    assert.equal(j.state, 'unavailable'); assert.equal(j.reason, 'no_live_source'); assert.ok(!j.best);
  }
});
test('extcheck: the page total uses the same landed-cost code (an imported page adds duty and tax)', async () => {
  const j = await (await call({ ...AURORA, host: 'www.amazon.com', price: 200, currency: 'USD', country: 'US' })).json();
  assert.ok(j.page.imported); assert.ok(j.page.total > 200 * 85); // sample rate 85 INR per USD, plus duty and IGST
  assert.match(j.page.note, /shipping is not known/);
});
const BAD = [[{ ...AURORA, host: 'https://www.flipkart.com/p/x' }, /host name only/], [{ ...AURORA, host: 'amazon.in.evil.com' }, /not supported/], [{ ...AURORA, dest: 'FR' }, /country/],
  [{ ...AURORA, price: -5 }, /above 0/], [{ ...AURORA, currency: 'CAD' }, /currency/], [{ ...AURORA, gtin: '12ab' }, /GTIN/], [{ ...AURORA, title: { x: 1 } }, /text/], [{ ...AURORA, country: 'XX' }, /country/]];
for (const [b, msg] of BAD) test('extcheck rejects bad input: ' + msg.source, async () => {
  const r = await call(b); assert.equal(r.status, 400); assert.match((await r.json()).error, msg);
});
test('extcheck: GET is refused and a non-JSON body is a 400', async () => {
  assert.equal((await call(null, { method: 'GET' })).status, 405);
  const r = await H.extcheck(new Request('http://x/api/extcheck', { method: 'POST', body: 'nope' }), ENV); assert.equal(r.status, 400);
});
test('extcheck: the signed-out daily quota is per network and enforced', async () => {
  const env = { ...ENV, EXT_DAILY_ANON: '2' }, ip = { 'x-forwarded-for': '198.51.100.200' };
  assert.equal((await call(AURORA, { env, headers: ip })).status, 200);
  assert.equal((await call(AURORA, { env, headers: ip })).status, 200);
  const r = await call(AURORA, { env, headers: ip }); const j = await r.json();
  assert.equal(r.status, 429); assert.equal(j.state, 'limit'); assert.equal(j.reason, 'daily_cap'); assert.match(j.message, /pass gives more/); assert.ok(!/connect|sign in/i.test(j.message)); // a free account does not get more
  assert.equal((await call(AURORA, { env, headers: { 'x-forwarded-for': '198.51.100.201' } })).status, 200);
});
test('extcheck: the account quota follows the account across networks, and a pass gets more', async () => {
  const env = { ...ENV, EXT_DAILY_ACCOUNT: '1', EXT_DAILY_PASS: '3' }, a = { authorization: 'Bearer ' + tok('quota-ext@x.co') };
  assert.equal((await call(AURORA, { env, headers: a })).status, 200);
  assert.equal((await call(AURORA, { env, headers: a })).status, 429);
  const p = { ...a, 'x-plan-token': pass('cs_test_extpass1') };
  for (let i = 0; i < 3; i++) assert.equal((await call(AURORA, { env, headers: p })).status, 200);
  assert.equal((await call(AURORA, { env, headers: p })).status, 429);
});
test('extcheck: the monthly cap stops all checks', async () => {
  const env = { ...ENV, EXT_MONTHLY_CHECKS: '1', EXT_DAILY_ANON: '50' };
  const j = await (await call(AURORA, { env })).json();
  assert.equal(j.state, 'limit'); assert.equal(j.reason, 'monthly_cap'); // earlier tests already used this month's count
});
test('extcheck: auto-check is refused without a pass, before any quota or search', async () => {
  const j = await (await call({ ...AURORA, auto: true }, { headers: { authorization: 'Bearer ' + tok('auto@x.co') } })).json();
  assert.equal(j.state, 'auto_needs_pass');
  const ok = await (await call({ ...AURORA, auto: true }, { headers: { 'x-plan-token': pass('cs_test_autopass') } })).json();
  assert.equal(ok.state, 'cheaper');
});
test('extcheck: a store failure fails closed, with or without a pass', async () => {
  const broken = { incr: async () => { throw new Error('store down'); }, get: async () => null, set: async () => {}, incrby: async () => 0, durable: false };
  const H2 = extHandlers({ json, bad, body, throttle, acct, getStore: () => broken, route });
  const req = (h) => new Request('http://x/api/extcheck', { method: 'POST', headers: { 'x-forwarded-for': '192.0.2.9', ...h }, body: JSON.stringify(AURORA) });
  const r = await H2.extcheck(req({}), ENV); assert.equal(r.status, 503); assert.equal((await r.json()).reason, 'store_unavailable');
  assert.equal((await H2.extcheck(req({ 'x-plan-token': pass('cs_test_storepass') }), ENV)).status, 503);
});
test('extcheck: the free-trial guard of the site still applies inside (2 lifetime searches for a free account)', async () => {
  const env = { ...ENV, METER_DEMO: '1', EXT_DAILY_ACCOUNT: '50' }, a = { authorization: 'Bearer ' + tok('trial-ext@x.co') };
  assert.equal((await call({ ...AURORA, title: 'aurora trial one' }, { env, headers: a })).status, 200);
  assert.equal((await call({ ...AURORA, title: 'aurora trial two' }, { env, headers: a })).status, 200);
  const r = await call({ ...AURORA, title: 'aurora trial three' }, { env, headers: a }); const j = await r.json();
  assert.equal(r.status, 402); assert.equal(j.state, 'needs_plan');
});
test('extcheck: the kill switch and the minimum version stop checks without searching', async () => {
  assert.equal((await (await call(AURORA, { env: { ...ENV, EXT_DISABLED: '1' } })).json()).state, 'disabled');
  assert.equal((await (await call(AURORA, { env: { ...ENV, EXT_MIN_VERSION: '0.2.0' }, headers: { 'x-landed-ext-version': '0.1.0' } })).json()).state, 'update_required');
  assert.equal((await (await call(AURORA, { env: { ...ENV, EXT_MIN_VERSION: '0.1.0' }, headers: { 'x-landed-ext-version': '0.1.0' } })).json()).state, 'cheaper');
});
test('extcheck: the throttle answer keeps its status and CORS headers', async () => {
  throttled = true;
  try { const r = await call(AURORA, { headers: { origin: 'https://landed-wheat.vercel.app' } }); assert.equal(r.status, 429); assert.equal(r.headers.get('access-control-allow-origin'), 'https://landed-wheat.vercel.app'); } finally { throttled = false; }
});
test('extcheck: responses keep the site security headers', async () => {
  const r = await call(AURORA);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) assert.equal(r.headers.get(k), v);
});

// ------------------------------------------------------------------ CORS
const EXT_ID = 'abcdefghijklmnopabcdefghijklmnop';
test('CORS: an allowed extension origin is echoed exactly, never a wildcard, never with credentials', async () => {
  const env = { ...ENV, EXT_ORIGINS: `chrome-extension://${EXT_ID}` };
  const r = await call(AURORA, { env, headers: { origin: `chrome-extension://${EXT_ID}` } });
  assert.equal(r.headers.get('access-control-allow-origin'), `chrome-extension://${EXT_ID}`);
  assert.equal(r.headers.get('access-control-allow-credentials'), null); assert.match(r.headers.get('vary'), /Origin/);
});
test('CORS: other origins get no allow header, and the preflight is refused', async () => {
  const env = { ...ENV, EXT_ORIGINS: `chrome-extension://${EXT_ID}` };
  for (const o of ['https://evil.example', 'chrome-extension://zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz', 'null', 'https://landed-wheat.vercel.app.evil.com']) {
    const r = await call(AURORA, { env, headers: { origin: o } }); assert.equal(r.headers.get('access-control-allow-origin'), null, o);
    const p = await H.extcheck(new Request('http://x/api/extcheck', { method: 'OPTIONS', headers: { origin: o } }), env); assert.equal(p.status, 403, o);
  }
  const ok = await H.extcheck(new Request('http://x/api/extcheck', { method: 'OPTIONS', headers: { origin: `chrome-extension://${EXT_ID}` } }), env);
  assert.equal(ok.status, 204); assert.match(ok.headers.get('access-control-allow-headers'), /authorization/);
});
test('CORS: malformed EXT_ORIGINS entries and wildcards are ignored', () => {
  const env = { EXT_ORIGINS: '*, chrome-extension://*, https://x.com, chrome-extension://' + EXT_ID };
  assert.deepEqual(allowedOrigins(env), ['https://landed-wheat.vercel.app', 'chrome-extension://' + EXT_ID]);
  assert.equal(corsHeaders('*', env)['access-control-allow-origin'], undefined);
});

// ------------------------------------------------------------------ extconfig
test('extconfig lists the supported domains, minimum version, quotas and allowed extension IDs', async () => {
  const j = await (await call(null, { name: 'extconfig', method: 'GET', env: { ...ENV, EXT_MIN_VERSION: '0.1.2', EXT_ORIGINS: 'chrome-extension://' + EXT_ID, EXT_STORE_URL: 'https://evil.example/x' } })).json();
  assert.deepEqual(j.supportedDomains, Object.keys(X.SHOPS)); assert.equal(j.minVersion, '0.1.2'); assert.equal(j.disabled, false);
  assert.deepEqual(j.extensionIds, [EXT_ID]); assert.equal(j.storeUrl, null); assert.equal(j.autoCheckNeedsPass, true);
  assert.deepEqual(j.quotas, { anon: 2, account: 5, pass: 40 }); assert.equal(j.freeAccountLifetime, 2);
  assert.match(read('extension/background.js'), /if \(auto && !\(live && session\.plan\)\) return \{ state: 'auto_needs_pass' \}/); // no request without a pass
  assert.match(read('extension/background.js'), /if \(live\) \{ headers\.authorization/); // the pass token is not sent once the connection expired
assert.deepEqual(extLimits({}), { anon: 2, account: 5, pass: 40, monthly: 20000 });
});
test('cleanCheck builds the search name from brand and model, else the title', () => {
  assert.equal(cleanCheck({ brand: 'Sony', model: 'WH-1000XM5', title: 'whatever', host: 'amazon.in', dest: 'IN' }, bad).query, 'Sony WH-1000XM5');
  assert.equal(cleanCheck({ brand: 'Sony', title: 'WH-1000XM5 Headphones', host: 'amazon.in', dest: 'IN' }, bad).query, 'Sony WH-1000XM5 Headphones');
  assert.equal(cleanCheck({ brand: 'SAMSUNG', title: 'SAMSUNG Galaxy S25 (Navy, 256 GB)', host: 'flipkart.com', dest: 'IN' }, bad).query, 'SAMSUNG Galaxy S25 Navy, 256 GB');
});

// ------------------------------------------------------------------ panel wording
test('panel: a cheaper result shows the saving, the disclosure before the links, and https links only', () => {
  const v = X.describe({ state: 'cheaper', currency: 'INR', page: { total: 15000 }, best: { shop: 'Shop', country: 'DE', total: 9000 }, savings: 6000, disclosure: 'We may earn a commission.',
    alternatives: [{ shop: 'Shop', country: 'DE', total: 9000, url: 'https://shop.example/x', affiliate: true }, { shop: 'Bad', country: 'US', total: 9100, url: 'javascript:alert(1)', affiliate: false }] });
  assert.match(v.lines[0], /less than this page/); assert.equal(v.alternatives.length, 1); assert.equal(v.disclosure, 'We may earn a commission.');
});
test('panel: demo results are labelled and unknown states fall back to an error', () => {
  assert.match(X.describe({ state: 'cheaper', demo: true, alternatives: [] }).lines[0], /DEMO DATA/);
  assert.equal(X.describe({ state: 'pwned' }).state, 'error'); assert.equal(X.describe(null).state, 'error');
});
test('panel: an affiliate link without a server disclosure still gets one', () => {
  assert.match(X.describe({ state: 'cheaper', alternatives: [{ shop: 'S', country: 'US', total: 1, url: 'https://s.example', affiliate: true }] }).disclosure, /commission/);
});

// ------------------------------------------------------------------ zip
function readZip(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(eocd >= 0, 'end of central directory');
  const count = buf.readUInt16LE(eocd + 10), cdSize = buf.readUInt32LE(eocd + 12), cdOff = buf.readUInt32LE(eocd + 16);
  assert.equal(cdOff + cdSize, eocd);
  const files = {};
  for (let i = 0, p = cdOff; i < count; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50);
    const method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16), csize = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24), nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8');
    assert.equal(buf.readUInt32LE(off), 0x04034b50);
    const data = buf.subarray(off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28) + csize);
    const raw = method === 8 ? inflateRawSync(data) : data;
    assert.equal(raw.length, size); assert.equal(crc32(raw), crc, name);
    files[name] = raw; p += 46 + nlen + elen + clen;
  }
  return files;
}
test('zip writer: a valid archive whose CRCs and central directory check out', () => {
  const files = readZip(zip([{ name: 'b.txt', data: Buffer.from('hello') }, { name: 'a/c.json', data: Buffer.from('{"x":1}'.repeat(50)) }, { name: 'empty', data: Buffer.alloc(0) }]));
  assert.deepEqual(Object.keys(files), ['a/c.json', 'b.txt', 'empty']); assert.equal(files['b.txt'].toString(), 'hello');
});
test('zip writer: deterministic output for the same input in any order', () => {
  const a = zip([{ name: 'x', data: Buffer.from('1') }, { name: 'y', data: Buffer.from('2') }]), b = zip([{ name: 'y', data: Buffer.from('2') }, { name: 'x', data: Buffer.from('1') }]);
  assert.ok(a.equals(b));
  const dir = mkdtempSync(join(tmpdir(), 'landed-zip-')); writeFileSync(join(dir, 't.zip'), a); assert.ok(readFileSync(join(dir, 't.zip')).equals(b));
});
test('the packed extension zip matches extension/ exactly and has the manifest at the root', () => {
  const files = readZip(readFileSync('public/downloads/landed-extension.zip'));
  const src = extensionFiles();
  assert.deepEqual(Object.keys(files).sort(), src.map((f) => f.name).sort());
  for (const f of src) assert.ok(files[f.name].equals(f.data), f.name + ' is stale: run node scripts/pack-extension.mjs');
  assert.ok(readFileSync(`public/downloads/landed-extension-${MANIFEST.version}.zip`).equals(readFileSync('public/downloads/landed-extension.zip')));
});

// ------------------------------------------------------------------ the public pages
const PAGE = read('public/extension.html'), PJS = read('public/extension.js'), PRIV = read('public/extension-privacy.html');
test('install page: no fake store link while the listing URL is empty', () => {
  assert.deepEqual(installButton(''), { kind: 'zip', label: 'Download for developers (zip)', href: '/downloads/landed-extension.zip', note: 'Chrome Web Store listing coming soon' });
  assert.equal(installButton('https://evil.example/detail/x/' + EXT_ID).kind, 'zip');
  assert.equal(installButton(`https://chromewebstore.google.com/detail/landed/${EXT_ID}`).label, 'Add to Chrome');
  assert.ok(!/chromewebstore\.google\.com\/detail/.test(PAGE));
  assert.match(PAGE, /Download for developers \(zip\)/); assert.match(PAGE, /Chrome Web Store listing coming soon/); assert.match(PAGE, /Load unpacked/);
  assert.match(PAGE, /href="\/downloads\/landed-extension\.zip"/);
});
test('install page: states what is read and sent, the affiliate disclosure and links the privacy policy', () => {
  for (const re of [/What the extension reads, and what it sends/, /never the full page address/, /browsing history/, /commission/, /never replaces another site's affiliate code or cookie/, /extension-privacy\.html/, /Connect extension/])
    assert.match(PAGE, re);
});
test('install page: the token goes only through chrome.runtime.sendMessage to a validated extension ID', () => {
  assert.match(PJS, /chrome\.runtime\.sendMessage\(id/); assert.ok(!/postMessage/.test(PJS));
  assert.deepEqual(pickExtensionId({ configured: '', fromHash: 'bad', allowed: [] }), { id: null, dev: true });
  assert.deepEqual(pickExtensionId({ configured: '', fromHash: EXT_ID, allowed: [] }), { id: EXT_ID, dev: true });
  const other = 'ponmlkjihgfedcbaponmlkjihgfedcba';
  assert.deepEqual(pickExtensionId({ configured: EXT_ID, fromHash: other, allowed: [] }), { id: EXT_ID, dev: false }); // a crafted link cannot redirect the token
  assert.deepEqual(pickExtensionId({ configured: '', fromHash: other, allowed: [EXT_ID, other] }), { id: other, dev: false });
});
test('privacy page has what the Chrome Web Store needs', () => {
  for (const re of [/Single purpose/, /What it reads/, /What it sends, and when/, /how long/i, /do not sell/, /Limited Use/, /Chrome Web Store User Data Policy/, /id="contactLine"/, /legal\.js/, /affiliate/i, /browsing history/])
    assert.match(PRIV, re);
});
test('the new pages ship no inline script or handler', () => {
  for (const h of [PAGE, PRIV]) { assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(h)); assert.ok(!/\son\w+\s*=/.test(h)); }
});
test('the home page links to the extension page', () => assert.match(read('public/index.html'), /href="\/extension\.html">Download extension</));
test('no em dashes in any file of this feature', () => {
  const files = [...EXT_TEXT.map(([f]) => f), 'lib/ext.js', 'public/extension.html', 'public/extension.js', 'public/extension-model.js', 'public/extension-privacy.html', 'scripts/pack-extension.mjs', 'scripts/make-icons.mjs', 'test/extension.test.js', 'docs/EXTENSION.md', 'docs/CHROME-STORE-LISTING.md'];
  const EM = String.fromCharCode(0x2014);
  for (const f of files) assert.ok(!read(f).includes(EM), f);
});
