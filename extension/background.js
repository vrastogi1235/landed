// Service worker. The only part of the extension that talks to the network, and only to the Landed API.
// Stored in chrome.storage.local: the short-lived access token from the Landed site, an optional pass token, the chosen
// country, the auto-check switch and the cached /api/extconfig answer. Nothing about the pages the user visits is stored.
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

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (msg && msg.type === 'check' && msg.product && sender.tab) { check(msg.product, msg.host, msg.auto === true).then(reply); return true; }
  if (msg && msg.type === 'status') {
    get(['session', 'dest', 'autoCheck']).then(async (s) => reply({ connected: !!(s.session && s.session.exp > Date.now()), expired: !!(s.session && s.session.exp <= Date.now()), plan: !!(s.session && s.session.plan),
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
