// Optional automatic badge, only on the listed shop domains in the manifest. The popup does NOT depend on it: it reads the
// page itself at click time (activeTab). Here: a small badge in a closed Shadow DOM on product pages, kept in step with
// single-page navigation. Nothing is sent anywhere until the user clicks the badge (or turns on auto-check, which the
// server allows for pass holders only).
(function () {
  const X = globalThis.LandedExt;
  if (window.top !== window || !X.matchShop(location.hostname)) return; // inside a frame, or not a listed shop

  let current = null, shownFor = null, autoDone = null;
  // Registered first, so the extension can always reach this page, product or not.
  chrome.runtime.onMessage.addListener((msg, sender) => { if (sender.id === chrome.runtime.id && msg && msg.type === 'open' && current) run(false); });

  const read = () => {
    const shop = X.matchShop(location.hostname);
    const parts = X.collectPage({ title: shop.title, price: shop.price });
    const product = X.extractProduct(parts, X.shopFor(parts.host, parts.lang));
    if (product) product.pid = X.marketKey(parts.loc) || X.marketKey(parts.url); // Amazon ASIN or Flipkart pid
    return product ? { product, pageKey: X.pageKey(parts.url, parts.host) || X.pageKey(parts.loc) } : null;
  };

  const host = document.createElement('landed-ext');
  const root = host.attachShadow({ mode: 'closed' });
  const css = `:host{all:initial}.b{position:fixed;right:16px;bottom:16px;z-index:2147483647;font:14px/1.4 system-ui,sans-serif;color:#141414}
  button.badge{background:#FFD92E;border:2px solid #141414;border-radius:999px;padding:8px 14px;font:600 14px system-ui,sans-serif;cursor:pointer}
  .p{width:320px;max-width:calc(100vw - 32px);max-height:70vh;overflow:auto;background:#fff;border:2px solid #141414;border-radius:12px;padding:14px;box-shadow:0 6px 24px rgba(0,0,0,.2)}
  .p h2{font:700 16px system-ui,sans-serif;margin:0 0 6px}.p h3{font:700 13px system-ui,sans-serif;margin:10px 0 2px}.p p{margin:4px 0}.p a{color:#0b57d0}.p ul{padding-left:18px;margin:6px 0}.m{color:#555;font-size:12px}
  .x{float:right;background:none;border:0;font-size:18px;cursor:pointer}
  .h{width:240px;background:#fff;border:2px solid #141414;border-radius:12px;padding:8px 10px;margin-bottom:8px;box-shadow:0 4px 16px rgba(0,0,0,.15)}.h h3{margin:0 0 2px}.h p{margin:2px 0}`;
  try { const sh = new CSSStyleSheet(); sh.replaceSync(css); root.adoptedStyleSheets = [sh]; } catch { const s = document.createElement('style'); s.textContent = css; root.append(s); }
  const wrap = document.createElement('div'); wrap.className = 'b'; root.append(wrap);

  function badge() {
    const b = document.createElement('button');
    b.className = 'badge'; b.type = 'button'; b.textContent = 'Check cheaper on Landed';
    b.title = 'Sends this product\'s name and price to Landed to compare';
    b.addEventListener('click', () => run(false));
    wrap.replaceChildren(b);
  }
  function panel(v, own) {
    const p = document.createElement('div'), close = document.createElement('button'), body = document.createElement('div');
    p.className = 'p'; close.className = 'x'; close.type = 'button'; close.textContent = '×'; close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', badge);
    X.render(body, v, own);
    p.append(close, body);
    wrap.replaceChildren(p);
  }
  function run(auto) {
    const r = read(); // read again at click time
    if (!r) { panel(X.describe({ state: 'not_product', message: 'This page no longer shows one product we can read.' })); return; }
    if (!auto) panel({ title: 'Checking…', lines: ['Comparing landed prices in other shops and countries.'], alternatives: [] });
    chrome.runtime.sendMessage({ type: 'check', product: r.product, host: location.hostname, pageKey: r.pageKey, auto }, (res) => {
      if (chrome.runtime.lastError) res = { state: 'error', message: 'The extension was updated. Reload the page.' };
      if (auto && (!res || res.state !== 'cheaper')) return; // auto-check stays quiet unless it found something
      chrome.runtime.sendMessage({ type: 'own', pageKey: r.pageKey }, (own) => { void chrome.runtime.lastError; panel(X.describe(res), own || null); });
    });
  }

  // Shows or hides the badge for what the page is now. Single-page shops change product without a reload, and a content
  // script cannot see the page's own history.pushState, so the address, title and h1 are compared at most once a second.
  function evaluate() {
    const r = read();
    current = r;
    const key = r ? location.href : null;
    if (key === shownFor) return;
    shownFor = key;
    if (!r) { host.remove(); return; }
    if (!host.isConnected) document.documentElement.append(host);
    badge();
    miniHistory(r, key);
    if (autoDone !== key) { autoDone = key; chrome.storage.local.get('autoCheck').then((s) => { if (s.autoCheck === true) run(true); }).catch(() => {}); }
  }
  // Opt-in (off by default, asked once in the popup): a small price-history card above the button on Amazon and Flipkart.
  function miniHistory(r, key) {
    if (!r.product.pid) return;
    chrome.runtime.sendMessage({ type: 'history', product: r.product, host: location.hostname }, (h) => {
      void chrome.runtime.lastError;
      if (!h || shownFor !== key || !wrap.querySelector('button.badge')) return; // off, failed, or the page moved on
      const card = document.createElement('div');
      card.className = 'h';
      const page = h.page && h.page.points && h.page.points.length >= 2 ? h.page : null;
      X.render(card, { title: 'Price history', lines: [], alternatives: [], history: { landed: h.landed, page } }, null);
      card.firstChild.remove(); // the card has its own small heading from render's history block
      wrap.prepend(card);
    });
  }

  let last = '';
  const tick = () => {
    const h1 = document.querySelector('h1');
    const now = location.href + '|' + document.title + '|' + (h1 ? h1.textContent.slice(0, 80) : '');
    if (now !== last) { last = now; evaluate(); }
  };
  addEventListener('popstate', tick);
  setInterval(tick, 1000);
  tick();
})();
