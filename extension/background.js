// Service worker. The only part of the extension that talks to the network, and only to the Landed API.
// Stored in chrome.storage.local: the short-lived access token from the Landed site, an optional pass token, the chosen
// country, the auto-check switch, the cached /api/extconfig answer, and the private local history: prices the user's own
// checks read, per page (ownHistory, capped, never sent anywhere). Nothing about pages the user only visits is stored.
importScripts('src/core.js');
const X = globalThis.LandedExt;
const API = X.API_ORIGIN;
const get = (keys) => chrome.storage.local.get(keys);

async function config() {
  const { cfg } = await get('cfg');
  if (cfg && cfg.at > Date.now() - 6 * 3600 * 1000) return cfg.value;
  try {
    const r = await fetch(API + '/api/extconfig', { headers: { 'x-landed-ext-version': X.VERSION } });
    if (!r.ok) throw new Error('config ' + r.status);
    const value = await r.json();
    await chrome.storage.local.set({ cfg: { at: Date.now(), value } });
    return value;
  } catch { return cfg ? cfg.value : null; } // offline: keep the last answer; the server still enforces everything
}

async function check(product, host, auto) {
  const cfg = await config();
  if (cfg && cfg.disabled) return { state: 'disabled', message: 'Checks are switched off for now.' };
  if (cfg && X.cmpVersion(X.VERSION, cfg.minVersion) < 0) return { state: 'update_required', message: 'Please update the Landed extension.' };
  const { session, dest } = await get(['session', 'dest']);
  const live = !!(session && session.exp > Date.now() + 30000);
  if (auto && !(live && session.plan)) return { state: 'auto_needs_pass' }; // no request at all: auto-check is for connected pass holders
  const headers = { 'content-type': 'application/json', 'x-landed-ext-version': X.VERSION };
  if (live) { headers.authorization = 'Bearer ' + session.access; if (session.plan) headers['x-plan-token'] = session.plan; } // nothing is sent once the connection expires
  try {
    const r = await fetch(API + '/api/extcheck', { method: 'POST', headers, body: JSON.stringify(X.buildCheckBody(product, host, dest || 'IN', auto)) });
    const j = await r.json().catch(() => ({}));
    return j && j.state ? j : { state: 'error', message: j.error || 'Landed did not answer. Try again.' };
  } catch { return { state: 'error', message: 'Could not reach Landed. Check your connection.' }; }
}

// Opt-in automatic price history on Amazon and Flipkart: only when the user turned it on (checked here, not only in the
// page). Sends the marketplace product ID, name, price, currency and shop host; the server adds the day.
async function history(product, host) {
  const { autoHistory, session } = await get(['autoHistory', 'session']);
  if (autoHistory !== true || !product || !product.pid) return null;
  const cfg = await config();
  if (cfg && (cfg.disabled || X.cmpVersion(X.VERSION, cfg.minVersion) < 0)) return null;
  const headers = { 'content-type': 'application/json', 'x-landed-ext-version': X.VERSION };
  if (session && session.exp > Date.now() + 30000) headers.authorization = 'Bearer ' + session.access;
  const { dest } = await get('dest');
  try {
    const r = await fetch(API + '/api/exthistory', { method: 'POST', headers, body: JSON.stringify(X.buildCheckBody(product, host, dest || 'IN', false)) });
    const j = await r.json().catch(() => null);
    return j && j.state === 'history' ? j.history : null;
  } catch { return null; }
}

// Private local history: the price this check read on the page, kept on this device only.
async function remember(pageKey, product) {
  if (typeof pageKey !== 'string' || !pageKey || !(product.price > 0)) return;
  const { ownHistory } = await get('ownHistory');
  await chrome.storage.local.set({ ownHistory: X.addOwnPoint(ownHistory, pageKey, product.title, product.price, product.currency, Date.now()) });
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  // From the popup (an extension page, no tab) or the badge on a listed shop. A popup check is never automatic.
  if (msg && msg.type === 'check' && msg.product && typeof msg.host === 'string') {
    const auto = !!sender.tab && msg.auto === true;
    (auto ? Promise.resolve() : remember(msg.pageKey, msg.product).catch(() => {})) // only checks the user clicked are kept
      .then(() => check(msg.product, msg.host, auto)).then(reply);
    return true;
  }
  if (msg && msg.type === 'history' && sender.tab && msg.product && typeof msg.host === 'string') { history(msg.product, msg.host).then(reply); return true; }
  if (msg && msg.type === 'own') { get('ownHistory').then((s) => reply((s.ownHistory || {})[msg.pageKey] || null)); return true; }
  if (msg && msg.type === 'clearOwn') { chrome.storage.local.remove(['ownHistory']).then(() => reply({ ok: true })); return true; }
  if (msg && msg.type === 'status') {
    get(['session', 'dest', 'autoCheck', 'autoHistory', 'autoHistoryAsked']).then(async (s) => reply({ autoHistory: s.autoHistory === true, autoHistoryAsked: s.autoHistoryAsked === true, connected: !!(s.session && s.session.exp > Date.now()), expired: !!(s.session && s.session.exp <= Date.now()), plan: !!(s.session && s.session.plan),
      dest: s.dest || 'IN', autoCheck: s.autoCheck === true, config: await config(), version: X.VERSION }));
    return true;
  }
  if (msg && msg.type === 'disconnect') { chrome.storage.local.remove(['session']).then(() => reply({ ok: true })); return true; }
  if (msg && msg.type === 'clear') { chrome.storage.local.clear().then(() => reply({ ok: true })); return true; }
  return false;
});

// The Landed site hands over the visitor's access token after they click "Connect extension". Only that origin can reach
// this listener (manifest externally_connectable), and the sender origin is checked again here.
chrome.runtime.onMessageExternal.addListener((msg, sender, reply) => {
  const origin = sender.origin || (sender.url ? new URL(sender.url).origin : '');
  if (msg && msg.type === 'landed-disconnect' && origin === API) { chrome.storage.local.remove(['session']).then(() => reply({ ok: true })); return true; }
  const session = X.validateConnect(msg, origin, Date.now());
  if (!session) { reply({ ok: false }); return false; }
  chrome.storage.local.set({ session }).then(() => reply({ ok: true, version: X.VERSION }));
  return true;
});
