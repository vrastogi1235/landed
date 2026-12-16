// Runs only on the supported shop domains in the manifest. On a product page it shows one small badge in a closed Shadow DOM.
// Nothing is sent anywhere until the user clicks the badge (or turns on auto-check, which the server allows for pass holders only).
(function () {
  const X = globalThis.LandedExt;
  const shop = X.matchShop(location.hostname);
  if (!shop || window.top !== window) return; // not a supported shop, or inside a frame

  const META = ['og:title', 'og:type', 'product:price:amount', 'product:price:currency', 'og:price:amount', 'og:price:currency', 'product:brand', 'product:upc', 'product:ean', 'product:gtin'];
  const MICRO = ['name', 'price', 'priceCurrency', 'brand', 'model', 'mpn', 'gtin', 'gtin8', 'gtin12', 'gtin13', 'gtin14'];
  const text = (el) => (el ? (el.getAttribute('content') || el.textContent || '').trim().slice(0, 500) : null);

  // Reads only the product markup of this page: JSON-LD blocks, a few meta tags, schema.org microdata and two shop selectors.
  function readParts() {
    const jsonld = [...document.querySelectorAll('script[type="application/ld+json"]')].slice(0, 20).map((s) => (s.textContent || '').slice(0, 300000));
    const meta = {};
    for (const k of META) { const el = document.querySelector(`meta[property="${k}"], meta[name="${k}"]`); if (el) meta[k] = el.getAttribute('content') || ''; }
    const micro = {}, scope = document.querySelector('[itemtype*="schema.org/Product"]');
    if (scope) for (const k of MICRO) { const el = scope.querySelector(`[itemprop="${k}"]`); if (el) micro[k] = text(el); }
    return { jsonld, meta, micro, title: text(document.querySelector(shop.title)), price: text(document.querySelector(shop.price)) };
  }
  const product = () => X.extractProduct(readParts(), shop); // read again at click time: shops change product without reloading

  if (!product()) return; // not a product page: no badge, nothing read further

  const host = document.createElement('landed-ext');
  const root = host.attachShadow({ mode: 'closed' });
  const css = `:host{all:initial}.b{position:fixed;right:16px;bottom:16px;z-index:2147483647;font:14px/1.4 system-ui,sans-serif;color:#141414}
  button.badge{background:#FFD92E;border:2px solid #141414;border-radius:999px;padding:8px 14px;font:600 14px system-ui,sans-serif;cursor:pointer}
  .p{width:320px;max-width:calc(100vw - 32px);background:#fff;border:2px solid #141414;border-radius:12px;padding:14px;box-shadow:0 6px 24px rgba(0,0,0,.2)}
  .p h2{font:700 16px system-ui,sans-serif;margin:0 0 6px}.p p{margin:4px 0}.p a{color:#0b57d0}.p ul{padding-left:18px;margin:6px 0}.m{color:#555;font-size:12px}
  .x{float:right;background:none;border:0;font-size:18px;cursor:pointer}`;
  try { const sh = new CSSStyleSheet(); sh.replaceSync(css); root.adoptedStyleSheets = [sh]; } catch { const s = document.createElement('style'); s.textContent = css; root.append(s); }
  const wrap = document.createElement('div'); wrap.className = 'b'; root.append(wrap);
  const el = (tag, cls, t) => { const e = document.createElement(tag); if (cls) e.className = cls; if (t != null) e.textContent = t; return e; };
  const link = (href, t, sponsored) => { const a = el('a', null, t); a.href = href; a.target = '_blank'; a.rel = sponsored ? 'sponsored noopener noreferrer nofollow' : 'noopener noreferrer nofollow'; return a; };

  function badge() {
    const b = el('button', 'badge', 'Check cheaper on Landed');
    b.type = 'button'; b.title = 'Sends this product\'s name and price to Landed to compare';
    b.addEventListener('click', () => run(false));
    wrap.replaceChildren(b);
  }
  function panel(v) {
    const p = el('div', 'p'), close = el('button', 'x', '×');
    close.type = 'button'; close.setAttribute('aria-label', 'Close'); close.addEventListener('click', badge);
    p.append(close, el('h2', null, v.title));
    for (const l of v.lines) p.append(el('p', null, l));
    if (v.disclosure) p.append(el('p', 'm', v.disclosure)); // shown above the links, before anything can be clicked
    if (v.alternatives.length) { const ul = el('ul'); for (const a of v.alternatives) { const li = el('li'); li.append(link(a.url, a.label, a.affiliate)); ul.append(li); } p.append(ul); }
    if (v.more) { const m = el('p'); m.append(link(v.more, 'See the full comparison on Landed', false)); p.append(m); }
    if (v.checked) p.append(el('p', 'm', 'Prices checked ' + new Date(v.checked).toLocaleString()));
    wrap.replaceChildren(p);
  }
  function run(auto) {
    const prod = product();
    if (!prod) { panel(X.describe({ state: 'unidentified', message: 'This page no longer shows a product we can read.' })); return; }
    if (!auto) panel({ title: 'Checking…', lines: ['Comparing landed prices in other shops and countries.'], alternatives: [], disclosure: null, more: null, checked: null });
    chrome.runtime.sendMessage({ type: 'check', product: prod, host: location.hostname, auto }, (r) => {
      if (chrome.runtime.lastError) r = { state: 'error', message: 'The extension was updated. Reload the page.' };
      if (auto && (!r || r.state !== 'cheaper')) return; // auto-check stays quiet unless it found something
      panel(X.describe(r));
    });
  }

  document.documentElement.append(host);
  badge();
  chrome.storage.local.get('autoCheck').then((s) => { if (s.autoCheck === true) run(true); }).catch(() => {});
  chrome.runtime.onMessage.addListener((msg, sender) => { if (sender.id === chrome.runtime.id && msg && msg.type === 'open') run(false); });
})();
