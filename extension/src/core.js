// Shared, pure logic for the Landed extension. A classic script (content scripts cannot be ES modules), so it hangs its
// exports on globalThis.LandedExt. The service worker loads it with importScripts, the content script through the manifest,
// lib/ext.js and the tests through a plain import. No network, no DOM, no eval.
(function () {
  const X = (globalThis.LandedExt = globalThis.LandedExt || {});
  X.VERSION = '0.3.0';
  X.API_ORIGIN = 'https://landed-wheat.vercel.app';

  // Shops where the optional automatic badge runs (manifest content scripts). The popup works on any https page.
  // Country and currency are the shop's home market. title and price are CSS selectors (price may be a list tried in
  // order), used only when the page has no structured data.
  const AMZ_PRICE = ['#corePriceDisplay_desktop_feature_div .a-price .a-offscreen', '#corePrice_feature_div .a-offscreen', '#corePrice_desktop .a-offscreen', '.a-price .a-offscreen'];
  X.SHOPS = {
    'amazon.in': { country: 'IN', currency: 'INR', title: '#productTitle', price: AMZ_PRICE },
    'amazon.com': { country: 'US', currency: 'USD', title: '#productTitle', price: AMZ_PRICE },
    'amazon.co.uk': { country: 'GB', currency: 'GBP', title: '#productTitle', price: AMZ_PRICE },
    'amazon.de': { country: 'DE', currency: 'EUR', title: '#productTitle', price: AMZ_PRICE },
    'amazon.ae': { country: 'AE', currency: 'AED', title: '#productTitle', price: AMZ_PRICE },
    'flipkart.com': { country: 'IN', currency: 'INR', title: '.VU-ZEz', price: '.Nx9bqj' },
    'croma.com': { country: 'IN', currency: 'INR', title: '.pd-title', price: '#pdp-product-price' },
    'reliancedigital.in': { country: 'IN', currency: 'INR', title: null, price: ['.product-price', '.pdp__offerPrice'] }, // its h1 is also on category pages: JSON-LD names the product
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

  // A public shop host name, or null: needs a dot and an alphabetic top-level label, so IP literals, localhost and
  // single-label names fail; internal suffixes and Landed itself are refused too.
  const INTERNAL = /\.(local|localhost|internal|intranet|lan|home|corp|test|example|invalid|onion|arpa)$/;
  X.publicHost = function (host) {
    const h = String(host || '').toLowerCase().replace(/\.$/, '');
    if (h.length > 253 || !/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/.test(h)) return null;
    if (INTERNAL.test(h) || h === new URL(X.API_ORIGIN).hostname) return null;
    return h;
  };

  X.CURRENCY_OF = { IN: 'INR', US: 'USD', GB: 'GBP', DE: 'EUR', AE: 'AED' };
  const TLDS = [['.in', 'IN'], ['.uk', 'GB'], ['.de', 'DE'], ['.ae', 'AE'], ['.us', 'US']];
  X.hostCountry = (host) => { const h = String(host || '').toLowerCase(); for (const [t, c] of TLDS) if (h.endsWith(t)) return c; return null; };
  // From <html lang="en-IN">. en-US is left out: it is the default on sites everywhere, so it says nothing about the shop.
  X.langCountry = (lang) => { const m = /^[a-z]{2,3}[-_]([a-z]{2})$/i.exec(String(lang || '')); const c = m && m[1].toUpperCase(); return ['IN', 'GB', 'DE', 'AE'].includes(c) ? c : null; };

  // The shop profile for any page: a listed shop, else a generic one whose country and currency come from the domain
  // ending or the page language when that is unambiguous (a .com page gets none, so a bare "$" is never taken as USD).
  X.shopFor = function (host, lang) {
    const s = X.matchShop(host);
    if (s) return s;
    const h = X.publicHost(host);
    if (!h) return null;
    const country = X.hostCountry(h) || X.langCountry(lang);
    return { domain: h.replace(/^www\./, ''), country, currency: country ? X.CURRENCY_OF[country] : null, generic: true };
  };

  // PRIVATE LOCAL HISTORY: prices the user's own checks read, kept in chrome.storage.local only, never sent anywhere.
  // Key: the page address without tracking parameters or fragment (only a few product-identifying parameters stay).
  const KEEP_PARAMS = ['pid', 'id', 'sku', 'variant', 'product_id', 'productid', 'itemid', 'item', 'p'];
  X.pageKey = function (url, host) {
    let u; try { u = new URL(url); } catch { return null; }
    if (u.protocol !== 'https:' || (host && u.hostname !== host)) return null; // a canonical link to another site is ignored
    const q = new URLSearchParams();
    for (const [k, v] of u.searchParams) if (KEEP_PARAMS.includes(k.toLowerCase())) q.append(k, v);
    const qs = q.toString();
    return (u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '') + (qs ? '?' + qs : '')).slice(0, 300);
  };
  // Marketplace product ID from a page address, the key of the "seen on" price series (lib/obs.js reuses this):
  // Amazon "amazon.<tld>:<ASIN>" from /dp/<ASIN> or /gp/product/<ASIN>; Flipkart "flipkart:<pid>" from ?pid=, else the itm id.
  X.marketKey = function (url) {
    let u; try { u = new URL(url); } catch { return null; }
    if (u.protocol !== 'https:') return null;
    const h = u.hostname.toLowerCase().replace(/^(www|m|smile)\./, '');
    const amz = /^amazon\.(com|in|co\.uk|de|ae|ca|com\.au|fr|it|es|co\.jp|sa|sg|nl|se|pl|com\.tr|com\.mx|com\.br|eg)$/.exec(h);
    if (amz) { const m = /\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?:[/?]|$)/i.exec(u.pathname); return m ? `amazon.${amz[1]}:${m[1].toUpperCase()}` : null; }
    if (h === 'flipkart.com' || h === 'dl.flipkart.com') {
      const pid = u.searchParams.get('pid');
      if (pid && /^[A-Z0-9]{8,20}$/i.test(pid)) return 'flipkart:' + pid.toUpperCase();
      const m = /\/p\/(itm[a-z0-9]{6,20})(?:[/?]|$)/i.exec(u.pathname);
      return m ? 'flipkart:' + m[1].toLowerCase() : null;
    }
    return null;
  };
  X.MARKET_KEY = /^(amazon\.[a-z.]{2,7}:[A-Z0-9]{10}|flipkart:([A-Z0-9]{8,20}|itm[a-z0-9]{6,20}))$/;

  X.OWN_MAX_PAGES = 200; X.OWN_MAX_POINTS = 90;
  // db: { [pageKey]: { t: title, u: last update ms, pts: [[dayISO, price, currency]] } }. Returns a new, trimmed db.
  X.addOwnPoint = function (db, key, title, price, currency, now) {
    const out = { ...(db && typeof db === 'object' ? db : {}) };
    if (!key || !(price > 0) || !Number.isFinite(price) || !/^[A-Z]{3}$/.test(String(currency))) return out;
    const d = new Date(now).toISOString().slice(0, 10);
    const e = out[key] || { pts: [] };
    const pts = (Array.isArray(e.pts) ? e.pts : []).filter((p) => !(p[0] === d && p[2] === currency)); // one point per day: the latest check wins
    pts.push([d, Math.round(price * 100) / 100, currency]);
    out[key] = { t: String(title || '').slice(0, 120), u: now, pts: pts.slice(-X.OWN_MAX_POINTS) };
    const keys = Object.keys(out);
    if (keys.length > X.OWN_MAX_PAGES) keys.sort((a, b) => (out[a].u || 0) - (out[b].u || 0)).slice(0, keys.length - X.OWN_MAX_PAGES).forEach((k) => delete out[k]); // oldest first
    return out;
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
    return { title: s(product.title, 300), brand: s(product.brand, 80), model: s(product.model, 80), gtin: s(product.gtin, 14), pid: typeof product.pid === 'string' && X.MARKET_KEY.test(product.pid) ? product.pid : null,
      price: Number.isFinite(product.price) ? product.price : null, currency: s(product.currency, 3), host: String(host || '').toLowerCase().slice(0, 253),
      dest: X.DESTS.includes(dest) ? dest : 'IN', auto: auto === true };
  };
})();
