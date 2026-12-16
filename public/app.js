const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n, cur) => new Intl.NumberFormat('en', { style: 'currency', currency: cur }).format(n);
const show = (el, on) => (el.hidden = !on);
const err = (m) => { const e = $('#err'); e.textContent = m || ''; show(e, !!m); };
const store = { get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => localStorage.setItem(k, JSON.stringify(v)), del: (k) => localStorage.removeItem(k) };

let lastLink = null, pendingPlan = null, status = null, user = store.get('landed_user'), lastQuery = '', ownOffers = [];

const api = async (name, body, method = 'POST') => {
  const h = { 'content-type': 'application/json' };
  const tok = await freshToken(); if (tok) h.authorization = 'Bearer ' + tok;
  const plan = localStorage.getItem('landed_plan'); if (plan) h['x-plan-token'] = plan;
  const r = await fetch('/api/' + name, { method, headers: h, body: method === 'POST' ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({ error: 'Bad response' }));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Request failed'), { data: j, status: r.status });
  return j;
};

// ---------- referral capture and analytics (aggregate only, respects Do Not Track and an opt-out) ----------
const REF_RE = /^[A-Z2-7]{8}$/;
const urlRef = new URLSearchParams(location.search).get('ref');
if (urlRef && REF_RE.test(urlRef)) localStorage.setItem('landed_ref', urlRef);
const myRef = () => localStorage.getItem('landed_ref') || undefined;
const analyticsOn = () => navigator.doNotTrack !== '1' && navigator.globalPrivacyControl !== true && localStorage.getItem('landed_noanalytics') !== '1';
function track(t, extra = {}) {
  if (!analyticsOn()) return;
  const ext = document.referrer && new URL(document.referrer).host !== location.host ? new URL(document.referrer).host : '';
  fetch('/api/event', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ t, w: innerWidth, rh: ext, utm: new URLSearchParams(location.search).get('utm_source') || '', ref: !!urlRef, ...extra }) }).catch(() => {});
}
const paintAnalytics = () => { $('#analyticsToggle').textContent = 'Analytics: ' + (analyticsOn() ? 'on' : 'off'); };
$('#analyticsToggle').addEventListener('click', (e) => { e.preventDefault(); localStorage.setItem('landed_noanalytics', analyticsOn() ? '1' : '0'); paintAnalytics(); });
paintAnalytics();
addEventListener('load', () => setTimeout(() => track('view', { load: Math.round(performance.getEntriesByType('navigation')[0]?.loadEventEnd || 0) }), 0));

// reveal on scroll, staggered in the hero
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.1 });
const watch = (root = document) => root.querySelectorAll('.r:not(.in), .receipt:not(.in)').forEach((el) => io.observe(el));
document.querySelectorAll('.hero .r').forEach((el, i) => el.style.setProperty('--d', i * 0.1 + 's'));
watch();
document.addEventListener('pointermove', (e) => { const c = e.target.closest?.('.receipt'); if (c) { const b = c.getBoundingClientRect(); c.style.setProperty('--mx', e.clientX - b.left + 'px'); c.style.setProperty('--my', e.clientY - b.top + 'px'); } });

// country: saved choice, else guess from browser locale
const GUESS = { IN: 'IN', US: 'US', GB: 'GB', DE: 'DE', AE: 'AE' };
const TZ = { 'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN', 'Asia/Dubai': 'AE', 'Europe/London': 'GB', 'Europe/Berlin': 'DE' };
let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { /* keep the language guess */ }
$('#dest').value = store.get('landed_dest') || TZ[tz] || GUESS[(navigator.language || '').split('-')[1]] || 'IN';
$('#dest').addEventListener('change', () => store.set('landed_dest', $('#dest').value));

// ---------- account (managed login: email link, Google, GitHub, Apple) ----------
const sb = () => status?.auth?.supabase;
const sbCall = (path, init = {}) => fetch(sb().url + '/auth/v1' + path, { ...init, headers: { apikey: sb().anonKey, 'content-type': 'application/json', ...(init.headers || {}) } });
const saveSession = (j) => store.set('landed_sb', { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 });
let arrivedByLogin = false, hashError = '';

// A provider sends the visitor back with the session in the URL fragment. Take it, then remove it from the address bar.
(function takeHashSession() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('access_token') && h.get('refresh_token')) { saveSession(Object.fromEntries(h)); arrivedByLogin = true; }
  else if (h.get('error_description')) hashError = h.get('error_description').slice(0, 160);
  else return;
  history.replaceState(null, '', location.pathname + location.search);
})();

async function freshToken() {
  const s = store.get('landed_sb');
  if (!s || !sb()) return user?.token;
  if (s.exp - 60000 > Date.now()) return s.access;
  const r = await sbCall('/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: s.refresh }) }).catch(() => null);
  if (!r?.ok) { store.del('landed_sb'); user = null; paintAuth(); return undefined; }
  const j = await r.json(); saveSession(j); return j.access_token;
}

function paintAuth() { $('#authBtn').textContent = user ? `${user.name || user.email} · Sign out` : 'Sign in'; }
async function signOut() {
  const s = store.get('landed_sb');
  if (s && sb()) await sbCall('/logout', { method: 'POST', headers: { authorization: 'Bearer ' + s.access } }).catch(() => {});
  store.del('landed_sb'); store.del('landed_user'); user = null; paintAuth(); loadReferral(); loadHistory(); loadPrefs();
  if (lastQuery) compare(lastQuery).catch(() => {});
}
$('#authBtn').addEventListener('click', () => (user ? signOut() : openAuth()));
$('#authDlg').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

async function adoptSession() {
  if (!sb() || !store.get('landed_sb')) return;
  try {
    const me = await api('me?ref=' + encodeURIComponent(myRef() || ''), null, 'GET');
    user = { name: me.name, email: me.email, verified: me.verified, sb: true };
    if (arrivedByLogin) { track('signup'); if (lastQuery) compare(lastQuery).catch(() => {}); }
  } catch { store.del('landed_sb'); user = null; }
  paintAuth();
}

async function loadProviders() {
  const box = $('#sbProviders'); if (box.dataset.done) return; box.dataset.done = 1;
  try {
    const ext = (await (await sbCall('/settings')).json()).external || {};
    const names = { google: 'Google', github: 'GitHub' };
    for (const p of Object.keys(names).filter((k) => ext[k])) {
      const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'go sm ghosty', textContent: 'Continue with ' + names[p] });
      btn.addEventListener('click', () => { location.href = `${sb().url}/auth/v1/authorize?provider=${p}&redirect_to=${encodeURIComponent(location.origin + '/')}`; });
      box.append(btn);
    }
  } catch { /* email sign-in still works */ }
}

function openAuth() {
  const d = $('#authDlg'); show($('#authErr'), false); $('#sbMsg').textContent = '';
  const a = status?.auth, managed = !!a?.supabase;
  show($('#sbBox'), managed); show($('#demoSign'), !managed && !!a?.demo);
  if (managed) loadProviders();
  else if (a?.googleClientId && !d.dataset.g) {
    d.dataset.g = 1;
    const sc = Object.assign(document.createElement('script'), { src: 'https://accounts.google.com/gsi/client', async: true, onload: () => {
      google.accounts.id.initialize({ client_id: a.googleClientId, callback: (r) => finishSignIn({ credential: r.credential }) });
      google.accounts.id.renderButton($('#gBtn'), { theme: 'filled_black', size: 'large', shape: 'pill' });
    } });
    document.head.append(sc);
  }
  if (!managed && !a?.demo && !a?.googleClientId) { $('#authErr').textContent = 'Sign-in is not set up on this deployment yet.'; show($('#authErr'), true); }
  d.showModal();
}
$('#sbForm').addEventListener('submit', async (e) => {
  e.preventDefault(); const m = $('#sbMsg'); m.textContent = 'Sending';
  try {
    const r = await sbCall('/otp?redirect_to=' + encodeURIComponent(location.origin + '/'), { method: 'POST', body: JSON.stringify({ email: $('#sbEmail').value, create_user: true, data: { marketing_opt_in: $('#sbOptin').checked, marketing_opt_in_at: new Date().toISOString(), marketing_source: 'signin_form' } }) });
    m.textContent = r.ok ? 'Check your inbox for the sign-in link, then open it on this device.' : ((await r.json().catch(() => ({}))).msg || 'Could not send the link. Try again in a minute.');
  } catch { m.textContent = 'Could not reach the sign-in service. Try again.'; }
});

// Older sign-in path (Google ID token or the unverified demo box), used only when managed login is not configured.
async function finishSignIn(body) {
  try {
    const r = await api('signin', { ...body, ref: myRef() });
    user = { token: r.token, ...r.user, verified: r.verified }; store.set('landed_user', user);
    $('#authDlg').close(); paintAuth(); track('signup'); loadReferral(); if (lastQuery) await compare(lastQuery);
    if (pendingPlan) { const p = pendingPlan; pendingPlan = null; checkout(p); }
  } catch (e) { $('#authErr').textContent = e.message; show($('#authErr'), true); }
}
$('#demoSign').addEventListener('submit', (e) => { e.preventDefault(); finishSignIn({ email: $('#demoEmail').value }); });

// Email preference: the person's own choice, stored on their account with a timestamp. Unticked by default.
async function loadPrefs() {
  const box = $('#prefs'), tok = await freshToken();
  if (!user?.sb || !tok || !sb()) return show(box, false);
  try {
    const r = await sbCall('/user', { headers: { authorization: 'Bearer ' + tok } });
    $('#mkt').checked = !!(await r.json()).user_metadata?.marketing_opt_in; show(box, true);
  } catch { show(box, false); }
}
$('#mkt').addEventListener('change', async () => {
  const on = $('#mkt').checked, tok = await freshToken();
  const r = await sbCall('/user', { method: 'PUT', headers: { authorization: 'Bearer ' + tok }, body: JSON.stringify({ data: { marketing_opt_in: on, marketing_opt_in_at: new Date().toISOString(), marketing_source: 'preferences' } }) }).catch(() => null);
  if (!r?.ok) $('#mkt').checked = !on;
});

// Saved searches for signed-in accounts.
async function loadHistory() {
  const box = $('#recent');
  if (!user?.verified) return show(box, false);
  try {
    const { items } = await api('history', null, 'GET');
    if (!items.length) return show(box, false);
    box.replaceChildren(Object.assign(document.createElement('span'), { textContent: 'Your recent searches: ' }));
    for (const it of items.slice(0, 5)) {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: it.q });
      b.addEventListener('click', () => { $('#q').value = it.q; $('#slip').requestSubmit(); });
      box.append(b);
    }
    const c = Object.assign(document.createElement('button'), { type: 'button', className: 'clear', textContent: 'Clear' });
    c.addEventListener('click', async () => { await api('history', null, 'DELETE'); show(box, false); });
    box.append(c); show(box, true);
  } catch { show(box, false); }
}

// ---------- status, plans, payments ----------
async function loadStatus() {
  status = await api('status', null, 'GET');
  const demo = status.mode === 'demo', none = status.mode === 'none', m = $('#mode');
  m.textContent = demo ? 'Demo data' : none ? 'Beta' : 'Live'; m.className = 'pill ' + (demo || none ? '' : 'live');
  $('#demoHint').textContent = demo ? 'Demo mode: only fictional sample products exist.' : none ? 'Retailer price feeds are being connected. Until then, add the offers you found below and Landed works out the landed cost, duty, tax and trust for you.' : '';
  if (status.rating) { const b = $('#ratingBadge'); b.textContent = `★ ${status.rating.avg} from ${status.rating.count} ratings by signed-in users`; show(b, true); }
  $('#chips').innerHTML = demo ? status.demoCatalog.map((n) => `<button type="button" data-q="${esc(n)}">${esc(n.split(' ').slice(0, 2).join(' '))}</button>`).join('') : '';
  $('#chips').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { $('#q').value = b.dataset.q; $('#slip').requestSubmit(); }));
  $('#payNote').textContent = status.payments ? '' : 'Passes open very soon.';
  if (user && !user.sb && !status.auth.user) { user = null; store.del('landed_user'); } // older token expired or secret changed
  paintAuth(); renderPlans();
  if (hashError) { err(hashError); hashError = ''; }
}

function renderPlans() {
  const card = (id, p, hot) => `<div class="plan ${hot ? 'hot' : ''}">${hot ? '<span class="badge">BEST VALUE</span>' : ''}<h3>${esc(p.name)}</h3><div class="price">$${(p.cents / 100).toFixed(2)}<small> once</small></div><ul><li><b>${p.searches} searches</b> over ${p.days === 1 ? '24 hours' : p.days + ' days'}</li><li>Photo search included</li><li>Every offer ranked, with trust reasons</li><li>Repeat searches from recent results are free</li></ul><button class="go ${hot ? '' : 'ghosty'}" data-plan="${id}">Buy this pass</button></div>`;
  $('#plans').innerHTML = `<div class="plan"><h3>Free</h3><div class="price">$0</div><ul><li>Check any link or name, no account</li><li>Free account: ${status.freeSearches} product searches in total, every offer ranked</li><li>Landed cost with estimates labelled</li></ul><a class="go ghosty" href="#top">Start</a></div>` + card('day', status.plans.day, false) + card('week', status.plans.week, true);
  $('#plans').querySelectorAll('[data-plan]').forEach((b) => b.addEventListener('click', () => checkout(b.dataset.plan)));
  $('#refPct').textContent = status.referral.percent;
  if (status.session.active) $('#payMsg').textContent = `Paid access is active on this browser: ${status.plans[status.session.plan].name}.`;
}
async function checkout(plan) {
  if (!$('#terms').checked) { $('#payMsg').textContent = 'Please tick the Terms box under the plans first.'; $('#terms').focus(); return; }
  if (!user) { pendingPlan = plan; $('#payMsg').textContent = 'Sign in first, it takes one click.'; return openAuth(); }
  track('checkout_start', { plan });
  $('#payMsg').textContent = 'Opening secure checkout';
  try { location.href = (await api('checkout', { plan, terms: true, ref: myRef(), autoRenew: !!$('#autoRenew')?.checked })).url; }
  catch (e) { $('#payMsg').textContent = e.message + (e.data?.demo ? ' Payments are not switched on yet.' : ''); }
}
async function claimPaid() {
  const id = new URLSearchParams(location.search).get('paid'); if (!id) return;
  history.replaceState(null, '', location.pathname + '#pricing');
  try { const s = await api('session?id=' + encodeURIComponent(id), null, 'GET'); localStorage.setItem('landed_plan', s.token); localStorage.setItem('landed_sid', id); $('#payMsg').textContent = `Unlocked: ${status.plans[s.plan].name}, ${s.searches} searches until ${new Date(s.exp).toLocaleString()}.${s.recurring ? ' It renews automatically. Manage it on the Billing page.' : ''}`; }
  catch (e) { $('#payMsg').textContent = e.message; }
}

// A renewing pass is extended by Stripe each period: pick up the new expiry quietly (at most once an hour).
async function refreshPass() {
  const sid = localStorage.getItem('landed_sid'), last = Number(localStorage.getItem('landed_sidtry') || 0);
  if (!sid || status?.session?.active || Date.now() - last < 3600000) return;
  localStorage.setItem('landed_sidtry', String(Date.now()));
  try { const s = await api('session?id=' + encodeURIComponent(sid), null, 'GET'); localStorage.setItem('landed_plan', s.token); status = await api('status', null, 'GET'); renderPlans(); } catch { /* an ended pass stays ended */ }
}

// ---------- search ----------
async function shrink(file) {
  const bmp = await createImageBitmap(file), k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return { mime: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.82).split(',')[1] };
}
async function resolveInput(body) {
  err(''); show($('#confirm'), false); const btn = $('#go'); btn.disabled = true; btn.textContent = 'Looking';
  try {
    const r = await api('resolve', body);
    if (body.type === 'name') return await compare(r.name);
    $('#confName').value = r.name;
    lastLink = body.type === 'link' ? { url: body.value, host: r.retailer } : null;
    const a = r.attrs, bits = a ? [a.display, a.storageGB && fmtGB(a.storageGB), a.colours?.[0], a.variants?.length && a.variants.join(' ')].filter(Boolean) : [];
    $('#confNote').textContent = (r.note || '') + (bits.length ? ` Detected: ${bits.join(' · ')}.` : '') + (a?.category === 'phone' && !a.storageGB ? ' No storage size found: add it to the name (for example 256GB) or we will ask you.' : '') + (r.foundOn ? ` Your link is on ${r.foundOn.name}. ${r.foundOn.note}` : '');
    show($('#confirm'), true); $('#confName').focus();
  } catch (x) { err(x.message); } finally { btn.disabled = false; btn.textContent = 'Find it'; }
}
$('#slip').addEventListener('submit', (e) => {
  e.preventDefault(); const v = $('#q').value.trim();
  resolveInput({ type: /^https?:\/\//i.test(v) ? 'link' : 'name', value: v });
});
$('#photo').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { resolveInput({ type: 'image', image: await shrink(f) }); } catch { err('Could not read that image'); }
  e.target.value = '';
});
$('#confGo').addEventListener('click', () => compare($('#confName').value).catch((x) => err(x.message)));

function showPaywall(msg) {
  const box = $('#results'); show(box, true);
  box.innerHTML = `<h2>${esc(msg)}</h2><p class="lede sm">A pass gives you more searches, photo search and every offer ranked, new, refurbished and used. Pick one below.</p><div class="actions"><button class="go" id="seePasses" type="button">See passes</button></div>`;
  $('#seePasses').addEventListener('click', () => $('#pricing').scrollIntoView({ behavior: 'smooth' }));
  box.scrollIntoView({ behavior: 'smooth' });
}
const fmtGB = (gb) => (gb >= 1024 ? gb / 1024 + 'TB' : gb + 'GB');
async function compare(query, offers, fresh = false) {
  err(''); lastQuery = query;
  const t0 = performance.now(), plan = status?.session?.active ? status.session.plan : 'free';
  try {
    const j = await api('compare', { query, offers, dest: $('#dest').value, fxFeePct: $('#fxFee').value, fresh });
    track('search', { ms: Math.round(performance.now() - t0), plan, res: j.unavailable ? 'unavailable' : j.noMatch || j.needsVariant ? 'nomatch' : 'ok' });
    render(j, query);
  } catch (x) {
    track('search', { ms: Math.round(performance.now() - t0), plan, res: 'error' });
    if (x.data?.needsPlan) return showPaywall(x.message);
    throw x;
  }
}

const KIND = { refurb_platform: 'Refurbished platform', resale_platform: 'Resale platform', retailer: 'Specialist retailer' };
const tag = (t, cls) => `<span class="chip ${cls || t}">${esc(t)}</span>`;
function receipt(row, kind) {
  const o = row.offer, t = row.trust, l = row.landed, L = row.link;
  const stamp = kind === 'held' ? (t.verdict === 'avoid' ? ['HELD', 'no'] : ['UNVERIFIED', 'mid']) : ['CLEARED', 'ok'];
  const lines = l.lines.map((x, i) => `<div style="--i:${i}" class="${x.estimated && x.amount > 0 ? 'est' : ''}"><span>${esc(x.label)}${x.note ? `<small>${esc(x.note)}</small>` : ''}</span><span>${money(x.amount, l.currency)}</span></div>`).join('')
    + `<div class="tot" style="--i:${l.lines.length}"><span>Landed total</span><span>${money(l.total, l.currency)}</span></div>`;
  const ico = { pass: '✓', warn: '!', fail: '✕', unknown: '?' };
  const why = t.reasons.map((r) => `<li class="s-${r.status}"><i>${ico[r.status]}</i><span><b>${esc(r.label)}:</b> ${esc(r.detail)}</span></li>`).join('');
  const sv = row.savings ? `<div class="savings"><div class="meter"><b>Possible savings</b></div>${row.savings.applied.map((a) => `<div class="sv"><span>${a.kind === 'giftcard' ? 'Gift card' : 'Coupon'}${a.code ? ' <code>' + esc(a.code) + '</code>' : ''}${a.note ? `<small>${esc(a.note)}${a.stale ? ' · last checked ' + esc(a.verifiedAt) + ', may be stale' : ''}${a.noExpiry ? ' · no expiry stated' : ''}</small>` : ''}</span><span>-${money(a.amount, a.currency)}</span></div>`).join('')}
    <div class="sv tot2"><span>If it works, you pay</span><span>${money(row.savings.landed.total, l.currency)}</span></div><small class="meter">${esc(row.savings.caveats.join(' '))}</small></div>` : '';
  const asOf = /^\d{4}-\d\d-\d\dT/.test(o.priceAsOf || '') ? 'checked ' + new Date(o.priceAsOf).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'as of ' + (o.priceAsOf || 'unknown');
  const buy = L.ok ? `<a class="buy ${L.affiliate ? '' : 'off'}" href="${esc(L.url)}" target="_blank" rel="${L.affiliate ? 'sponsored ' : ''}noopener nofollow">${o.source === 'demo' ? 'Sample link (not a real listing)' : o.directLink === false ? 'See listing (opens Google Shopping first)' : 'Go to ' + esc(o.retailerName)}</a><span class="aff-note">${L.affiliate ? esc(L.disclosure) : esc(L.reason)}</span>` : '';
  return `<article class="receipt ${kind}"><span class="stamp ${stamp[1]}">${stamp[0]}</span>
    <div><div class="rh"><span>${esc(o.retailerName)} · from ${esc(o.country)}</span><span>${o.source === 'demo' ? 'DEMO' : o.source === 'user' ? 'YOURS' : o.source === 'live' ? 'LIVE' : 'FEED'}</span></div>
    <div class="tags">${tag(o.condition || 'new')}${o.platformKind ? tag(KIND[o.platformKind] || o.platformKind, 'kind') : ''}</div>
    <div class="rname">${esc(o.sellerName || o.retailerName)}</div>${o.sizeUnconfirmed ? '<div class="meter">Size not stated in the listing: pick your size on the seller\'s page.</div>' : ''}${o.authenticity ? `<div class="meter">Authenticity: ${esc(o.authenticity)}</div>` : ''}${o.sellerNote ? `<div class="meter">${esc(o.sellerNote)}</div>` : ''}<div class="meter">${money(o.price, o.currency)} + ${money(o.shipping || 0, o.currency)} shipping${o.shippingKnown === false ? ' (not stated)' : ''} · ${esc(asOf)}${o.productPageChecked ? ' · seller page checked' : ''}</div><div class="lines">${lines}</div></div>
    <div><div class="meter">Trust <b>${t.score}/100</b> · ${t.coverage}% of checklist known · <b>${esc(t.verdict)}</b></div>${row.heldReason ? `<p class="heldwhy">${esc(row.heldReason)}</p>` : ''}<ul class="why">${why}</ul>${sv}${buy}</div></article>`;
}

function countUp(el, to, cur) {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return (el.textContent = money(to, cur));
  const t0 = performance.now();
  (function tick(t) { const p = Math.min(1, (t - t0) / 900); el.textContent = money(to * (1 - Math.pow(1 - p, 3)), cur); if (p < 1) requestAnimationFrame(tick); })(t0);
}

function rateWidget() {
  if (!status?.feedback?.enabled || !user?.verified) return '';
  return `<span class="rate" id="rate">Was this useful? ${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}" aria-label="${n} stars">★</button>`).join('')}</span>`;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest?.('[data-star]'); if (!b) return;
  try { await api('feedback', { stars: Number(b.dataset.star) }); $('#rate').textContent = 'Thanks for rating.'; }
  catch (x) { $('#rate').textContent = x.message; }
});

function shareUrl(q) { return `${location.origin}/?q=${encodeURIComponent(q)}&to=${$('#dest').value}&ref=share`; }
async function share(j) {
  const w = j.winner, text = `I checked the real landed cost of ${j.product.name}: ${money(w.landed.total, j.currency)} at ${w.offer.retailerName}${j.mode === 'demo' ? ' (demo data)' : ''}. Try Landed.`;
  const url = shareUrl(j.product.name);
  try { if (navigator.share) return await navigator.share({ title: 'Landed', text, url }); } catch { return; }
  await navigator.clipboard.writeText(`${text} ${url}`); $('#shareBtn').textContent = 'Link copied';
}

// ---------- extra result panels ----------
function altBlock(j) {
  if (j.alt) {
    const note = '<p class="hint">Refurbished and used units are ranked on their own, cheapest first, and are not mixed into the new-unit ranking. They carry no new-unit warranty unless the seller states one: check the grade and the warranty.</p>';
    const sect = (k, title) => { const a = j.alt[k]; if (!a) return ''; return `<p class="sub">${title} (${a.count}), cheapest first</p><div class="grid">${[a.winner, ...a.others].filter(Boolean).map((r) => receipt(r, '')).join('')}${a.held.map((r) => receipt(r, 'held')).join('')}</div>`; };
    const out = sect('refurbished', 'Refurbished') + sect('used', 'Used');
    return out ? note + out : '';
  }
  const c = j.altCounts; if (!c || (!c.refurbished && !c.used)) return '';
  return `<p class="hint">We also found ${c.refurbished ? c.refurbished + ' refurbished' : ''}${c.refurbished && c.used ? ' and ' : ''}${c.used ? c.used + ' used' : ''} listing${c.refurbished + c.used > 1 ? 's' : ''}. Sign in to see them ranked.</p>`;
}
function specialistsBlock(j) {
  if (!j.specialists || !j.specialists.length) return '';
  const seen = j.specialists.filter((s) => s.seen), not = j.specialists.filter((s) => !s.seen);
  return `<p class="coverage"><b>Specialist sellers for ${esc(j.category)}:</b> ${seen.length ? 'found in results: ' + seen.map((s) => esc(s.name)).join(', ') + '. ' : 'none appeared in this search. '}${not.length ? 'Not connected yet (no public price feed): ' + not.map((s) => esc(s.name)).join(', ') + '.' : ''}</p>`;
}
const chip = (t) => `<span class="chip">${esc(t)}</span>`;
function metaBlock(j) {
  const a = j.attrs, bits = a ? [a.brand && a.brand[0].toUpperCase() + a.brand.slice(1), a.storageGB && fmtGB(a.storageGB), a.ramGB && a.ramGB + 'GB RAM', a.colours?.[0], ...(a.variants || []), a.network && a.network.toUpperCase()].filter(Boolean) : [];
  const stamp = j.checkedAt ? `<span class="checked">Prices checked ${esc(new Date(j.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}${j.cacheHit ? ' (recent check)' : ''}</span><button type="button" class="linkbtn" id="refreshBtn">Check again now</button>` : '';
  const phone = a?.category === 'phone' && (j.held || []).some((r) => r.offer.country !== j.dest) ? '<p class="hint">Phones sold in other countries can have different model numbers, network bands and warranty terms. Check before you import one.</p>' : '';
  return (bits.length || stamp ? `<div class="meta">${bits.map(chip).join('')}${stamp}</div>` : '') + phone;
}
function coverageBlock(j) {
  if (!j.coverage) return '';
  return `<p class="coverage"><b>Where we looked:</b> ${j.coverage.map((c) => c.ok ? `${esc(c.name)} (${c.count})` : `<span class="bad">${esc(c.name)}: ${esc(c.error)}</span>`).join(' · ')}</p>`;
}
function variantsBlock(j) {
  const g = j.groups; if (!g) return '';
  const row = (v, kind) => `<li><b>${esc(v.label)}</b> <span>${kind}, from ${money(v.from.price, v.from.currency)} at ${esc(v.from.shop)} (${esc(v.from.country)}), ${v.count} listing${v.count > 1 ? 's' : ''}</span></li>`;
  const items = [...(g.variants || []).map((v) => row(v, 'other version')), ...(g.colours || []).map((v) => row(v, 'other colour'))];
  if (!items.length && !g.used && !g.ignored && !g.wholesale) return '';
  return `<div class="variants"><p class="sub">Not mixed into the ranking</p><ul>${items.join('')}</ul><p class="hint">${[g.wholesale && `${g.wholesale} wholesale listing${g.wholesale > 1 ? 's' : ''} left out (they need a minimum order)`, g.used && `${g.used} used or refurbished listing${g.used > 1 ? 's' : ''} left out`, g.ignored && `${g.ignored} accessory, part or implausibly cheap listing${g.ignored > 1 ? 's' : ''} ignored`].filter(Boolean).join(' · ')}</p></div>`;
}
function historyBlock(j) {
  const h = j.history; if (!h || h.points.length < 2) return j.mode === 'live' ? '<p class="hint history-note">Price history starts with our first check of this product. We never back-fill it.</p>' : '';
  const W = 360, H = 90, ps = h.points.map((p) => p.p), lo = Math.min(...ps), hi = Math.max(...ps), span = hi - lo || 1;
  const xy = h.points.map((p, i) => `${(i / (h.points.length - 1)) * (W - 16) + 8},${H - 14 - ((p.p - lo) / span) * (H - 28)}`).join(' ');
  const verdict = { below: 'Below its usual price', typical: 'About its usual price', above: 'Above its usual price' }[h.verdict];
  return `<div class="history"><p class="sub">Price history</p><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Lowest landed price per day"><polyline points="${xy}" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/></svg>
    <p class="hint">${h.days} days tracked since ${esc(h.since)}. Low ${money(h.low, h.currency)}, high ${money(h.high, h.currency)}, typical ${money(h.median, h.currency)}. ${verdict ? '<b>' + verdict + '.</b> ' : 'Not enough days yet to say whether this is a good price. '}This is only what Landed has seen since it started tracking.</p></div>`;
}

function renderHelp(j, query) {
  const box = $('#results'), h = j.help;
  const a = h?.attrs, bits = a ? [a.brand && a.brand[0].toUpperCase() + a.brand.slice(1), a.storageGB && fmtGB(a.storageGB), ...(a.colours || []).slice(0, 2), ...(a.variants || [])].filter(Boolean) : [];
  const sections = (h?.sections || []).map((s) => `<div class="help-sec ${s.abroad ? 'abroad' : ''}"><p class="sub">${esc(s.title)}</p>${s.note ? `<p class="hint">${esc(s.note)}</p>` : ''}<div class="help-links">${s.links.map((l) => `<a class="go sm ghosty" href="${esc(l.url)}" target="_blank" rel="${l.affiliate ? 'sponsored ' : ''}noopener nofollow">${esc(l.name)}${l.kind === 'resale_platform' ? ' (resale)' : l.kind === 'refurb_platform' ? ' (refurbished)' : ''} ↗</a>`).join('')}</div></div>`).join('');
  const anyAff = (h?.sections || []).some((s) => s.links.some((l) => l.affiliate));
  box.innerHTML = `<div class="banner"><b>LIVE PRICES NOT CONNECTED</b><span>We will not make up prices.</span></div>
    <h2>${esc(h?.attrs?.display || query)}</h2><div class="meta">${[h?.category && h.category !== 'general' ? h.category : '', ...bits].filter(Boolean).map(chip).join('')}</div>
    <p class="lede sm">Landed cannot search live prices yet. Here is the product we identified from what you gave us, and where to look yourself. ${esc(h?.note || '')}</p>
    ${sections}${anyAff ? '<p class="hint">Some of these links are affiliate links: if you buy through one we may earn a commission at no extra cost to you. It never changes the order of results.</p>' : ''}
    <div class="warnbox good"><b>Found a price?</b> Add it and Landed works out the full landed cost, duty, tax and the trust checklist for you. Add two or three from different shops and it ranks them cheapest first.<div class="actions"><button class="go sm" id="addFound" type="button">Add a price I found</button></div></div>`;
  $('#addFound').addEventListener('click', () => {
    const f = $('#ownForm'); $('#ownBox').open = true;
    if (lastLink) { f.elements.url.value = lastLink.url.split('?')[0]; f.elements.retailerName.value = lastLink.host || ''; }
    f.elements.price.focus(); $('#ownBox').scrollIntoView({ behavior: 'smooth' });
  });
  box.scrollIntoView({ behavior: 'smooth' });
}

function render(j, query) {
  const box = $('#results'); show(box, true);
  if (j.unavailable) return renderHelp(j, query);
  if (j.needsVariant) {
    box.innerHTML = `<div class="banner"><b>LIVE PRICES</b><span>${esc(j.label)}</span></div><h2>${esc(j.product.name)}</h2><p class="verdict">${j.variantKind === 'size' ? 'Which size do you want?' : 'Which version do you mean?'}</p><p class="hint">${j.variantKind === 'size' ? 'Prices change a lot from size to size, so we never mix them.' : 'Storage sizes have different prices, so we never mix them.'} Pick one and we compare only that.</p>
      <div class="variant-opts">${j.options.map((o, i) => `<button type="button" class="vopt" data-i="${i}"><b>${esc(o.label)}</b><span>from ${money(o.from.price, o.from.currency)} · ${esc(o.from.shop)} · ${o.count} listing${o.count > 1 ? 's' : ''}</span></button>`).join('') || '<p class="mute">We found no listings with a stated storage size. Try adding the size to the name.</p>'}</div>${coverageBlock(j)}`;
    box.querySelectorAll('.vopt').forEach((b) => b.addEventListener('click', () => { const o = j.options[+b.dataset.i]; $('#q').value = o.query; compare(o.query).catch((x) => err(x.message)); }));
    return box.scrollIntoView({ behavior: 'smooth' });
  }
  if (j.exactNone) {
    box.innerHTML = `<div class="banner"><b>LIVE PRICES</b><span>${esc(j.label)}</span></div><h2>${esc(query)}</h2><p class="verdict">We found no listing that matches that exact version.</p><p class="hint">We only rank an exact match, so nothing is guessed. Check the storage size and model name.</p>${variantsBlock(j)}${coverageBlock(j)}`;
    return box.scrollIntoView({ behavior: 'smooth' });
  }
  if (j.noMatch) { box.innerHTML = `<p class="verdict">No match for "${esc(query)}".</p><p class="mute">${esc(j.label)}</p>${j.catalog ? `<p>The demo catalog only has: ${j.catalog.map(esc).join(', ')}.</p>` : '<p>Nothing in your source matched. Try a shorter name.</p>'}`; return box.scrollIntoView({ behavior: 'smooth' }); }
  const demo = j.mode === 'demo', cur = j.currency;
  let h = `<div class="banner"><b>${demo ? 'DEMO DATA' : j.mode === 'user' ? 'YOUR OFFERS' : j.mode === 'live' ? 'LIVE PRICES' : 'LIVE FEED'}</b><span>${esc(j.label)}</span><span>FX: ${esc(j.fx.source)}, ${esc(j.fx.date)}${j.fx.live ? '' : ' (not live)'}</span><span>Delivering to ${esc(j.dest)}${j.fxFeePct ? ' · card fee ' + j.fxFeePct + '%' : ''}</span></div><p class="disclaimer">Landed only compares offers. You buy on the seller's own site, the decision is yours, and we do not handle orders, deliveries or disputes. See the <a href="/terms.html">Terms</a>.</p><h2>${esc(j.product.name)}</h2>${metaBlock(j)}`;
  if (j.winner) {
    h += `<p class="verdict">Cheapest trusted: <b id="big">${money(j.winner.landed.total, cur)}</b> landed, at ${esc(j.winner.offer.retailerName)}${j.saving ? `. That is ${money(j.saving, cur)} under the next trusted offer` : ''}.</p><p class="hint">Duty and tax are estimates. The order of results ignores affiliate links.${j.usage ? ` Searches used: ${j.usage.used} of ${j.usage.limit}${j.usage.plan ? ' (' + esc(j.usage.plan) + ')' : ''}.` : ''}${j.cacheHit ? ' Served from a recent check.' : ''}</p><div class="actions"><button class="go sm" id="shareBtn" type="button">Share this find</button>${rateWidget()}</div>`;
  } else h += j.newCount === 0 ? `<p class="verdict">No new units found for this exact version.</p><p class="hint">Refurbished or used options, if any, are below. They are ranked on their own.</p>` : `<p class="verdict">We could not verify any seller for this, so we recommend none.</p><p class="hint">The cheapest options are listed below anyway, cheapest first, each marked with why it is unverified. Check the seller's reviews before you buy.</p>`;
  if (j.bestWithSavings) h += `<div class="warnbox good"><b>With savings it changes:</b> if the coupon or gift card works, ${esc(j.bestWithSavings.offer.retailerName)} drops to ${money(j.bestWithSavings.afterTotal, cur)}, under the ${money(j.winner.afterTotal, cur)} at ${esc(j.winner.offer.retailerName)}. Codes are unverified, so the ranking above ignores them.</div>`;
  if (j.colourNote) h += `<div class="warnbox"><b>Check the colour:</b> ${esc(j.colourNote)}</div>`;
  if (j.cheapestAny) h += `<div class="warnbox good"><b>Cheaper if you accept ${esc(j.cheapestAny.condition)}:</b> ${esc(j.cheapestAny.retailerName)} lands at ${money(j.cheapestAny.total, j.cheapestAny.currency)}, ${money(j.cheapestAny.savingVsNew, j.cheapestAny.currency)} under the cheapest new unit. It is not the same product: check the grade and the warranty before you buy.</div>`;
  h += historyBlock(j);
  h += '<div class="grid">' + (j.winner ? receipt(j.winner, 'win') : '') + j.others.map((r) => receipt(r, '')).join('') + '</div>';
  if (j.gated) {
    const n = j.locked.others + j.locked.held;
    h += `<div class="locked"><div class="grid" aria-hidden="true"><div class="ghostcard"><i></i><i></i><i></i><i></i></div><div class="ghostcard"><i></i><i></i><i></i><i></i></div></div>
      <div class="lock-cta"><h3>${n ? `${n} more offer${n > 1 ? 's' : ''} ranked and checked` : 'Create a free account for the full view'}</h3><p class="mute">${j.locked.cheaperHeld ? 'One cheaper offer was held back, and we show you why. ' : ''}A free account shows every offer, the savings, and the trust reasons behind each.</p><button class="go" id="unlock" type="button">Create free account</button></div></div>`;
  } else {
    if (j.cheaperButHeld) h += `<div class="warnbox"><b>Cheaper, but held back:</b> ${esc(j.cheaperButHeld.offer.retailerName)} lands at ${money(j.cheaperButHeld.landed.total, cur)} and did not clear the checklist. Reasons are on its receipt below.</div>`;
    if (j.held.length) h += `<p class="sub">Held back or unverified</p><div class="grid">${j.held.map((r) => receipt(r, 'held')).join('')}</div>`;
  }
  h += altBlock(j) + variantsBlock(j) + specialistsBlock(j) + coverageBlock(j);
  box.innerHTML = h; watch(box); box.scrollIntoView({ behavior: 'smooth' });
  $('#refreshBtn')?.addEventListener('click', () => compare(query, undefined, true).catch((x) => err(x.message)));
  if (j.winner) countUp($('#big'), j.winner.landed.total, cur);
  $('#shareBtn')?.addEventListener('click', () => share(j));
  $('#unlock')?.addEventListener('click', openAuth);
}

// ---------- own offers, support link, invite ----------
$('#ownForm').addEventListener('submit', (e) => {
  e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)), tri = (v) => (v === 'true' ? true : v === 'false' ? false : null);
  ownOffers.push({ ...f, sellerType: f.sellerType || null, returnDays: f.returnDays === '' ? null : Number(f.returnDays), warrantyValidInDest: tri(f.warrantyValidInDest), buyerProtection: tri(f.buyerProtection), dutiesIncluded: !!f.dutiesIncluded });
  $('#ownCount').textContent = ownOffers.length + (ownOffers.length === 1 ? ' offer added' : ' offers added'); e.target.reset();
});
$('#ownRun').addEventListener('click', () => ownOffers.length ? compare($('#q').value || 'Your product', ownOffers).catch((x) => err(x.message)) : ($('#ownCount').textContent = 'Add at least one offer first'));
$('#affForm').addEventListener('submit', async (e) => {
  e.preventDefault(); const out = $('#affOut'); show(out, true);
  try { const r = await api('affiliate', { url: $('#affUrl').value }); out.innerHTML = `<b>${r.affiliate ? 'Link ready' : 'Plain link, no commission'}</b><code>${esc(r.url)}</code>${esc(r.reason)}${r.disclosure ? `<br><i>${esc(r.disclosure)}</i>` : ''}`; }
  catch (x) { out.textContent = x.message; }
});
async function loadReferral() {
  const link = $('#inviteLink');
  if (!status?.referral?.enabled) { link.value = ''; $('#refStats').textContent = 'Referral links are not switched on yet.'; return; }
  if (!user?.verified) { link.value = ''; $('#refStats').textContent = user ? 'Confirm your email to get your link.' : 'Sign in to get your personal link.'; return; }
  try {
    const r = await api('referral', null, 'GET');
    link.value = r.link;
    const part = [r.joins != null && `${r.joins} joined`, r.orders != null && `${r.orders} bought`, r.creditCents != null && `credit tracked: $${(r.creditCents / 100).toFixed(2)}`].filter(Boolean);
    $('#refStats').textContent = (part.length ? part.join(', ') + '. ' : 'Totals appear here after your first referred purchase. ') + r.payout;
    if (user.sb && localStorage.getItem('landed_refsaved') !== r.code) { // lets the owner match a code to an account when paying out
      const tok = await freshToken();
      sbCall('/user', { method: 'PUT', headers: { authorization: 'Bearer ' + tok }, body: JSON.stringify({ data: { referral_code: r.code } }) }).then((x) => { if (x.ok) localStorage.setItem('landed_refsaved', r.code); }).catch(() => {});
    }
  } catch (e) { $('#refStats').textContent = e.message; }
}
$('#inviteBtn').addEventListener('click', async () => {
  const link = $('#inviteLink').value; if (!link) return user ? loadReferral() : openAuth();
  const text = 'Landed finds the real price of a product across countries, with shipping, duty and a trust check. Try it:';
  try { if (navigator.share) return await navigator.share({ title: 'Landed', text, url: link }); } catch { return; }
  await navigator.clipboard.writeText(`${text} ${link}`); $('#inviteBtn').textContent = 'Copied';
});

// open a shared link straight into a result
loadStatus().then(adoptSession).then(claimPaid).then(refreshPass).then(() => { loadReferral(); loadHistory(); loadPrefs(); }).then(() => {
  const p = new URLSearchParams(location.search), q = p.get('q');
  if (p.get('to') && GUESS[p.get('to')]) $('#dest').value = p.get('to');
  if (q) { $('#q').value = q; resolveInput({ type: 'name', value: q }); }
}).catch(() => ($('#mode').textContent = 'API offline'));
