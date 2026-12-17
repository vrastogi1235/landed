// Collects the raw product parts of the page. It runs INSIDE the page: the popup injects it with
// chrome.scripting.executeScript (activeTab, only on the tab the user clicked the Landed icon on), and content.js calls it
// on the listed shops. executeScript sends the function's source, so it must use nothing from outside its own body.
// It reads product markup only (no forms, no cookies, no storage) and returns plain data; extract.js decides the product.
(function () {
  const X = (globalThis.LandedExt = globalThis.LandedExt || {});
  X.collectPage = function (sel) {
    const d = document, cut = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
    const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const textOf = (el) => (el ? cut(el.getAttribute('content') || el.textContent, 500) : null);
    const first = (list) => { for (const s of [].concat(list || [])) { try { const el = d.querySelector(s); if (el && cut(el.textContent || el.getAttribute('content'), 9)) return el; } catch { /* bad selector */ } } return null; };

    const jsonld = [...d.querySelectorAll('script[type="application/ld+json"]')].slice(0, 20).map((s) => (s.textContent || '').slice(0, 300000));
    const meta = {};
    for (const el of [...d.querySelectorAll('meta[property], meta[name]')].slice(0, 400)) {
      const k = (el.getAttribute('property') || el.getAttribute('name') || '').toLowerCase();
      if (/^(og:(title|type|site_name|price:amount|price:currency)|product:[a-z:]+|twitter:(label|data)[12])$/.test(k) && !(k in meta)) meta[k] = cut(el.getAttribute('content'), 300);
    }
    const micro = {}, scope = d.querySelector('[itemtype*="schema.org/Product" i]');
    if (scope) for (const k of ['name', 'price', 'priceCurrency', 'brand', 'model', 'mpn', 'gtin', 'gtin8', 'gtin12', 'gtin13', 'gtin14']) { const el = scope.querySelector(`[itemprop="${k}"]`); if (el) micro[k] = textOf(el); }
    const h1el = [...d.querySelectorAll('h1')].find(shown) || null;

    // A buy button for one product. A search or category page has many.
    const BUY = /^(add to (cart|bag|basket|trolley)|add to shopping (cart|bag)|buy now|buy it now|in den warenkorb|jetzt kaufen|pre-?order( now)?|notify me)$/i;
    let buyCount = 0;
    const isBuy = (el) => { const t = el.value || el.textContent || el.getAttribute('aria-label') || ''; return t.length < 80 && BUY.test(cut(t, 40)); };
    for (const el of [...d.querySelectorAll('button, input[type="submit"], input[type="button"], [role="button"], a, div, span')].slice(0, 8000)) // shops build buttons from divs
      if (isBuy(el) && ![...el.children].some(isBuy) && shown(el)) buyCount++; // the innermost match only

    // A conservative visible price: short text with a currency mark, shown, not struck through or labelled MRP or EMI,
    // within 1200 px of the h1; the largest font wins. Used only when the page has no price in its data.
    const CUR = /(₹|\brs\.?|\binr\b|\$|£|€|\baed\b|\bgbp\b|\beur\b|\busd\b)\s?\d|\d[\d.,]*\s?(€|₹|\baed\b)/i;
    const BAD = /strike|was-?price|old-?price|mrp|list-?price|regular|compare|crossed|emi|per-?month|saving|discount|unit-?price/i;
    const top = h1el ? h1el.getBoundingClientRect().top : 0;
    let best = null;
    const cands = new Set([...d.querySelectorAll('[itemprop="price"], [class*="price" i], [id*="price" i], [data-testid*="price" i]')].slice(0, 400));
    for (const el of [...d.querySelectorAll('span, div, p, strong, b, bdi, ins')].slice(0, 6000)) if (!el.childElementCount && /^\s*\S{0,4}\s?[\d.,\s]{1,14}\S{0,4}\s*$/.test(el.textContent || '')) cands.add(el);
    for (const el of cands) {
      const t = cut(el.getAttribute('content') && el.getAttribute('itemprop') === 'price' ? el.getAttribute('content') : el.textContent, 41);
      if (t.length > 40 || !CUR.test(t) || !shown(el) || el.closest('del, s, strike, header, footer, nav')) continue;
      let bad = false;
      for (let a = el, i = 0; a && i < 4; a = a.parentElement, i++) if (BAD.test(String(a.className && a.className.baseVal != null ? a.className.baseVal : a.className) + ' ' + (a.id || ''))) bad = true;
      const cs = getComputedStyle(el);
      if (bad || /line-through/.test(cs.textDecorationLine || cs.textDecoration || '')) continue;
      const dist = Math.abs(el.getBoundingClientRect().top - top);
      if (h1el && dist > 1200) continue;
      const size = parseFloat(cs.fontSize) || 0;
      if (!best || size > best.size || (size === best.size && dist < best.dist)) best = { t, size, dist };
    }

    // url and loc stay in the browser: they key the private local history and the marketplace product ID.
    const s = sel || {}, canon = d.querySelector('link[rel="canonical"]');
    return { host: location.hostname, url: (canon && canon.href) || location.href, loc: location.href, protocol: location.protocol, lang: d.documentElement.lang || '', contentType: d.contentType || '', docTitle: cut(d.title, 300),
      jsonld, meta, micro, h1: h1el ? cut(h1el.textContent, 300) : null, title: textOf(first(s.title)), price: textOf(first(s.price)), visiblePrice: best ? best.t : null, buyCount };
  };
})();
