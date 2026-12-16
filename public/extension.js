// Install page: the right download button, and "Connect extension", which hands the visitor's short-lived sign-in token
// to the Landed extension on this device through chrome.runtime.sendMessage (only extensions that list this site in
// externally_connectable can receive it). The refresh token never leaves the site.
import { $, getStatus, accountToken } from './common.js';
import { installButton, pickExtensionId } from './extension-model.js';

const btn = installButton();
if (btn.kind === 'store') { $('#storeBtn').href = btn.href; $('#storeBox').hidden = false; $('#devBox').hidden = true; }

const say = (t) => { const m = $('#connMsg'); m.textContent = t; m.hidden = false; };
const fromHash = new URLSearchParams(location.hash.slice(1)).get('ext') || '';
const cfgP = fetch('/api/extconfig').then((r) => (r.ok ? r.json() : null)).catch(() => null);

async function target() {
  const cfg = await cfgP;
  return pickExtensionId({ fromHash, allowed: cfg?.extensionIds || [] });
}
function send(id, msg) {
  return new Promise((res) => {
    if (!globalThis.chrome?.runtime?.sendMessage) return res(null); // no extension that accepts this site is installed
    try { chrome.runtime.sendMessage(id, msg, (r) => res(chrome.runtime.lastError ? null : r)); } catch { res(null); }
  });
}

$('#connectBtn').addEventListener('click', async () => {
  const t = await target();
  if (!t.id) return say('Open this page from the extension (its "Connect Landed account" button), so we know which extension to connect.');
  if (t.dev && !confirm('Developer build: only connect if you loaded this extension yourself from the Landed zip. Continue?')) return;
  const status = await getStatus();
  if (!status?.auth?.supabase) return say('Account sign-in is not switched on for this site yet, so there is nothing to connect.');
  const access = await accountToken(); // refreshes the site's own session if needed
  if (!access) return say('Sign in on the home page first, then come back and click Connect.');
  let exp = Date.now() + 3600000;
  try { exp = JSON.parse(localStorage.getItem('landed_sb')).exp || exp; } catch { /* keep the default hour */ }
  const r = await send(t.id, { type: 'landed-connect', access, exp, plan: localStorage.getItem('landed_plan') || null });
  say(r?.ok ? 'Connected. The extension will use your account for about an hour; click Connect again from the extension when it asks.' : 'Could not reach the extension. Install it first, then open this page from its "Connect Landed account" button.');
});

$('#disconnectBtn').addEventListener('click', async () => {
  const t = await target();
  const r = t.id ? await send(t.id, { type: 'landed-disconnect' }) : null;
  say(r?.ok ? 'Disconnected. The extension no longer holds your sign-in token.' : 'Could not reach the extension. You can also disconnect from its own settings.');
});
