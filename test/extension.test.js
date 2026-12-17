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
import '../extension/src/collect.js';
import { extHandlers, cleanCheck, corsHeaders, allowedOrigins, extLimits, historyView, recordPageObservation, pageSeriesView, pageSeriesKey, OBS } from '../lib/ext.js';
import { memoryStore } from '../lib/store.js';
import { canonicalProductKey, recordObservation, readObservationSeries, isMarketKey } from '../lib/obs.js';
import { observationKey } from '../lib/ext.js';
import { recordPoint, readHistory } from '../lib/pricehist.js';
import { parseProduct } from '../lib/product.js';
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
test('manifest asks only for storage, activeTab and scripting, and host access only to the Landed API', () => {
  assert.deepEqual(MANIFEST.permissions, ['storage', 'activeTab', 'scripting']);
  assert.deepEqual(MANIFEST.host_permissions, ['https://landed-wheat.vercel.app/*']);
  assert.ok(!MANIFEST.optional_host_permissions && !MANIFEST.optional_permissions);
  for (const p of ['tabs', 'history', 'cookies', 'webRequest', '<all_urls>', 'clipboardRead', 'https://*/*', '*://*/*']) assert.ok(!JSON.stringify(MANIFEST).includes(`"${p}"`), p);
});
test('content scripts run only on the supported shop domains, derived from the shared list', () => {
  assert.deepEqual(MANIFEST.content_scripts[0].matches, X.matchPatterns());
  assert.ok(MANIFEST.content_scripts[0].matches.every((m) => /^https:\/\/\*\.[a-z.]+\/\*$/.test(m)));
  assert.deepEqual(MANIFEST.content_scripts[0].js, ['src/core.js', 'src/extract.js', 'src/view.js', 'src/collect.js', 'content.js']);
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
  for (const u of urls) assert.ok(['https://landed-wheat.vercel.app', 'http://www.w3.org'].includes(u), u); // the SVG namespace name is never fetched
  assert.equal(EXT_TEXT.filter(([, t]) => /http:\/\/www\.w3\.org/.test(t)).length, 1);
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

// ------------------------------------------------------------------ extraction: 34 real-world page shapes, any shop
// Each fixture is what src/collect.js returns in the page (the same shape the popup passes to extractProduct). The Flipkart,
// Croma, Reliance Digital and boAt shapes were read from the live pages on 2026-12-16 (see docs/EXTENSION.md).
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`; // kept for the HTML-shaped helpers below
const J = (o) => JSON.stringify(o);
const page = (host, p = {}) => ({ host, protocol: 'https:', lang: 'en', contentType: 'text/html', docTitle: '', jsonld: [], meta: {}, micro: {}, h1: null, title: null, price: null, visiblePrice: null, buyCount: 0, ...p });
const extractPage = (parts) => X.extractProduct(parts, X.shopFor(parts.host, parts.lang));
const FLIPKART_LD = J([{ name: 'Samsung Galaxy S25 5G Snapdragon (Navy, 256 GB)', description: 'x', image: 'https://img.example/x.jpg', sku: 'MOBH8G', color: 'Navy', category: 'Mobiles',
  aggregateRating: { '@type': 'AggregateRating', ratingValue: 4.6, reviewCount: 1200 }, brand: { '@type': 'Brand', name: 'Samsung' },
  offers: { '@type': 'Offer', price: 91499, priceCurrency: 'INR', availability: 'https://schema.org/InStock', itemCondition: 'https://schema.org/NewCondition', shippingDetails: {} }, '@type': 'Product' }]);
const FIXTURES = [
  ['Flipkart (live shape): one JSON-LD array, h1 adds the RAM, obfuscated classes', page('www.flipkart.com', { lang: 'en-IN', jsonld: [FLIPKART_LD], h1: 'Samsung Galaxy S25 5G Snapdragon (Navy, 256 GB) (12 GB RAM)',
    meta: { 'og:title': 'Samsung Galaxy S25 5G (256 GB Storage, 12 GB RAM) Online at Best Price On Flipkart.com' }, visiblePrice: '₹91,499' }),
    { title: 'Samsung Galaxy S25 5G Snapdragon (256 GB) (12 GB RAM)', brand: 'Samsung', price: 91499, currency: 'INR', source: 'jsonld' }],
  ['Amazon.in: title span and price span, no JSON-LD', page('www.amazon.in', { title: 'Sony WH-1000XM5 Wireless Noise Cancelling Headphones, Black', price: '₹29,990.00', h1: 'Sony WH-1000XM5 Wireless Noise Cancelling Headphones, Black', buyCount: 2, docTitle: 'Amazon.in: Buy Sony WH-1000XM5 ...' }),
    { title: 'Sony WH-1000XM5 Wireless Noise Cancelling Headphones', price: 29990, currency: 'INR', source: 'visible' }],
  ['Amazon.com: dollar price on a US shop', page('www.amazon.com', { title: 'Apple AirPods Pro (2nd Generation)', price: '$189.99' }), { title: 'Apple AirPods Pro (2nd Generation)', price: 189.99, currency: 'USD' }],
  ['Croma (live shape): og:type product, og:title wrapped in sales words, h1 clean', page('www.croma.com', { meta: { 'og:site_name': 'Croma.com', 'og:title': 'Buy Apple iPhone 17 Pro (256GB, Cosmic Orange) Online - Croma', 'og:type': 'product' },
    h1: 'Apple iPhone 17 Pro (256GB, Cosmic Orange)', price: '₹125,990.00', visiblePrice: '₹125,990.00 (Incl. all Taxes)', buyCount: 2 }), { title: 'Apple iPhone 17 Pro (256GB)', price: 125990, currency: 'INR', source: 'meta' }],
  ['Croma: JSON-LD @graph with gtin13 and model', page('www.croma.com', { jsonld: [J({ '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage' }, { '@type': 'Product', name: 'Apple iPhone 16 128GB Black', brand: 'Apple', gtin13: '0195949822278', model: 'MYE73HN/A', offers: [{ '@type': 'Offer', price: '79900.00', priceCurrency: 'INR' }] }] })] }),
    { title: 'Apple iPhone 16 128GB Black', brand: 'Apple', gtin: '0195949822278', model: 'MYE73HN/A', price: 79900, currency: 'INR' }],
  ['Reliance Digital (live shape): JSON-LD Product with a string price, colour in a comma list', page('www.reliancedigital.in', { jsonld: [J({ '@type': 'Organization', name: 'Reliance Digital' }),
    J({ '@context': 'http://schema.org', '@type': 'Product', productID: '8834062', name: 'POCO X7 5G 256 GB, 8 GB RAM, Yellow, Mobile Phone', brand: 'POCO', offers: { '@type': 'Offer', priceCurrency: 'INR', price: '19999' } }), J({ '@type': 'FAQPage', mainEntity: [] })],
    meta: { 'og:type': 'product', 'og:site_name': 'Reliance Digital', 'og:title': 'Buy POCO X7 5G 256 GB, 8 GB RAM, Yellow, Mobile Phone at Reliance Digital' }, h1: 'POCO X7 5G 256 GB, 8 GB RAM, Yellow, Mobile Phone', price: '₹19,999.00' }),
    { title: 'POCO X7 5G 256 GB, 8 GB RAM, Mobile Phone', brand: 'POCO', price: 19999, currency: 'INR', source: 'jsonld' }],
  ['Vijay Sales (not a listed shop): JSON-LD Product, .com host, currency from the data', page('www.vijaysales.com', { jsonld: [J({ '@type': 'Product', name: 'Apple iPhone 16 (128GB, Ultramarine)', brand: { name: 'Apple' }, offers: { price: '74900', priceCurrency: 'INR' } })] }),
    { title: 'Apple iPhone 16 (128GB, Ultramarine)', price: 74900, currency: 'INR' }],
  ['Myntra: JSON-LD Product with a brand object', page('www.myntra.com', { jsonld: [J({ '@type': 'Product', name: 'Nike Men Air Max SC Sneakers', brand: { '@type': 'Brand', name: 'Nike' }, offers: { '@type': 'Offer', price: 5695, priceCurrency: 'INR' } })] }),
    { title: 'Nike Men Air Max SC Sneakers', brand: 'Nike', price: 5695, currency: 'INR' }],
  ['Nykaa: OpenGraph product meta only', page('www.nykaa.com', { meta: { 'og:type': 'product', 'og:title': 'Maybelline New York Fit Me Matte Foundation 128 Warm Nude', 'product:price:amount': '599', 'product:price:currency': 'INR' } }),
    { title: 'Maybelline New York Fit Me Matte Foundation 128 Warm Nude', price: 599, currency: 'INR', source: 'meta' }],
  ['Tata CLiQ: no structured data, h1, one buy button and a rupee price near it', page('www.tatacliq.com', { h1: 'boAt Rockerz 450 Bluetooth Headphones (Luscious Black)', visiblePrice: '₹1,499', buyCount: 2 }),
    { title: 'boAt Rockerz 450 Bluetooth Headphones', price: 1499, currency: 'INR', source: 'page' }],
  ['Best Buy: offers array and mpn', page('www.bestbuy.com', { jsonld: [J({ '@type': 'Product', name: 'Nintendo Switch 2', brand: { name: 'Nintendo' }, mpn: 'HEGSKAAAA', offers: [{ '@type': 'Offer', priceCurrency: 'USD', price: 449.99 }] })] }),
    { title: 'Nintendo Switch 2', brand: 'Nintendo', model: 'HEGSKAAAA', price: 449.99, currency: 'USD' }],
  ['Walmart: priceSpecification', page('www.walmart.com', { jsonld: [J({ '@type': ['Product'], name: 'Instant Pot Duo 7-in-1, 6 Quart', offers: { '@type': 'Offer', priceSpecification: { price: 79, priceCurrency: 'USD' } } })] }),
    { title: 'Instant Pot Duo 7-in-1, 6 Quart', price: 79, currency: 'USD' }],
  ['Target (not listed): @graph Product with USD code', page('www.target.com', { jsonld: [J({ '@graph': [{ '@type': 'Product', name: 'KitchenAid Classic Stand Mixer K45SS', brand: { name: 'KitchenAid' }, offers: { price: '299.99', priceCurrency: 'USD' } }] })] }),
    { title: 'KitchenAid Classic Stand Mixer K45SS', price: 299.99, currency: 'USD' }],
  ['eBay listing: microdata', page('www.ebay.com', { micro: { name: 'Canon EOS R50 Mirrorless Camera Body', price: '579.00', priceCurrency: 'USD', brand: 'Canon' } }),
    { title: 'Canon EOS R50 Mirrorless Camera Body', brand: 'Canon', price: 579, currency: 'USD', source: 'microdata' }],
  ['AliExpress: no structured data, explicit US $ price', page('www.aliexpress.com', { h1: 'Baseus 65W GaN Charger USB C', visiblePrice: 'US $24.36', buyCount: 2 }), { title: 'Baseus 65W GaN Charger USB C', price: 24.36, currency: 'USD' }],
  ['AliExpress: a bare "$" on a .com shop is never guessed as USD', page('www.aliexpress.com', { h1: 'Baseus 65W GaN Charger USB C', visiblePrice: '$24.36', buyCount: 2 }), { title: 'Baseus 65W GaN Charger USB C', price: null, currency: null }],
  ['noon: Product nested in mainEntity, AED', page('www.noon.com', { jsonld: [J({ '@type': 'ItemPage', mainEntity: { '@type': 'Product', name: 'Apple Watch Series 10 GPS 42mm', offers: { price: 1599, priceCurrency: 'AED' } } })] }),
    { title: 'Apple Watch Series 10 GPS 42mm', price: 1599, currency: 'AED' }],
  ['Currys: OpenGraph product meta in GBP', page('www.currys.co.uk', { meta: { 'og:type': 'product', 'og:title': 'DYSON V15 Detect Absolute Cordless Vacuum', 'product:price:amount': '599.00', 'product:price:currency': 'GBP' } }),
    { title: 'DYSON V15 Detect Absolute Cordless Vacuum', price: 599, currency: 'GBP', source: 'meta' }],
  ['Argos: AggregateOffer lowPrice', page('www.argos.co.uk', { jsonld: [J({ '@type': 'Product', name: 'Ninja Air Fryer AF100UK', offers: { '@type': 'AggregateOffer', lowPrice: '99.99', priceCurrency: 'GBP' } })] }), { title: 'Ninja Air Fryer AF100UK', price: 99.99, currency: 'GBP' }],
  ['MediaMarkt: European number format', page('www.mediamarkt.de', { lang: 'de-DE', jsonld: [J({ '@type': 'Product', name: 'LG OLED55C47LA 55 Zoll', offers: { price: '1.299,00', priceCurrency: 'EUR' } })] }), { title: 'LG OLED55C47LA 55 Zoll', price: 1299, currency: 'EUR' }],
  ['Apple.com (India): no structured data, "Buy" heading and a "From" price', page('www.apple.com', { lang: 'en-IN', h1: 'Buy iPhone 16', visiblePrice: 'From ₹79900.00', buyCount: 1 }), { title: 'iPhone 16', price: 79900, currency: 'INR', source: 'page' }],
  ['Samsung.com: ProductGroup with variants, the first variant is read', page('www.samsung.com', { lang: 'en-IN', jsonld: [J({ '@type': 'ProductGroup', name: 'Galaxy S25 Ultra', hasVariant: [{ '@type': 'Product', name: 'Galaxy S25 Ultra (Titanium Silverblue, 256 GB)', brand: 'Samsung', offers: { price: 129999, priceCurrency: 'INR' } }, { '@type': 'Product', name: 'Galaxy S25 Ultra (Titanium Black, 512 GB)', offers: { price: 141999, priceCurrency: 'INR' } }] })] }),
    { title: 'Galaxy S25 Ultra (256 GB)', brand: 'Samsung', price: 129999, currency: 'INR' }],
  ['Shopify store (boAt, live shape): store name as brand and the page handle as model are dropped', page('www.boat-lifestyle.com', { jsonld: [J({ '@context': 'https://schema.org', '@graph': [{ '@type': 'Organization', name: 'boAt' }, { '@type': 'Product', name: 'boAt Airdopes 161 | Wireless Earbuds with Massive Playback of upto 40 Hours, IPX5 Water & Sweat Resistance, IWP Technology, Type C Interface', brand: { '@type': 'Brand', name: 'boAtlifestylein' }, model: 'airdopes-161', gtin13: '8904130883187', offers: [{ '@type': 'Offer', price: '999.00', priceCurrency: 'INR' }] }] })],
    meta: { 'og:site_name': 'boAt Lifestyle', 'og:type': 'product', 'product:price:amount': '999.00', 'product:price:currency': 'INR' }, visiblePrice: 'Sale price₹999', buyCount: 2 }),
    { title: 'boAt Airdopes 161', brand: null, model: null, gtin: '8904130883187', price: 999, currency: 'INR' }],
  ['WooCommerce store: @graph Product with priceSpecification on a .in shop', page('shop.chennaigadgets.in', { jsonld: [J({ '@graph': [{ '@type': 'WebPage' }, { '@type': 'Product', name: 'JBL Flip 6 Portable Speaker', offers: [{ '@type': 'Offer', priceSpecification: { price: '9999', priceCurrency: 'INR' } }] }] })] }),
    { title: 'JBL Flip 6 Portable Speaker', price: 9999, currency: 'INR' }],
  ['a .com shop whose data has no currency: product named, price not read', page('www.gadgetshop.com', { jsonld: [J({ '@type': 'Product', name: 'Anker PowerCore 10000', offers: { price: '49.99' } })] }), { title: 'Anker PowerCore 10000', price: null, currency: null }],
  ['page language names the market: en-IN .com page with a bare number', page('www.gadgetshop.com', { lang: 'en-IN', h1: 'Anker PowerCore 10000', visiblePrice: 'Rs 1,999', buyCount: 1 }), { title: 'Anker PowerCore 10000', price: 1999, currency: 'INR' }],
  ['an unsupported currency keeps the name, never a relabelled price', page('www.ebay.com', { jsonld: [J({ '@type': 'Product', name: 'Lego Technic 42143', offers: { price: 499, priceCurrency: 'CAD' } })] }), { title: 'Lego Technic 42143', price: null, currency: null }],
  ['structured data wins over visible markup', page('www.amazon.in', { jsonld: [J({ '@type': 'Product', name: 'Exact Name From Data', offers: { price: 100, priceCurrency: 'INR' } })], title: 'Visible Name', price: '₹999' }), { title: 'Exact Name From Data', price: 100 }],
];
for (const [name, parts, want] of FIXTURES) test('identifies the product: ' + name, () => {
  const p = extractPage(parts);
  assert.ok(p, 'no product found');
  for (const [k, v] of Object.entries(want)) assert.equal(p[k], v, k);
});
const NOT_PRODUCTS = [
  ['a blog review page (Article, a Review of a Product, no offer)', page('www.techradar.com', { meta: { 'og:type': 'article', 'og:title': 'Sony WH-1000XM5 review' }, h1: 'Sony WH-1000XM5 review: still the best?', visiblePrice: '$399',
    jsonld: [J({ '@type': 'Review', itemReviewed: { '@type': 'Product', name: 'Sony WH-1000XM5' }, reviewRating: { ratingValue: 5 } }), J({ '@type': 'Article', headline: 'Sony WH-1000XM5 review' })] })],
  ['a blog post with Product markup for its star rating but no offer', page('www.someblog.in', { meta: { 'og:type': 'article' }, h1: 'Best earbuds under 2000', jsonld: [J({ '@type': 'Product', name: 'boAt Airdopes 161', aggregateRating: { ratingValue: 4 } })] })],
  ['a search results page (ItemList of products, many buy buttons)', page('www.croma.com', { h1: 'Results for "iphone 16"', buyCount: 24, visiblePrice: '₹79,900',
    jsonld: [J({ '@type': 'ItemList', itemListElement: [1, 2, 3].map((i) => ({ '@type': 'ListItem', position: i, item: { '@type': 'Product', name: 'Apple iPhone 16 ' + i, offers: { price: 79900, priceCurrency: 'INR' } } })) })] })],
  ['Flipkart search page (live shape): ItemList of ListItems, no h1', page('www.flipkart.com', { docTitle: 'Samsung Galaxy S25- Buy Products Online at Best Price in India - All Categories | Flipkart.com',
    jsonld: [J([{ '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: [{ '@type': 'ListItem', name: 'Samsung Galaxy S25 Ultra 5G (Titanium Silverblue, 512 GB)', position: 1, url: 'https://www.flipkart.com/x/p/1' }] }])] })],
  ['a category page (Croma live shape: h1, breadcrumbs, no buy button)', page('www.croma.com', { h1: 'Mobile Phones', meta: { 'og:title': 'Buy Latest Mobile Phones Online in India | Croma' }, jsonld: [J({ '@type': 'BreadcrumbList', itemListElement: [] })] })],
  ['a category page with a buy button on every card (Reliance Digital live shape)', page('www.reliancedigital.in', { h1: 'Smartphones', buyCount: 10, visiblePrice: '₹23,999.00', meta: { 'og:type': 'collection', 'og:title': 'Buy Latest Smartphones Online, Best Prices in India' } })],
  ['a cart page', page('www.amazon.in', { h1: 'Shopping Cart', docTitle: 'Amazon.in Shopping Cart', visiblePrice: '₹29,990.00', buyCount: 0 })],
  ['a checkout page with a buy button', page('www.someshop.in', { h1: 'Checkout', buyCount: 1, visiblePrice: '₹1,499' })],
  ['a PDF in the browser viewer', page('www.example-brand.com', { contentType: 'application/pdf', docTitle: 'Spec sheet.pdf' })],
  ['broken JSON-LD and nothing else', page('www.croma.com', { jsonld: ['{ not json'] })],
  ['an Amazon search page (no product title element)', page('www.amazon.in', { h1: null, buyCount: 16, visiblePrice: '₹29,990' })],
  ['a home page with an h1 and a price but no buy button', page('www.gadgetshop.in', { h1: 'Big Diwali Sale', visiblePrice: '₹999' })],
];
for (const [name, parts] of NOT_PRODUCTS) test('rejects a non-product page: ' + name, () => assert.equal(extractPage(parts), null));
test('the shopper is told "This does not look like a product page", never "open a product page on a supported shop"', () => {
  assert.equal(X.describe({ state: 'not_product' }).title, 'This does not look like a product page');
  const ui = read('extension/ui.js');
  assert.match(ui, /This does not look like a product page/);
  for (const [f, t] of EXT_TEXT) assert.ok(!/supported shop, then try again/.test(t), f);
});
test('titles lose shop names, sales words and colours, never the model, storage or RAM', () => {
  const T = [['Samsung Galaxy S25 5G (Navy, 256 GB) (12 GB RAM)', 'flipkart.com', 'Samsung Galaxy S25 5G (256 GB) (12 GB RAM)'], ['Buy Apple iPhone 17 Pro (256GB, Cosmic Orange) Online - Croma', 'croma.com', 'Apple iPhone 17 Pro (256GB)'],
    ['Samsung Galaxy S25 Online at Best Price On Flipkart.com', 'flipkart.com', 'Samsung Galaxy S25'], ['Sony WH-1000XM5 | Wireless Headphones | Amazon.in', 'amazon.in', 'Sony WH-1000XM5 - Wireless Headphones'],
    ['Apple iPad Air 11-inch M3, Wi-Fi, 128 GB, Space Grey', 'apple.com', 'Apple iPad Air 11-inch M3, Wi-Fi, 128 GB'], ['OnePlus 13 5G 256 GB, Black Eclipse', 'reliancedigital.in', 'OnePlus 13 5G 256 GB'],
    ['Logitech MX Master 3S - Graphite', 'logitech.com', 'Logitech MX Master 3S'], ['The Red Book of Westmarch', 'books.com', 'The Red Book of Westmarch'], ['Galaxy Tab S10 (WiFi, 12GB RAM, 256GB)', 'samsung.com', 'Galaxy Tab S10 (WiFi, 12GB RAM, 256GB)']];
  for (const [raw, site, want] of T) assert.equal(X.cleanTitle(raw, site), want, raw);
});
test('shop profile for any host: listed shops keep their market, others use the domain ending or an unambiguous page language', () => {
  assert.equal(X.shopFor('www.flipkart.com').generic, undefined);
  assert.deepEqual([X.shopFor('www.vijaysales.com').country, X.shopFor('www.vijaysales.com').currency], [null, null]); // .com says nothing
  assert.deepEqual([X.shopFor('shop.example.in').country, X.shopFor('shop.example.in').currency], ['IN', 'INR']);
  assert.equal(X.shopFor('www.johnlewis.co.uk').currency, 'GBP'); assert.equal(X.shopFor('www.otto.de').currency, 'EUR'); assert.equal(X.shopFor('www.sharafdg.ae').currency, 'AED');
  assert.equal(X.shopFor('www.gadgetshop.com', 'en-IN').currency, 'INR'); assert.equal(X.shopFor('www.gadgetshop.com', 'en-US').currency, null); assert.equal(X.shopFor('www.gadgetshop.com', 'en').currency, null);
  for (const h of ['127.0.0.1', 'localhost', 'intranet', 'printer.local', 'landed-wheat.vercel.app', 'x.internal', '', 'a..b', '-bad.com', 'xn--80ak6aa92e.com.']) if (h !== 'xn--80ak6aa92e.com.') assert.equal(X.shopFor(h), null, h);
});
test('the collector is self-contained, so chrome.scripting can send it to the page', () => {
  const src = X.collectPage.toString();
  assert.ok(!/LandedExt|\bX\./.test(src), 'uses nothing from outside its own body');
  assert.equal(typeof new Function('return ' + src)(), 'function'); // compiles on its own
  assert.ok(!/fetch\(|XMLHttpRequest|localStorage|document\.cookie|\.value\s*=|sendBeacon|\binput\[type="(text|password|email)/.test(src), 'reads markup only, sends nothing');
});
test('the popup reads the tab with activeTab + scripting and does not depend on the content script', () => {
  const ui = read('extension/ui.js');
  assert.match(ui, /chrome\.scripting\.executeScript\(\{ target: \{ tabId: tab\.id \}, func: X\.collectPage/);
  assert.ok(!/chrome\.tabs\.sendMessage/.test(ui));
  assert.match(ui, /s\.config && s\.config\.live === false/); // the footer only when the server says it is not live
  const pop = read('extension/popup.html');
  assert.deepEqual([...pop.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]), ['src/core.js', 'src/extract.js', 'src/view.js', 'src/collect.js', 'ui.js']);
  assert.match(read('extension/background.js'), /msg\.type === 'check' && msg\.product && typeof msg\.host === 'string'/); // a popup message has no sender.tab
  assert.match(read('extension/background.js'), /const auto = !!sender\.tab && msg\.auto === true/); // a popup check is never automatic
});
test('the content script registers its listener first and follows single-page navigation', () => {
  const c = read('extension/content.js');
  assert.ok(c.indexOf('chrome.runtime.onMessage.addListener') < c.indexOf('const read ='));
  assert.match(c, /setInterval\(tick, 1000\)/); assert.match(c, /addEventListener\('popstate', tick\)/); assert.match(c, /host\.remove\(\)/);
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
  assert.deepEqual(Object.keys(b).sort(), ['auto', 'brand', 'currency', 'dest', 'gtin', 'host', 'model', 'pid', 'price', 'title']);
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
const BAD = [[{ ...AURORA, host: 'https://www.flipkart.com/p/x' }, /host name only/], [{ ...AURORA, host: '127.0.0.1' }, /public shop/], [{ ...AURORA, host: 'localhost' }, /public shop/], [{ ...AURORA, host: 'landed-wheat.vercel.app' }, /public shop/],
  [{ ...AURORA, host: 'printer.local' }, /public shop/], [{ ...AURORA, host: 'intranet' }, /public shop/], [{ ...AURORA, host: '[::1]' }, /host name only/], [{ ...AURORA, host: '10.0.0.1' }, /public shop/], [{ ...AURORA, dest: 'FR' }, /country/],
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
  const files = [...EXT_TEXT.map(([f]) => f), 'lib/ext.js', 'lib/obs.js', 'public/extension.html', 'public/extension.js', 'public/extension-model.js', 'public/extension-privacy.html', 'scripts/pack-extension.mjs', 'scripts/make-icons.mjs', 'test/extension.test.js', 'docs/EXTENSION.md', 'docs/CHROME-STORE-LISTING.md'];
  const EM = String.fromCharCode(0x2014);
  for (const f of files) assert.ok(!read(f).includes(EM), f);
});

// ------------------------------------------------------------------ any shop on the server
test('extcheck: any public shop is accepted; its country comes from the domain ending or the currency', async () => {
  const j = await (await call({ ...AURORA, host: 'www.vijaysales.com' })).json();
  assert.equal(j.state, 'cheaper'); assert.equal(j.page.total, 15000); // INR on a .com shop: an Indian page, no import duty
  const c = cleanCheck({ title: 'JBL Flip 6', price: 99, currency: 'GBP', host: 'shop.example.co.uk', dest: 'IN' }, bad);
  assert.deepEqual([c.host, c.country], ['shop.example.co.uk', 'GB']);
  assert.equal(cleanCheck({ title: 'JBL Flip 6', price: 99, currency: 'USD', host: 'www.gadgetshop.com', dest: 'IN' }, bad).country, 'US');
  assert.equal(cleanCheck({ title: 'JBL Flip 6', host: 'www.gadgetshop.com', dest: 'IN' }, bad).country, null); // no price: nothing to land
  assert.equal(cleanCheck({ title: 'JBL Flip 6', host: 'www.flipkart.com', dest: 'IN' }, bad).host, 'flipkart.com');
  assert.equal(cleanCheck({ title: 'JBL Flip 6', host: 'www.croma.com', dest: 'IN', country: 'US', price: 1, currency: 'USD' }, bad).country, 'US');
  assert.throws(() => cleanCheck({ title: 'x', host: 'shop.mysite.in', dest: 'IN' }, bad, { SITE_URL: 'https://shop.mysite.in' }), /public shop/); // our own deployment
});
test('extcheck: with no page price, up to 3 trusted options as plain links and no saving claim', async () => {
  const env = { ...ENV, AFFILIATE_DEFAULT_TEMPLATE: 'https://net.example/r?u={encoded}' };
  const j = await (await call({ title: 'Aurora X2 wireless headphones', host: 'www.someshop.in', dest: 'IN' }, { env, headers: { authorization: 'Bearer ' + tok('noprice@x.co') } })).json();
  assert.equal(j.reason, 'page_price_unknown'); assert.match(j.message, /Price on this page not read/);
  assert.ok(j.alternatives.length >= 1 && j.alternatives.length <= 3); assert.ok(j.alternatives.every((a) => a.affiliate === false && !a.url.startsWith('https://net.example')));
  assert.ok(!j.disclosure); assert.ok(!('savings' in j));
  const v = X.describe(j); assert.equal(v.title, 'Price on this page not read'); assert.ok(v.lines.some((l) => /^Best trusted delivered price/.test(l))); assert.ok(!v.lines.join(' ').includes('less than this page'));
});
test('extconfig: live is true only when the comparison would answer with live data, and the owner sees whether history can persist', async () => {
  const cfg = async (env) => (await call(null, { name: 'extconfig', method: 'GET', env })).json();
  assert.equal((await cfg(ENV)).live, false); assert.equal((await cfg({ APP_SECRET: SECRET })).live, false); assert.equal((await cfg({ SOURCE_MODE: 'none', APP_SECRET: SECRET })).live, false);
  assert.equal((await cfg({ SOURCE_MODE: 'live', APP_SECRET: SECRET })).live, true); assert.equal((await cfg({ SERPAPI_KEY: 'k', APP_SECRET: SECRET })).live, true);
  assert.equal((await cfg({ SOURCE_MODE: 'feed', APP_SECRET: SECRET })).live, true); assert.equal((await cfg({ SOURCE_MODE: 'demo', SERPAPI_KEY: 'k', APP_SECRET: SECRET })).live, false); // demo wins, as in extcheck
  assert.equal((await cfg(ENV)).historyStored, false);
  assert.deepEqual((await cfg(ENV)).supportedDomains, Object.keys(X.SHOPS)); // still: where the optional badge runs
});
test('extcheck: the answer carries a history block, and without a shared database it simply says "No history yet."', async () => {
  const j = await (await call(AURORA)).json();
  assert.equal(j.history.landed.sentence, 'No history yet.'); assert.deepEqual(j.history.landed.points, []); assert.equal(j.history.page, null);
  assert.ok(!/database|durable|Upstash|Supabase/i.test(JSON.stringify(j.history)));
});

// ------------------------------------------------------------------ price history: Landed's own series
const DAY = 86400e3, T0 = Date.UTC(2026, 11, 12, 9);
const pt = (i, p, c = 'INR') => ({ d: new Date(T0 + i * DAY).toISOString().slice(0, 10), p, c, s: 'Shop' });
test('history: none, empty and one point', () => {
  assert.equal(historyView(null, 100).sentence, 'No history yet.'); assert.equal(historyView([], 100).sentence, 'No history yet.');
  const one = historyView([pt(0, 100)], 100);
  assert.equal(one.sentence, 'Not enough history yet: tracking started 12 Dec, 1 data point.'); assert.deepEqual(one.points, [['2026-12-12', 100, 'INR']]); assert.equal(one.verdict, null);
});
test('history: under 5 days draws a line but makes no good-or-bad claim', () => {
  const h = historyView([pt(0, 100), pt(1, 90), pt(2, 95)], 50);
  assert.equal(h.sentence, 'Not enough history yet: tracking started 12 Dec, 3 data points.'); assert.equal(h.verdict, null); assert.equal(h.points.length, 3); assert.equal(h.count, 3);
});
test('history: with 5 days or more it says where today sits, in plain words', () => {
  const five = [100, 104, 98, 102, 101].map((p, i) => pt(i, p));
  assert.equal(historyView(five, 98).sentence, 'Landed has tracked this product since 12 Dec. Today\'s price is near the lowest we have seen.');
  assert.equal(historyView(five, 120).sentence, 'Landed has tracked this product since 12 Dec. Today\'s price is higher than usual.');
  assert.equal(historyView(five, 101).sentence, 'Landed has tracked this product since 12 Dec. Today\'s price is about usual.');
  assert.equal(historyView([200, 104, 210, 102, 101, 190].map((p, i) => pt(i, p)), 130).sentence, 'Landed has tracked this product since 12 Dec. Today\'s price is lower than usual.');
});
test('history: a currency change starts again, the two are never mixed, and points are [day, price, currency]', () => {
  const h = historyView([pt(0, 8000), pt(1, 8100), pt(2, 99, 'USD'), pt(3, 98, 'USD')], 98);
  assert.equal(h.currency, 'USD'); assert.deepEqual(h.points.map((p) => p[2]), ['USD', 'USD']); assert.equal(h.since, '2026-12-14');
});
test('history: at most 120 points are sent', () => assert.equal(historyView(Array.from({ length: 300 }, (_, i) => pt(i, 100 + (i % 7))), 100).points.length, 120));
test('history: the landed series uses the comparison\'s own key and is read with the same function as the site', async () => {
  const st = { ...memoryStore(), durable: true }, key = parseProduct('Aurora X2 wireless headphones').key;
  await recordPoint(st, key, 'IN', { price: 9000, currency: 'INR', shop: 'A' }, T0);
  assert.equal(historyView(await readHistory(st, key, 'IN'), 9000).count, 1);
});

// ------------------------------------------------------------------ price history: "seen on <shop>" page series
function durableStore(now) {
  const s = { ...memoryStore(now), durable: true }, raw = { ...s }, log = [];
  s.set = async (k, v, ttl) => { log.push({ k, v, ttl }); return raw.set(k, v, ttl); };
  s.incr = async (k, ttl) => { log.push({ k, ttl }); return raw.incr(k, ttl); };
  return Object.assign(s, { log });
}
const OBSV = (over = {}) => ({ productKey: 'samsung|galaxy s25||256', host: 'flipkart.com', price: 91499, currency: 'INR', account: 'buyer@example.com', secret: 'salt', ...over });
test('observation: only from a signed-in verified account, and only with a shared database', async () => {
  assert.equal(await recordPageObservation({ ...memoryStore(), durable: false }, OBSV(), T0), 'not_durable');
  assert.equal(await recordPageObservation(durableStore(), OBSV({ account: null }), T0), 'signed_out');
});
test('observation: non-finite, zero, negative, huge, text and unsupported currencies are refused', async () => {
  const st = durableStore();
  for (const bad2 of [{ price: NaN }, { price: Infinity }, { price: 0 }, { price: -5 }, { price: 1e9 }, { price: '100' }, { currency: 'CAD' }, { productKey: '' }, { host: '' }])
    assert.equal(await recordPageObservation(st, OBSV(bad2), T0), 'invalid', JSON.stringify(bad2));
  assert.equal(st.log.length, 0);
});
test('observation: at most one per account, product, shop and day; the first price of a day stands', async () => {
  const st = durableStore();
  assert.equal(await recordPageObservation(st, OBSV(), T0), 'stored');
  assert.equal(await recordPageObservation(st, OBSV({ price: 90000 }), T0 + 3600e3), 'already_today');
  assert.equal(await recordPageObservation(st, OBSV({ account: 'other@example.com', price: 80000 }), T0 + 7200e3), 'day_taken');
  assert.equal(await recordPageObservation(st, OBSV({ host: 'croma.com' }), T0), 'stored'); // another shop is another series
  assert.equal(await recordPageObservation(st, OBSV({ price: 92000 }), T0 + DAY), 'stored');
  const v = await pageSeriesView(st, OBSV().productKey, 'flipkart.com', 'INR');
  assert.deepEqual(v.points, [['2026-12-12', 91499, 'INR'], ['2026-12-13', 92000, 'INR']]);
  assert.match(v.sentence, /^Seen on flipkart\.com: 2 prices people saw on this shop's page since 12 Dec\. Not used to rank anything\.$/);
});
test('observation: outliers outside 0.3x to 3x of the recent median are refused once 3 prices exist', async () => {
  const st = durableStore();
  assert.equal(await recordPageObservation(st, OBSV({ price: 10 }), T0), 'stored'); // the first prices cannot be judged yet
  for (let i = 1; i < 4; i++) assert.equal(await recordPageObservation(st, OBSV({ price: 1000 }), T0 + i * DAY), 'stored');
  assert.equal(await recordPageObservation(st, OBSV({ price: 250 }), T0 + 4 * DAY), 'outlier');
  assert.equal(await recordPageObservation(st, OBSV({ price: 3100 }), T0 + 5 * DAY), 'outlier');
  assert.equal(await recordPageObservation(st, OBSV({ price: 2900 }), T0 + 6 * DAY), 'stored');
});
test('observation: the series keeps at most 120 days and expires after 365 days', async () => {
  const st = durableStore();
  for (let i = 0; i < 130; i++) await recordPageObservation(st, OBSV({ account: 'a' + i + '@x.co' }), T0 + i * DAY);
  const v = await pageSeriesView(st, OBSV().productKey, 'flipkart.com', 'INR');
  assert.ok(v.count <= OBS.days); assert.ok(v.points[0][0] > '2026-12-12');
  const sets = st.log.filter((e) => e.k.startsWith('po:'));
  assert.ok(sets.every((e) => e.ttl === 365 * 86400));
});
test('observation: no account ID or network address in any stored key or value', async () => {
  const st = durableStore();
  await recordPageObservation(st, OBSV({ account: 'secret.person@example.com' }), T0);
  const all = JSON.stringify(st.log);
  assert.ok(!all.includes('secret.person')); assert.ok(!all.includes('example.com')); assert.ok(!/\d+\.\d+\.\d+\.\d+/.test(all));
  for (const e of st.log.filter((x) => x.v)) { const v = JSON.parse(e.v); assert.deepEqual(Object.keys(v), ['c', 'p']); assert.ok(v.p.every((x) => x.length === 2)); } // currency once, then day and price only
});
test('observation: the page series is never mixed into Landed\'s own series', async () => {
  const st = durableStore(), key = OBSV().productKey;
  await recordPageObservation(st, OBSV(), T0);
  assert.deepEqual(await readHistory(st, key, 'IN'), []);
  assert.ok(pageSeriesKey(key, 'flipkart.com', 'INR').startsWith('po:'));
  assert.equal(await pageSeriesView(st, key, 'flipkart.com', 'USD'), null);
});
test('observation: an extension check records it only for a verified account (end to end, durable store)', async () => {
  const st = { ...memoryStore(), durable: true };
  const H3 = extHandlers({ json, bad, body, throttle, acct, getStore: () => st, route });
  const req = (h) => H3.extcheck(new Request('http://x/api/extcheck', { method: 'POST', headers: { 'x-forwarded-for': '192.0.2.77', ...h }, body: JSON.stringify(AURORA) }), ENV);
  await req({});
  const key = pageSeriesKey(parseProduct(AURORA.title).key, 'flipkart.com', 'INR');
  assert.equal(await st.get(key), null);
  const j = await (await req({ authorization: 'Bearer ' + tok('observer@x.co') })).json();
  assert.equal(JSON.parse(await st.get(key)).p.length, 1); assert.equal(j.history.page.count, 1);
});

// ------------------------------------------------------------------ sparkline and private local history
test('sparkline: nothing, one point, two points', () => {
  assert.equal(X.sparkPath([]), null); assert.equal(X.sparkPath(null), null); assert.equal(X.sparkPath([['2026-12-12', NaN, 'INR']]), null);
  const one = X.sparkPath([['2026-12-12', 100, 'INR']]); assert.equal(one.d, null); assert.deepEqual(one.dot, [100, 20]); assert.equal(one.count, 1);
  assert.equal(X.sparkPath([['2026-12-12', 100, 'INR'], ['2026-12-13', 50, 'INR']]).d, 'M3 3 L197 37');
});
test('sparkline: a flat series is a level line, a spike reaches the top', () => {
  assert.equal(X.sparkPath([['a', 5, 'INR'], ['b', 5, 'INR'], ['c', 5, 'INR']]).d, 'M3 20 L100 20 L197 20');
  const s = X.sparkPath([['a', 10, 'INR'], ['b', 100, 'INR'], ['c', 10, 'INR']]);
  assert.equal(s.d, 'M3 37 L100 3 L197 37'); assert.deepEqual([s.min, s.max, s.last[1]], [10, 100, 10]);
});
test('sparkline: a currency change draws only the latest currency and says so', () => {
  const s = X.sparkPath([['a', 8000, 'INR'], ['b', 100, 'USD'], ['c', 90, 'USD']]);
  assert.equal(s.currency, 'USD'); assert.equal(s.count, 2); assert.equal(s.mixed, true); assert.equal(s.min, 90);
});
test('local history: the page key drops tracking parameters and fragments, keeps product ones, refuses other sites', () => {
  assert.equal(X.pageKey('https://www.flipkart.com/samsung-s25/p/itm21a?pid=MOBH8G&lid=LST1&marketplace=FLIPKART&utm_source=x#reviews', 'www.flipkart.com'), 'flipkart.com/samsung-s25/p/itm21a?pid=MOBH8G');
  assert.equal(X.pageKey('https://www.amazon.in/dp/B0C8X/?tag=someone-21&ref=sr_1_1'), 'amazon.in/dp/B0C8X');
  assert.equal(X.pageKey('http://shop.example.in/p/1'), null); assert.equal(X.pageKey('https://other.example/p', 'shop.example.in'), null); assert.equal(X.pageKey('not a url'), null);
});
test('local history: one point a day per page, 90 points per page, 200 pages, oldest pages trimmed first', () => {
  let db = X.addOwnPoint({}, 'a', 'A', 100, 'INR', T0);
  db = X.addOwnPoint(db, 'a', 'A', 95, 'INR', T0 + 3600e3);
  assert.deepEqual(db.a.pts, [['2026-12-12', 95, 'INR']]);
  for (let i = 1; i <= 100; i++) db = X.addOwnPoint(db, 'a', 'A', 100 + i, 'INR', T0 + i * DAY);
  assert.equal(db.a.pts.length, 90); assert.equal(db.a.pts[89][1], 200);
  for (let i = 0; i < 205; i++) db = X.addOwnPoint(db, 'p' + i, 'P', 10, 'INR', T0 + 200 * DAY + i);
  assert.equal(Object.keys(db).length, 200); assert.ok(!('a' in db) && !('p0' in db) && 'p204' in db);
  for (const badp of [0, -1, NaN, Infinity]) assert.deepEqual(X.addOwnPoint({}, 'k', 'T', badp, 'INR', T0), {});
  assert.deepEqual(X.addOwnPoint({}, 'k', 'T', 10, 'rupees', T0), {}); assert.deepEqual(X.addOwnPoint({}, null, 'T', 10, 'INR', T0), {});
});
test('local history stays on the device: only user-clicked checks are kept, and options can clear it', () => {
  const bg = read('extension/background.js');
  assert.match(bg, /auto \? Promise\.resolve\(\) : remember\(/);
  assert.ok(!/ownHistory[^\n]*fetch|fetch\([^\n]*ownHistory/.test(bg));
  assert.match(read('extension/options.html'), /id="clearOwn">Clear my history</);
  assert.ok(!/pageKey|ownHistory|\burl\b|\bloc\b/.test(X.buildCheckBody.toString()));
});
test('the zip holds every file the manifest names, the version matches, and nothing else is added', () => {
  const files = readZip(readFileSync('public/downloads/landed-extension.zip'));
  const m = JSON.parse(files['manifest.json'].toString());
  assert.equal(m.version, '0.3.0'); assert.equal(m.version, X.VERSION);
  for (const f of [m.background.service_worker, m.action.default_popup, m.options_page, ...m.content_scripts[0].js, ...Object.values(m.icons), 'ui.js', 'ui.css']) assert.ok(files[f], f);
  for (const name of Object.keys(files)) assert.ok(/^(manifest\.json|[a-z]+\.(js|html|css)|src\/[a-z]+\.js|icons\/icon\d+\.png)$/.test(name), name);
});

// ------------------------------------------------------------------ marketplace product IDs and the shared observation helpers (lib/obs.js)
test('canonicalProductKey: Amazon ASIN and Flipkart pid, nothing else', () => {
  const K = [['https://www.amazon.in/Sony-WH-1000XM5/dp/B09XS7JWHH/ref=sr_1_1?tag=x-21', 'amazon.in:B09XS7JWHH'], ['https://www.amazon.com/gp/product/b0chx1w1xy?th=1', 'amazon.com:B0CHX1W1XY'],
    ['https://www.amazon.co.uk/dp/B0CHX1W1XY', 'amazon.co.uk:B0CHX1W1XY'], ['https://www.flipkart.com/samsung-galaxy-s25/p/itm21a6fef66d537?pid=MOBH8G3PZKZHZVJG&lid=LST', 'flipkart:MOBH8G3PZKZHZVJG'],
    ['https://www.flipkart.com/samsung-galaxy-s25/p/itm21a6fef66d537', 'flipkart:itm21a6fef66d537'], ['https://www.amazon.in/s?k=sony', null], ['https://www.flipkart.com/search?q=s25', null],
    ['https://www.amazon.in.evil.com/dp/B09XS7JWHH', null], ['https://evil-amazon.in/dp/B09XS7JWHH', null], ['http://www.amazon.in/dp/B09XS7JWHH', null], ['https://www.croma.com/x/p/317417', null], ['junk', null]];
  for (const [u, k] of K) assert.equal(canonicalProductKey(u), k, u);
  assert.ok(isMarketKey('flipkart:MOBH8G3PZKZHZVJG')); assert.ok(!isMarketKey('flipkart:<script>')); assert.ok(!isMarketKey('amazon.in:B09'));
});
test('observation key: the marketplace ID only when it belongs to the shop, else Landed key plus host', () => {
  assert.equal(observationKey('k', 'amazon.in', 'amazon.in:B09XS7JWHH'), 'amazon.in:B09XS7JWHH');
  assert.equal(observationKey('k', 'flipkart.com', 'flipkart:MOBH8G3PZKZHZVJG'), 'flipkart:MOBH8G3PZKZHZVJG');
  assert.equal(observationKey('k', 'croma.com', 'flipkart:MOBH8G3PZKZHZVJG'), 'k@croma.com'); // a pid from another shop is ignored
  assert.equal(observationKey('k', 'amazon.com', 'amazon.in:B09XS7JWHH'), 'k@amazon.com');
  assert.equal(observationKey(null, 'croma.com', null), null);
});
test('recordObservation / readObservationSeries: reusable by any page, same guards, currency kept once', async () => {
  const st = durableStore(), key = 'flipkart:MOBH8G3PZKZHZVJG', ctx = (i, acc = 'a@x.co') => ({ account: acc, secret: 's', now: T0 + i * DAY });
  assert.equal(await readObservationSeries(st, key), null);
  assert.equal(await recordObservation(st, key, { price: 91499, currency: 'INR' }, ctx(0)), 'stored');
  assert.equal(await recordObservation(st, key, { price: 1099, currency: 'USD' }, ctx(1)), 'currency_mismatch');
  assert.equal(await recordObservation(st, key, { price: 90999, currency: 'INR' }, ctx(2)), 'stored');
  assert.deepEqual(await readObservationSeries(st, key), { key, currency: 'INR', points: [['2026-12-12', 91499, 'INR'], ['2026-12-14', 90999, 'INR']], count: 2, since: '2026-12-12' });
  assert.equal(await recordObservation(st, key, { price: 1, currency: 'INR' }, { now: T0 }), 'signed_out');
  assert.equal(await readObservationSeries({ ...memoryStore(), durable: false }, key), null);
});
test('cleanCheck: a marketplace ID must be well formed', () => {
  assert.equal(cleanCheck({ title: 'x y z', host: 'www.flipkart.com', dest: 'IN', pid: 'flipkart:MOBH8G3PZKZHZVJG' }, bad).pid, 'flipkart:MOBH8G3PZKZHZVJG');
  assert.throws(() => cleanCheck({ title: 'x y z', host: 'www.flipkart.com', dest: 'IN', pid: 'flipkart:../../etc' }, bad), /product ID/);
  assert.equal(X.buildCheckBody({ title: 'x', pid: 'evil:1' }, 'h', 'IN').pid, null);
});
test('exthistory: history without a search or a check quota; records only for a verified account; the ID must match the shop', async () => {
  const st = { ...memoryStore(), durable: true }, H4 = extHandlers({ json, bad, body, throttle, acct, getStore: () => st, route: () => { throw new Error('no search allowed'); } });
  const q = (b, h = {}) => H4.exthistory(new Request('http://x/api/exthistory', { method: 'POST', headers: { 'x-forwarded-for': '192.0.2.88', ...h }, body: JSON.stringify(b) }), { ...ENV, EXT_DAILY_ANON: '0' });
  const B = { title: 'Samsung Galaxy S25 5G (256 GB)', price: 91499, currency: 'INR', host: 'www.flipkart.com', dest: 'IN', pid: 'flipkart:MOBH8G3PZKZHZVJG' };
  let j = await (await q(B)).json();
  assert.equal(j.state, 'history'); assert.equal(j.history.page, null); assert.equal(j.history.landed.sentence, 'No history yet.');
  j = await (await q(B, { authorization: 'Bearer ' + tok('hist@x.co') })).json();
  assert.equal(j.history.page.count, 1); assert.equal(j.history.page.points[0][1], 91499);
  assert.equal((await q({ ...B, host: 'www.croma.com' })).status, 400);
  assert.equal((await q({ ...B, pid: null })).status, 400);
  assert.equal((await (await H4.exthistory(new Request('http://x/api/exthistory', { method: 'POST', body: JSON.stringify(B) }), { ...ENV, EXT_DISABLED: '1' })).json()).state, 'disabled');
});
test('automatic history is opt-in: off by default, asked once, enforced in the service worker, and explained in plain words', () => {
  const bg = read('extension/background.js'), pop = read('extension/popup.html'), opt = read('extension/options.html');
  assert.match(bg, /if \(autoHistory !== true \|\| !product \|\| !product\.pid\) return null;/);
  assert.match(bg, /msg\.type === 'history' && sender\.tab/);
  assert.match(pop, /id="optin" class="res" hidden/); assert.match(pop, /sends its product ID, name, price and the shop's host name to Landed \(Landed adds the day\)/);
  assert.match(opt, /id="hist"/); assert.match(read('extension/ui.js'), /autoHistoryAsked: true/);
  assert.match(read('extension/content.js'), /type: 'history'/);
});
test('exthistory is reachable through the real router, and a refused request shows its reason', async () => {
  const r = await route(new Request('http://x/api/exthistory', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '192.0.2.99' }, body: JSON.stringify({ title: 'Samsung Galaxy S25', host: 'www.flipkart.com', dest: 'IN', pid: 'flipkart:MOBH8G3PZKZHZVJG' }) }), ENV);
  assert.equal(r.status, 200); assert.equal((await r.json()).state, 'history');
  const e = await (await call({ ...AURORA, host: 'localhost' })).json();
  assert.match(X.describe(e).lines[0], /public shop/);
});
test('the collector runs against a page and returns every field extractProduct needs (fake DOM)', () => {
  const el = (tag, text, attrs = {}, kids = []) => ({ tagName: tag, textContent: text, value: attrs.value, childElementCount: kids.length, children: kids, className: attrs.class || '', id: '', parentElement: null,
    getAttribute: (k) => attrs[k] ?? null, getBoundingClientRect: () => ({ width: 10, height: 10, top: 100 }), closest: () => null });
  const h1 = el('h1', 'Samsung Galaxy S25 5G (Navy, 256 GB) (12 GB RAM)'), price = el('div', '₹91,499', { class: 'price' }), buy = el('button', 'Add to cart');
  const ldTag = el('script', JSON.stringify([{ '@type': 'Product', name: 'Samsung Galaxy S25 5G (Navy, 256 GB)', offers: { price: 91499, priceCurrency: 'INR' } }]));
  const pick = (sel) => (/ld\+json/.test(sel) ? [ldTag] : sel === 'h1' ? [h1] : /price/.test(sel) && !/button/.test(sel) ? [price] : /button/.test(sel) ? [buy] : []);
  const g = globalThis, saved = { document: g.document, location: g.location, getComputedStyle: g.getComputedStyle };
  g.document = { title: 'S25 | Flipkart', contentType: 'text/html', documentElement: { lang: 'en-IN' }, querySelectorAll: pick, querySelector: () => null };
  g.location = { hostname: 'www.flipkart.com', protocol: 'https:', href: 'https://www.flipkart.com/s25/p/itm21a6fef66d537?pid=MOBH8G3PZKZHZVJG' };
  g.getComputedStyle = () => ({ fontSize: '24px', textDecorationLine: 'none' });
  try {
    const parts = X.collectPage(null);
    for (const k of ['host', 'protocol', 'lang', 'contentType', 'docTitle', 'jsonld', 'meta', 'micro', 'h1', 'visiblePrice', 'buyCount', 'url', 'loc']) assert.ok(k in parts && parts[k] !== undefined, k);
    assert.equal(parts.protocol, 'https:'); assert.equal(parts.visiblePrice, '₹91,499'); assert.equal(parts.buyCount, 1);
    const p = X.extractProduct(parts, X.shopFor(parts.host, parts.lang));
    assert.equal(p.title, 'Samsung Galaxy S25 5G (256 GB) (12 GB RAM)'); assert.equal(p.price, 91499);
    assert.equal(X.marketKey(parts.loc), 'flipkart:MOBH8G3PZKZHZVJG');
  } finally { Object.assign(g, saved); }
});
test('a collapsed h1 ending in "...more" (live Flipkart page, 2026-12-17) never replaces the data name', () => {
  const p = extractPage(page('www.flipkart.com', { lang: 'en-IN', jsonld: [J([{ '@type': 'Product', name: 'Samsung Galaxy S25 5G Snapdragon (Silver Shadow, 128 GB)', brand: { name: 'Samsung' }, offers: { price: 57999, priceCurrency: 'INR' } }])],
    h1: 'Samsung Galaxy S25 5G Snapdragon (Silver Shadow, 128 GB) (12 GB R...more', visiblePrice: '₹57,999', buyCount: 1 }));
  assert.equal(p.title, 'Samsung Galaxy S25 5G Snapdragon (128 GB)'); assert.equal(p.price, 57999);
  assert.equal(extractPage(page('www.someshop.in', { h1: 'Boat Rockerz 450 Bluetooth Head...more', visiblePrice: '₹1,499', buyCount: 1 })), null); // a cut-off h1 alone names nothing
});
