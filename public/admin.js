const out = document.getElementById('out');
const NAMES = { ev: 'Events', dev: 'Device', os: 'Operating system', br: 'Browser', cc: 'Country', src: 'Where people came from', scr: 'Screen size', lat: 'Search wait time', load: 'Page load time', res: 'Search outcome', plan: 'Plan', aff: 'Outbound links: earning vs plain', plainhost: 'Shops that went out PLAIN (join a programme that covers these)' };
document.getElementById('f').addEventListener('submit', async (e) => {
  e.preventDefault(); out.textContent = 'Loading';
  const r = await fetch('/api/stats?days=' + document.getElementById('d').value, { headers: { authorization: 'Bearer ' + document.getElementById('t').value } });
  if (!r.ok) { out.textContent = r.status === 404 ? 'Wrong token, or ADMIN_TOKEN is not set.' : 'Error ' + r.status; return; }
  const j = await r.json(); out.replaceChildren();
  const p = document.createElement('p'); p.className = 'note'; p.textContent = `Store: ${j.store}${j.durable ? '' : ' (not durable: numbers reset and differ per server; set Upstash)'} · average search wait: ${j.avgSearchWaitMs == null ? 'n/a' : j.avgSearchWaitMs + ' ms'}`; out.append(p);
  for (const [k, vals] of Object.entries(j.dims)) {
    const h = document.createElement('h2'); h.textContent = NAMES[k] || k; out.append(h);
    const ul = document.createElement('ul'); for (const [v, c] of Object.entries(vals).sort((a, b) => b[1] - a[1])) { const li = document.createElement('li'); li.textContent = `${v}: ${c}`; ul.append(li); } out.append(ul);
  }
  if (!Object.keys(j.dims).length) out.append('No data yet.');
});
