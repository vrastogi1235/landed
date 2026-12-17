// Popup and options page (same controls; the options page adds the privacy summary and the delete buttons).
// The popup reads the current tab only when it is opened from the toolbar (activeTab + scripting): it injects
// LandedExt.collectPage, a self-contained function from the package, and turns the result into a product here.
// Nothing leaves the browser until the user clicks "Check this page".
const API = 'https://landed-wheat.vercel.app';
const X = globalThis.LandedExt;
const $ = (s) => document.querySelector(s);
const send = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => res(chrome.runtime.lastError ? null : r)));
const NOT_PRODUCT = 'This does not look like a product page. Open the page of one product, then click the Landed icon again.';

async function paint() {
  const s = await send({ type: 'status' });
  if (!s) return;
  $('#acct').textContent = s.connected ? `Connected to your Landed account${s.plan ? ' with a pass' : ''}.` : s.expired ? 'Your connection expired (it lasts about an hour). Reconnect to use your account.' : 'Not connected: you get a few signed-out checks a day.';
  $('#connect').textContent = s.connected ? 'Reconnect account' : 'Connect Landed account';
  $('#disconnect').hidden = !s.connected && !s.expired;
  $('#dest').value = s.dest;
  $('#auto').checked = s.autoCheck;
  $('#hist').checked = s.autoHistory;
  if ($('#optin')) $('#optin').hidden = s.autoHistoryAsked; // asked once, on first use; changeable in settings
  $('#ver').textContent = 'Version ' + s.version + (s.config && s.config.live === false ? '. Live prices are not connected on Landed yet.' : ''); // only when the server says so
}

// Reads the active tab now. Returns { product, host, pageKey } or { error }.
async function readPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || tab.id == null) return { error: NOT_PRODUCT };
  let parts = null;
  try {
    const shop = tab.url ? X.matchShop(new URL(tab.url).hostname) : null;
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: X.collectPage, args: [shop ? { title: shop.title, price: shop.price } : null] });
    parts = r && r.result;
  } catch {
    // Browser pages, the Chrome Web Store, PDFs and other extensions cannot be read by any extension.
    return { error: 'This does not look like a product page Landed can read (browser pages, PDFs and the Chrome Web Store are closed to extensions).' };
  }
  if (!parts || parts.protocol !== 'https:') return { error: NOT_PRODUCT };
  const product = X.extractProduct(parts, X.shopFor(parts.host, parts.lang));
  if (!product) return { error: NOT_PRODUCT };
  product.pid = X.marketKey(parts.loc) || X.marketKey(parts.url); // Amazon ASIN or Flipkart pid, for the price history series
  return { product, host: parts.host, pageKey: X.pageKey(parts.url, parts.host) || X.pageKey(parts.loc) };
}

let page = null;
async function show(v) {
  const own = page && page.pageKey ? await send({ type: 'own', pageKey: page.pageKey }) : null; // this device only
  if (!v && !(own && own.pts && own.pts.length)) return;
  const box = $('#result');
  X.render(box, v || { title: 'Not checked yet', lines: ['Click "Check this page" to compare.'], alternatives: [] }, own);
  box.hidden = false;
}

if ($('#check')) {
  readPage().then((r) => {
    page = r.error ? null : r;
    if (r.error) { $('#found').textContent = r.error; $('#check').disabled = true; return; }
    const p = r.product;
    $('#found').textContent = `Found: ${p.title}${p.price ? `, ${X.money(p.price, p.currency)}` : ', price on this page not read'}.`;
    show(null);
  }).catch(() => { $('#found').textContent = NOT_PRODUCT; $('#check').disabled = true; });

  $('#check').addEventListener('click', async () => {
    if (!page) { $('#msg').textContent = NOT_PRODUCT; return; }
    $('#check').disabled = true;
    $('#msg').textContent = 'Checking: comparing landed prices in other shops and countries…';
    const res = await send({ type: 'check', product: page.product, host: page.host, pageKey: page.pageKey, auto: false });
    $('#msg').textContent = '';
    $('#check').disabled = false;
    await show(X.describe(res || { state: 'error', message: 'The extension did not answer. Close the popup and try again.' }));
  });
}

$('#dest').addEventListener('change', (e) => chrome.storage.local.set({ dest: e.target.value }));
$('#auto').addEventListener('change', (e) => chrome.storage.local.set({ autoCheck: e.target.checked }));
$('#hist').addEventListener('change', (e) => chrome.storage.local.set({ autoHistory: e.target.checked, autoHistoryAsked: true }));
const answer = (on) => chrome.storage.local.set({ autoHistory: on, autoHistoryAsked: true }).then(paint);
$('#optinYes')?.addEventListener('click', () => answer(true));
$('#optinNo')?.addEventListener('click', () => answer(false));
$('#connect').addEventListener('click', () => chrome.tabs.create({ url: `${API}/extension.html#ext=${chrome.runtime.id}` }));
$('#disconnect').addEventListener('click', async () => { await send({ type: 'disconnect' }); paint(); });
$('#clearOwn')?.addEventListener('click', async () => { await send({ type: 'clearOwn' }); $('#msg').textContent = 'Your own price history has been deleted.'; });
$('#clear')?.addEventListener('click', async () => { await send({ type: 'clear' }); $('#msg').textContent = 'Everything this extension stored has been deleted.'; paint(); });
paint();
