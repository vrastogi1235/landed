// Billing page: what you have, when it ends, whether it renews. Server strings are only ever put in with textContent.
const $ = (s) => document.querySelector(s);
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const fmtDate = (ms) => new Date(ms).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const usd = (c) => '$' + (c / 100).toFixed(2);

// Same sign-in the main page uses: a Supabase session kept in this browser, refreshed when it is about to expire.
async function accountToken(status) {
  const s = read('landed_sb'), sb = status?.auth?.supabase;
  if (!s || !sb) return read('landed_user')?.token || null;
  if (s.exp - 60000 > Date.now()) return s.access;
  const r = await fetch(sb.url + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: sb.anonKey, 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token: s.refresh }) }).catch(() => null);
  if (!r?.ok) return null;
  const j = await r.json();
  localStorage.setItem('landed_sb', JSON.stringify({ access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 }));
  return j.access_token;
}
async function call(path, { method = 'GET', body, status } = {}) {
  const h = { 'content-type': 'application/json' }, plan = localStorage.getItem('landed_plan'), tok = await accountToken(status);
  if (plan) h['x-plan-token'] = plan; if (tok) h.authorization = 'Bearer ' + tok;
  const r = await fetch('/api/' + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong');
  return j;
}

function render(b, status) {
  const card = $('#card'); card.replaceChildren();
  const p = b.pass;
  if (!p) {
    card.append(el('h2', null, 'No active pass'), el('p', 'mute', 'You are on the free plan: 2 product searches in total. A pass gives you more searches, photo search and every offer ranked.'));
    const a = el('a', 'go', 'See passes'); a.href = '/pricing.html'; card.append(a); return;
  }
  const label = { active: 'Active', expiring: 'Ending soon', expired: 'Ended' }[p.status];
  const top = el('div', 'plan-top'); top.append(el('h2', null, p.name), el('span', 'status ' + p.status, label)); card.append(top);
  const big = el('div', 'bigdays');
  if (p.status === 'expired') big.append(el('strong', null, 'Ended'), el('span', null, 'on ' + fmtDate(p.endsAt)));
  else big.append(el('strong', null, p.daysLeft > 1 ? `${p.daysLeft} days left` : `${Math.max(1, p.hoursLeft)} hour${p.hoursLeft === 1 ? '' : 's'} left`), el('span', null, (p.recurring && p.autoRenew ? 'Renews on ' : 'Ends on ') + fmtDate(p.endsAt)));
  card.append(big);
  const total = p.periodDays * 86400000, left = Math.max(0, p.endsAt - Date.now()), bar = el('div', 'bar'), fill = el('i'); fill.style.width = Math.min(100, Math.max(0, (left / total) * 100)) + '%'; bar.append(fill); card.append(bar);
  if (p.used != null) {
    card.append(el('p', 'meter-line', `${p.used} of ${p.searches} searches used`));
    const b2 = el('div', 'bar searches'), f2 = el('i'); f2.style.width = Math.min(100, (p.used / p.searches) * 100) + '%'; b2.append(f2); card.append(b2);
  } else card.append(el('p', 'mute', `${p.searches} searches included in each period.`));

  const rows = el('dl', 'rows');
  const row = (k, v) => { const d = el('div'); d.append(el('dt', null, k), el('dd', null, v)); rows.append(d); };
  row('Plan', `${p.name}, ${usd(p.cents)} per ${p.periodDays === 1 ? 'day' : 'week'}`);
  row('Renewal', p.recurring ? (p.autoRenew ? 'Automatic, until you switch it off' : p.autoRenew === false ? 'Off: it will not renew' : 'Automatic (status unavailable right now)') : 'One-time pass: it will not renew by itself');
  card.append(rows);

  const act = el('div', 'actions');
  if (p.recurring && p.autoRenew !== null && p.status !== 'expired') {
    const t = el('button', 'go sm ghosty', p.autoRenew ? 'Turn off auto-renew' : 'Turn on auto-renew'); t.type = 'button';
    t.addEventListener('click', async () => {
      t.disabled = true; $('#msg').textContent = 'Saving';
      try { const r = await call('autorenew', { method: 'POST', body: { on: !p.autoRenew }, status }); $('#msg').textContent = r.autoRenew ? 'Auto-renew is on.' : `Auto-renew is off. Your pass keeps working until ${fmtDate(p.endsAt)}.`; await load(status); }
      catch (e) { $('#msg').textContent = e.message; t.disabled = false; }
    });
    act.append(t);
  }
  const renew = el('a', 'go sm', p.status === 'expired' ? 'Buy a new pass' : p.recurring ? 'Change plan' : 'Renew now'); renew.href = '/pricing.html'; act.append(renew);
  card.append(act);
  if (!p.recurring && p.status !== 'expired') card.append(el('p', 'hint', 'This pass does not renew. Passes bought now renew automatically until you cancel them here.'));
}

async function load(status) {
  try { render(await call('billing', { status }), status); } catch (e) { $('#card').replaceChildren(el('p', 'err', e.message)); }
}
fetch('/api/status').then((r) => r.json()).then(load).catch(() => load(null));
