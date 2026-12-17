// Reads ONE product from the page the user is on: title, brand, model, GTIN, price and currency. Pure: collect.js gathers
// the raw parts in the page (JSON-LD text, meta tags, microdata, the first h1, a visible price, the count of buy buttons)
// and this turns them into a product, or null when the page is not a product page. Works on any shop: the per-shop
// selectors are an optional extra for the listed shops.
(function () {
  const X = (globalThis.LandedExt = globalThis.LandedExt || {});
  const CURRENCIES = ['USD', 'INR', 'EUR', 'GBP', 'AED'];
  const clean = (v, n = 300) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const nameOf = (v) => clean(Array.isArray(v) ? v[0] : v && typeof v === 'object' ? v.name : v, 80);

  // Price text in many formats: 1,29,999.00 (Indian), 1,299.00 (US), 1.299,00 and 1 299,00 (European), 12,50 (decimal comma).
  X.parseAmount = function (v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
    const t = String(v ?? '').replace(/[^\d.,\s  ]/g, ' ').trim().replace(/(\d)[\s  ]+(?=\d{3}\b)/g, '$1');
    const m = t.match(/\d[\d.,]*/);
    if (!m) return NaN;
    const s = m[0].replace(/[.,]$/, '');
    if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.')); // 1.299,00
    if (/^\d+,\d{1,2}$/.test(s)) return Number(s.replace(',', '.')); // 12,50
    return Number(s.replace(/,/g, ''));
  };

  // Currency from a code or the symbol in the text. A bare "$" counts as USD only on a US shop; otherwise unknown (null).
  X.currencyOf = function (text, code, shopCurrency) {
    const c = clean(code, 3).toUpperCase();
    if (c) return CURRENCIES.includes(c) ? c : null; // an explicit code we do not support (CAD, CHF) is never relabelled
    const t = String(text ?? '');
    if (/₹|\bINR\b|\bRs\.?/i.test(t)) return 'INR';
    if (/£|\bGBP\b/.test(t)) return 'GBP';
    if (/€|\bEUR\b/.test(t)) return 'EUR';
    if (/\bAED\b|د\.إ/.test(t)) return 'AED';
    if (/US\s?\$|\bUSD\b/.test(t)) return 'USD';
    if (/\b(C|A|S|NZ|HK|R)\$/.test(t)) return null; // other dollars
    if (t.includes('$')) return shopCurrency === 'USD' ? 'USD' : null;
    return /\d/.test(t) ? shopCurrency || null : null;
  };

  X.parsePrice = function (text, code, shopCurrency) {
    const amount = X.parseAmount(text), currency = X.currencyOf(text, code, shopCurrency);
    return amount > 0 && amount < 1e8 && currency ? { amount: Math.round(amount * 100) / 100, currency } : null;
  };

  // Shop names, colour words and sales phrases come off; model, storage, RAM and size stay.
  const COLOUR = /\b(black|white|blue|navy|red|green|gr[ae]y|silver|gold|pink|purple|violet|yellow|orange|brown|beige|cream|ivory|teal|cyan|mint|lavender|graphite|titanium|midnight|starlight|bronze|copper|rose|coral|maroon|olive|charcoal|onyx|obsidian|lilac|aqua|natural|desert)\b/i;
  const colourOnly = (s) => !/\d/.test(s) && s.trim().split(/\s+/).length <= 4 && COLOUR.test(s);
  const NOISE = /\s*(\bbuy\b.*\bonline\b|\bonline at best prices?\b|\bat best prices?\b|\bprice in india\b|\bwith free (shipping|delivery)\b|\bshop now\b|\bonline shopping\b|\bonline$).*$/i;
  X.cleanTitle = function (title, site) {
    const raw = clean(title);
    let t = raw.replace(/^buy\s+/i, '');
    const label = String(site || '').toLowerCase().replace(/^www\./, '').split('.')[0];
    const isSite = (s) => { const x = s.toLowerCase().trim(); return !x || (label.length > 2 && x.replace(/[^a-z0-9]/g, '').includes(label.replace(/[^a-z0-9]/g, '')) && x.split(/\s+/).length <= 3) || /\.(com|in|co\.uk|de|ae)$/.test(x) || /^(electronics|mobiles?|online shopping|shop)$/.test(x); };
    const parts = t.split(/\s+[|\u2013\u2014-]\s+|:\s+/);
    while (parts.length > 1 && isSite(parts[parts.length - 1])) parts.pop();
    while (parts.length > 1 && isSite(parts[0])) parts.shift();
    if (parts.length > 1 && parts[0].length >= 8 && parts.join(' ').length > 80) parts.splice(1); // "boAt Airdopes 161 | Wireless Earbuds with ..."
    t = parts.join(' - ').replace(NOISE, '').trim() || raw;
    t = t.replace(/\(([^()]*)\)/g, (_, inner) => { const keep = inner.split(',').map((s) => s.trim()).filter((s) => s && !colourOnly(s)); return keep.length ? `(${keep.join(', ')})` : ''; });
    t = t.split(/,\s*/).filter((s, i) => i === 0 || !colourOnly(s)).join(', '); // "..., 8 GB RAM, Yellow, Mobile Phone"
    for (let m; (m = /\s+-\s+([^,()-]+)$/.exec(t)) && colourOnly(m[1]);) t = t.slice(0, m.index); // trailing " - Black"
    return t.replace(/\s+/g, ' ').replace(/[\s,|-]+$/, '').trim();
  };

  const isProduct = (n) => n && typeof n === 'object' && [].concat(n['@type'] || []).some((t) => /^(https?:\/\/schema\.org\/)?(Product|ProductModel|IndividualProduct)$/i.test(String(t)));
  // Walks JSON-LD: a single object, an array, an @graph, or a Product nested in mainEntity / itemListElement. Depth-limited.
  // Products inside a list (itemListElement) are marked: several of them mean a search or category page.
  function findProducts(node, out, depth, inList) {
    if (!node || typeof node !== 'object' || depth > 6 || out.length >= 30) return;
    if (Array.isArray(node)) { for (const n of node) findProducts(n, out, depth + 1, inList); return; }
    if (isProduct(node)) out.push({ n: node, inList });
    for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'item', 'hasVariant']) if (node[k]) findProducts(node[k], out, depth + 1, inList);
    if (node.itemListElement) findProducts(node.itemListElement, out, depth + 1, true);
  }
  function offerPrice(offers, shopCurrency) {
    for (const o of [].concat(offers || [])) {
      if (!o || typeof o !== 'object') continue;
      const spec = [].concat(o.priceSpecification || [])[0] || {};
      const raw = o.price ?? o.lowPrice ?? spec.price;
      if (raw == null) continue;
      const p = X.parsePrice(typeof raw === 'number' ? raw : String(raw), o.priceCurrency || spec.priceCurrency, shopCurrency);
      if (p) return p;
    }
    return null;
  }
  const gtinOf = (o) => { for (const k of ['gtin13', 'gtin12', 'gtin14', 'gtin8', 'gtin', 'isbn']) { const g = clean(o && o[k], 20).replace(/\D/g, ''); if (/^\d{8,14}$/.test(g)) return g; } return null; };
  const NOT_PRODUCT = /^(your |my )?(shopping )?(cart|basket|bag|trolley|checkout)\b|\bsearch results?\b|^results for\b|^showing \d|\d+ (results|items|products) (for|found)\b/i;

  // parts (from collect.js): { host, lang, contentType, docTitle, jsonld: [string], meta: { 'og:type': ... }, micro: { name, price, ... },
  //   h1, title: shop title selector text, price: shop price selector text, visiblePrice, buyCount }
  // shop: X.shopFor(host, lang). Returns the product, or null when this is not a product page.
  X.extractProduct = function (parts, shop) {
    parts = parts || {};
    if (parts.contentType && !/html/i.test(parts.contentType)) return null; // a PDF or an image is never a product page
    const cur = shop && shop.currency;
    const m = parts.meta || {}, mi = parts.micro || {};
    const found = { title: '', brand: '', model: '', gtin: null, price: null, source: null };
    const take = (src, f) => { if (!found.title && f.title) { found.title = f.title; found.source = found.source || src; }
      if (!found.brand && f.brand) found.brand = f.brand; if (!found.model && f.model) found.model = f.model;
      if (!found.gtin && f.gtin) found.gtin = f.gtin; if (!found.price && f.price) { found.price = f.price; found.source = found.source || src; } };

    const all = [];
    for (const txt of parts.jsonld || []) { try { findProducts(JSON.parse(txt), all, 0, false); } catch { /* broken JSON-LD is skipped */ } }
    const listed = all.filter((x) => x.inList), own = all.filter((x) => !x.inList);
    const article = /article|blog/i.test(m['og:type'] || '');
    // Several listed products mean a search or category page. A review post's Product markup without an offer is not a shop page.
    const ld = (own.length ? own : listed.length === 1 ? listed : []).map((x) => x.n).filter((n) => !article || n.offers);
    for (const n of ld) take('jsonld', { title: clean(n.name), brand: nameOf(n.brand) || nameOf(n.manufacturer), model: nameOf(n.model) || clean(n.mpn, 80), gtin: gtinOf(n), price: offerPrice(n.offers, cur) });

    // A collapsed h1 ends in '...more' (Flipkart, seen on a live page): drop the cut-off tail, never use it to lengthen a name.
    const rawHeading = clean(parts.h1 || ''), cutOff = /(\.\.\.|\u2026)\s*(more|read more)?$/i.test(rawHeading);
    const heading = cutOff ? '' : rawHeading;
    if (!ld.length && (NOT_PRODUCT.test(heading) || NOT_PRODUCT.test(clean(parts.docTitle)) || (listed.length >= 2 && !own.length))) return null;

    if (mi.name || mi.price) take('microdata', { title: clean(mi.name), brand: clean(mi.brand, 80), model: clean(mi.model || mi.mpn, 80), gtin: gtinOf(mi), price: mi.price ? X.parsePrice(mi.price, mi.priceCurrency, cur) : null });

    const metaPrice = m['product:price:amount'] || m['og:price:amount'];
    if ((/product/i.test(m['og:type'] || '') || metaPrice) && !article) take('meta', { title: clean(m['og:title']), brand: clean(m['product:brand'], 80),
      gtin: gtinOf({ gtin: m['product:upc'] || m['product:ean'] || m['product:gtin'] }), price: metaPrice ? X.parsePrice(metaPrice, m['product:price:currency'] || m['og:price:currency'], cur) : null });

    // The listed shop's own product-title element (a search or category page has none).
    if (parts.title) take('visible', { title: clean(parts.title), price: parts.price ? X.parsePrice(parts.price, null, cur) : null });

    // Any other shop: one h1, a few buy buttons (a list page has many) and a price shown near the h1.
    const buy = parts.buyCount >= 1 && parts.buyCount <= 6;
    const vis = parts.visiblePrice ? X.parsePrice(parts.visiblePrice, null, cur) : null;
    // (A price in a currency we cannot name, such as a bare "$" on a .com shop, still counts as a price shown; it is not read.)
    if (!found.title && heading && buy && parts.visiblePrice && !article) take('page', { title: heading, price: vis });
    if (!found.title) return null; // not a product page, or nothing we can name

    // Named by its data but no price there: the shop's price element, the twitter price card, then the visible price.
    if (!found.price) {
      const tw = /price/i.test(m['twitter:label1'] || '') ? X.parsePrice(m['twitter:data1'], null, cur) : null;
      found.price = (parts.price && X.parsePrice(parts.price, null, cur)) || tw || vis;
    }
    // The h1 often adds what the data name leaves out: "Galaxy S25 (Navy, 256 GB)" in data, "... (12 GB RAM)" on the page.
    // og:title is often the h1 wrapped in sales words ("Buy <h1> Online - Croma"): the h1 is the cleaner name then.
    const lh = heading.toLowerCase(), lt = found.title.toLowerCase();
    if (heading.length <= 250 && ((heading.length > found.title.length && lh.startsWith(lt)) || (found.source === 'meta' && heading.length >= 3 && lt.includes(lh)))) found.title = heading;
    const title = X.cleanTitle(found.title,m['og:site_name'] || (shop && shop.domain) || parts.host);
    if (title.length < 3) return null;
    // Shop platforms fill brand with the store name and model with the page handle ("boAtlifestylein", "airdopes-161").
    const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const shopName = squash(String((shop && shop.domain) || parts.host || '').replace(/^www\./, '').split('.')[0]);
    if (found.brand && shopName.length > 3 && squash(found.brand) !== shopName && squash(found.brand).includes(shopName) && !squash(title).includes(squash(found.brand))) found.brand = '';
    if (/^[a-z0-9]+(-[a-z0-9]+)+$/.test(found.model)) found.model = '';
    return { title, brand: found.brand || null, model: found.model || null, gtin: found.gtin, price: found.price ? found.price.amount : null, currency: found.price ? found.price.currency : null, source: found.source };
  };
})();
