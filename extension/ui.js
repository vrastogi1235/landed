// Popup and options page (same controls; the options page adds the privacy summary and "clear data").
const API = 'https://landed-wheat.vercel.app';
const $ = (s) => document.querySelector(s);
const send = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => res(chrome.runtime.lastError ? null : r)));

async function paint() {
  const s = await send({ type: 'status' });
  if (!s) return;
  $('#acct').textContent = s.connected ? `Connected to your Landed account${s.plan ? ' with a pass' : ''}.` : s.expired ? 'Your connection expired (it lasts about an hour). Reconnect to use your account.' : 'Not connected: you get a few signed-out checks a day.';
  $('#connect').textContent = s.connected ? 'Reconnect account' : 'Connect Landed account';
  $('#disconnect').hidden = !s.connected && !s.expired;
  $('#dest').value = s.dest;
  $('#auto').checked = s.autoCheck;
  $('#ver').textContent = 'Version ' + s.version + (s.config && !s.config.live ? '. Live prices are not connected on Landed yet.' : '');
}

$('#dest').addEventListener('change', (e) => chrome.storage.local.set({ dest: e.target.value }));
$('#auto').addEventListener('change', (e) => chrome.storage.local.set({ autoCheck: e.target.checked }));
$('#connect').addEventListener('click', () => chrome.tabs.create({ url: `${API}/extension.html#ext=${chrome.runtime.id}` }));
$('#disconnect').addEventListener('click', async () => { await send({ type: 'disconnect' }); paint(); });
$('#check')?.addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  chrome.tabs.sendMessage(tab?.id ?? -1, { type: 'open' }, () => {
    $('#msg').textContent = chrome.runtime.lastError ? 'Open a product page on a supported shop, then try again.' : 'Opened the Landed panel on the page.';
  });
});
$('#clear')?.addEventListener('click', async () => { await send({ type: 'clear' }); $('#msg').textContent = 'Everything this extension stored has been deleted.'; paint(); });
paint();
