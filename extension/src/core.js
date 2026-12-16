// Shared, pure logic for the Landed extension. A classic script (content scripts cannot be ES modules), so it hangs its
// exports on globalThis.LandedExt. The service worker loads it with importScripts, the content script through the manifest,
// lib/ext.js and the tests through a plain import. No network, no DOM, no eval.
(function () {
  const X = (globalThis.LandedExt = globalThis.LandedExt || {});
  X.VERSION = '0.1.0';
  X.API_ORIGIN = 'https://landed-wheat.vercel.app';

  // The only shops the extension runs on. Country and currency are the shop's home market.
  // Each entry: title and price selectors are a single #id or .class, used only when the page has no structured data.
  X.SHOPS = {
    'amazon.in': { country: 'IN', currency: 'INR', title: '#productTitle', price: '.a-offscreen' },
    'amazon.com': { country: 'US', currency: 'USD', title: '#productTitle', price: '.a-offscreen' },
    'amazon.co.uk': { country: 'GB', currency: 'GBP', title: '#productTitle', price: '.a-offscreen' },
    'amazon.de': { country: 'DE', currency: 'EUR', title: '#productTitle', price: '.a-offscreen' },
    'amazon.ae': { country: 'AE', currency: 'AED', title: '#productTitle', price: '.a-offscreen' },
    'flipkart.com': { country: 'IN', currency: 'INR', title: '.VU-ZEz', price: '.Nx9bqj' },
    'croma.com': { country: 'IN', currency: 'INR', title: '.pd-title', price: '#pdp-product-price' },
    'reliancedigital.in': { country: 'IN', currency: 'INR', title: '.pdp__title', price: '.pdp__offerPrice' },
    'bestbuy.com': { country: 'US', currency: 'USD', title: '.sku-title', price: '.priceView-customer-price' },
    'walmart.com': { country: 'US', currency: 'USD', title: '#main-title', price: '.price-characteristic' },
    'ebay.com': { country: 'US', currency: 'USD', title: '.x-item-title__mainTitle', price: '.x-price-primary' },
    'currys.co.uk': { country: 'GB', currency: 'GBP', title: '.product-name', price: '.product-price' },
    'argos.co.uk': { country: 'GB', currency: 'GBP', title: '.product-title', price: '.product-price' },
    'mediamarkt.de': { country: 'DE', currency: 'EUR', title: '.product-title', price: '.product-price' },
    'noon.com': { country: 'AE', currency: 'AED', title: '.product-title', price: '.priceNow' },
  };

  // Exact host or a subdomain of a listed shop. "amazon.in.evil.com", "evil-amazon.in" and "amaz0n.in" are refused.
  X.matchShop = function (host) {
    const h = String(host || '').toLowerCase().replace(/\.$/, '');
    if (!/^[a-z0-9.-]{1,253}$/.test(h)) return null;
    for (const d of Object.keys(X.SHOPS)) if (h === d || h.endsWith('.' + d)) return { domain: d, ...X.SHOPS[d] };
    return null;
  };

  // Content-script match patterns for the manifest, derived from SHOPS so the two never drift (a test compares them).
  // In Chrome match patterns "*.amazon.in" covers amazon.in itself and every subdomain.
  X.matchPatterns = () => Object.keys(X.SHOPS).map((d) => `https://*.${d}/*`);

  // "0.10.0" > "0.9.3". Missing parts count as 0. Anything unparsable is treated as 0.0.0, so a bad value never unlocks.
  X.cmpVersion = function (a, b) {
    const p = (v) => (/^\d+(\.\d+){0,3}$/.test(String(v)) ? String(v).split('.').map(Number) : [0]);
    const x = p(a), y = p(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
    return 0;
  };

  // A connect message from the Landed site. Only the short-lived access token travels (never the refresh token: sharing it
  // would rotate the site's own session away). Returns the record to store, or null.
  const JWT = /^[\w-]{10,2000}\.[\w-]{10,4000}\.[\w-]{10,1000}$/;
  X.validateConnect = function (msg, senderOrigin, now) {
    if (senderOrigin !== X.API_ORIGIN || !msg || msg.type !== 'landed-connect') return null;
    if (typeof msg.access !== 'string' || !JWT.test(msg.access)) return null;
    const exp = Number(msg.exp);
    if (!(exp > now)) return null;
    const plan = typeof msg.plan === 'string' && /^[\w.-]{10,2000}$/.test(msg.plan) ? msg.plan : null;
    return { access: msg.access, exp: Math.min(exp, now + 2 * 3600 * 1000), plan, connectedAt: now }; // never trust a long expiry from a page
  };

  X.DESTS = ['IN', 'US', 'GB', 'DE', 'AE'];

  // The exact body the extension sends. Only these fields leave the browser; pageUrl is reduced to its host.
  X.buildCheckBody = function (product, host, dest, auto) {
    const s = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);
    return { title: s(product.title, 300), brand: s(product.brand, 80), model: s(product.model, 80), gtin: s(product.gtin, 14),
      price: Number.isFinite(product.price) ? product.price : null, currency: s(product.currency, 3), host: String(host || '').toLowerCase().slice(0, 253),
      dest: X.DESTS.includes(dest) ? dest : 'IN', auto: auto === true };
  };
})();
