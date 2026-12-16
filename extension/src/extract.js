// Reads ONE product from the page the user is on: title, brand, model, GTIN, price and currency. Pure: the content script
// collects the raw parts from the DOM (JSON-LD text, meta tags, microdata, two selector texts) and this turns them into a
// product, or null when the page is not a product page. Nothing else on the page, in the history or in other tabs is read.
(function () {
  const X = (globalThis.LandedExt = globalThis.LandedExt || {});
  const CURRENCIES = ['USD', 'INR', 'EUR', 'GBP', 'AED'];
  const clean = (v, n = 300) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const nameOf = (v) => clean(Array.isArray(v) ? v[0] : v && typeof v === 'object' ? v.name : v, 80);

  // Price text in many formats: 1,29,999.00 (Indian), 1,299.00 (US), 1.299,00 and 1 299,00 (European), 12,50 (decimal comma).
  X.parseAmount = function (v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
    const t = String(v ?? '').replace(/[^\d.,\s  ]/g, ' ').trim().replace(/(\d)[\s  ]+(?=\d{3}\b)/g, '$1');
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
    if (/US\$|\bUSD\b/.test(t)) return 'USD';
    if (t.includes('$')) return shopCurrency === 'USD' ? 'USD' : null;
    return /\d/.test(t) ? shopCurrency || null : null;
  };

  X.parsePrice = function (text, code, shopCurrency) {
    const amount = X.parseAmount(text), currency = X.currencyOf(text, code, shopCurrency);
    return amount > 0 && amount < 1e8 && currency ? { amount: Math.round(amount * 100) / 100, currency } : null;
  };

  const isProduct = (n) => n && typeof n === 'object' && [].concat(n['@type'] || []).some((t) => /^(https?:\/\/schema\.org\/)?(Product|ProductModel|IndividualProduct)$/i.test(String(t)));
  // Walks JSON-LD: a single object, an array, an @graph, or a Product nested in mainEntity / itemListElement. Depth-limited.
  function findProducts(node, out, depth) {
    if (!node || typeof node !== 'object' || depth > 5 || out.length >= 5) return;
    if (Array.isArray(node)) { for (const n of node) findProducts(n, out, depth + 1); return; }
    if (isProduct(node)) out.push(node);
    for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item', 'hasVariant']) if (node[k]) findProducts(node[k], out, depth + 1);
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

  // parts: { jsonld: [string], meta: { 'og:title': ..., 'product:price:amount': ... }, micro: { name, price, priceCurrency, brand, gtin13, mpn },
  //          title: text of the shop's title element or null, price: text of the shop's price element or null }
  X.extractProduct = function (parts, shop) {
    const cur = shop && shop.currency;
    const found = { title: '', brand: '', model: '', gtin: null, price: null, source: null };
    const take = (src, f) => { if (!found.title && f.title) { found.title = f.title; found.source = found.source || src; }
      if (!found.brand && f.brand) found.brand = f.brand; if (!found.model && f.model) found.model = f.model;
      if (!found.gtin && f.gtin) found.gtin = f.gtin; if (!found.price && f.price) { found.price = f.price; found.source = found.source || src; } };

    const nodes = [];
    for (const txt of (parts && parts.jsonld) || []) { try { findProducts(JSON.parse(txt), nodes, 0); } catch { /* broken JSON-LD is skipped */ } }
    for (const n of nodes) take('jsonld', { title: clean(n.name), brand: nameOf(n.brand) || nameOf(n.manufacturer), model: nameOf(n.model) || clean(n.mpn, 80), gtin: gtinOf(n), price: offerPrice(n.offers, cur) });

    const mi = (parts && parts.micro) || {};
    if (mi.name || mi.price) take('microdata', { title: clean(mi.name), brand: clean(mi.brand, 80), model: clean(mi.model || mi.mpn, 80), gtin: gtinOf(mi), price: mi.price ? X.parsePrice(mi.price, mi.priceCurrency, cur) : null });

    const m = (parts && parts.meta) || {};
    const ogProduct = /product/i.test(m['og:type'] || '') || m['product:price:amount'] || m['og:price:amount'];
    if (ogProduct) take('meta', { title: clean(m['og:title']), brand: clean(m['product:brand'], 80), gtin: gtinOf({ gtin: m['product:upc'] || m['product:ean'] || m['product:gtin'] }),
      price: (m['product:price:amount'] || m['og:price:amount']) ? X.parsePrice(m['product:price:amount'] || m['og:price:amount'], m['product:price:currency'] || m['og:price:currency'], cur) : null });

    // Visible markup, only for the shop's own product-title element (a search or category page has none).
    if (parts && parts.title) take('visible', { title: clean(parts.title), price: parts.price ? X.parsePrice(parts.price, null, cur) : null });

    if (!found.title || found.title.length < 3) return null; // not a product page, or nothing we can name
    return { title: found.title, brand: found.brand || null, model: found.model || null, gtin: found.gtin, price: found.price ? found.price.amount : null, currency: found.price ? found.price.currency : null, source: found.source };
  };
})();
