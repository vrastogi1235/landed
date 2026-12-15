const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n, cur) => new Intl.NumberFormat('en', { style: 'currency', currency: cur }).format(n);
const show = (el, on) => (el.hidden = !on);
const err = (m) => { const e = $('#err'); e.textContent = m || ''; show(e, !!m); };
const store = { get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => localStorage.setItem(k, JSON.stringify(v)), del: (k) => localStorage.removeItem(k) };

let status = null, user = store.get('landed_user'), lastQuery = '', ownOffers = [];

const api = async (name, body, method = 'POST') => {
  const h = { 'content-type': 'application/json' };
  if (user?.token) h.authorization = 'Bearer ' + user.token;
  const plan = localStorage.getItem('landed_plan'); if (plan) h['x-plan-token'] = plan;
  const r = await fetch('/api/' + name, { method, headers: h, body: method === 'POST' ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({ error: 'Bad response' }));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Request failed'), { data: j, status: r.status });
  return j;
};

// reveal on scroll, staggered in the hero
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.1 });
const watch = (root = document) => root.querySelectorAll('.r:not(.in), .receipt:not(.in)').forEach((el) => io.observe(el));
document.querySelectorAll('.hero .r').forEach((el, i) => el.style.setProperty('--d', i * 0.1 + 's'));
watch();
document.addEventListener('pointermove', (e) => { const c = e.target.closest?.('.receipt'); if (c) { const b = c.getBoundingClientRect(); c.style.setProperty('--mx', e.clientX - b.left + 'px'); c.style.setProperty('--my', e.clientY - b.top + 'px'); } });

// country: saved choice, else guess from browser locale
const GUESS = { IN: 'IN', US: 'US', GB: 'GB', DE: 'DE', AE: 'AE' };
$('#dest').value = store.get('landed_dest') || GUESS[(navigator.language || '').split('-')[1]] || 'IN';
$('#dest').addEventListener('change', () => store.set('landed_dest', $('#dest').value));

// ---------- account ----------
function paintAuth() {
  const b = $('#authBtn');
  b.textContent = user ? `${user.name || user.email} · Sign out` : 'Sign in';
}
$('#authBtn').addEventListener('click', () => { if (user) { user = null; store.del('landed_user'); paintAuth(); if (lastQuery) compare(lastQuery).catch(() => {}); } else openAuth(); });
$('#authDlg').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

function openAuth() {
  const d = $('#authDlg'); show($('#authErr'), false);
  const a = status?.auth;
  show($('#demoSign'), !!a?.demo);
  if (a?.googleClientId && !d.dataset.g) {
    d.dataset.g = 1;
    const s = Object.assign(document.createElement('script'), { src: 'https://accounts.google.com/gsi/client', async: true, onload: () => {
      google.accounts.id.initialize({ client_id: a.googleClientId, callback: (r) => finishSignIn({ credential: r.credential }) });
      google.accounts.id.renderButton($('#gBtn'), { theme: 'filled_black', size: 'large', shape: 'pill' });
    } });
    document.head.append(s);
  }
  if (!a?.demo && !a?.googleClientId) { $('#authErr').textContent = 'Sign-in is not set up on this deployment yet.'; show($('#authErr'), true); }
  d.showModal();
}
async function finishSignIn(body) {
  try {
    const r = await api('signin', body);
    user = { token: r.token, ...r.user, verified: r.verified }; store.set('landed_user', user);
    $('#authDlg').close(); paintAuth(); if (lastQuery) await compare(lastQuery);
  } catch (e) { $('#authErr').textContent = e.message; show($('#authErr'), true); }
}
$('#demoSign').addEventListener('submit', (e) => { e.preventDefault(); finishSignIn({ email: $('#demoEmail').value }); });

// ---------- status, plans, payments ----------
async function loadStatus() {
  status = await api('status', null, 'GET');
  const demo = status.mode === 'demo', none = status.mode === 'none', m = $('#mode');
  m.textContent = demo ? 'Demo data' : none ? 'Beta' : 'Live'; m.className = 'pill ' + (demo || none ? '' : 'live');
  $('#demoHint').textContent = demo ? 'Demo mode: only fictional sample products exist.' : none ? 'Retailer price feeds are being connected. Until then, add the offers you found below and Landed works out the landed cost, duty, tax and trust for you.' : '';
  if (status.rating) { const b = $('#ratingBadge'); b.textContent = `★ ${status.rating.avg} from ${status.rating.count} ratings by signed-in users`; show(b, true); }
  $('#chips').innerHTML = demo ? status.demoCatalog.map((n) => `<button type="button" data-q="${esc(n)}">${esc(n.split(' ').slice(0, 2).join(' '))}</button>`).join('') : '';
  $('#chips').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { $('#q').value = b.dataset.q; $('#slip').requestSubmit(); }));
  $('#payNote').textContent = status.payments ? 'Checkout runs in Stripe test mode, so no real money moves.' : 'Payments are in demo mode until a Stripe test key is set.';
  if (user && !status.auth.user) { user = null; store.del('landed_user'); } // token expired or secret changed
  paintAuth(); renderPlans();
}

function renderPlans() {
  const card = (id, p, hot) => `<div class="plan ${hot ? 'hot' : ''}"><h3>${esc(p.name)}</h3><div class="price">$${(p.cents / 100).toFixed(2)}<small>${p.interval ? ' / month' : ' once'}</small></div><ul><li>${esc(p.blurb)}</li><li>Everything in Free</li></ul><button class="go ${hot ? '' : 'ghosty'}" data-plan="${id}">${p.interval ? 'Subscribe (test mode)' : 'Buy (test mode)'}</button></div>`;
  $('#plans').innerHTML = `<div class="plan"><h3>Free</h3><div class="price">$0</div><ul><li>Check any link or name, no account</li><li>Free account: every offer ranked, with trust reasons</li><li>Landed cost with estimates labelled</li></ul><a class="go ghosty" href="#top">Start</a></div>` + card('pass', status.plans.pass, false) + card('pro', status.plans.pro, true);
  $('#plans').querySelectorAll('[data-plan]').forEach((b) => b.addEventListener('click', () => checkout(b.dataset.plan)));
  if (status.session.active) $('#payMsg').textContent = 'Paid access is active on this browser.';
}
async function checkout(plan) {
  $('#payMsg').textContent = 'Opening Stripe';
  try { location.href = (await api('checkout', { plan })).url; }
  catch (e) { $('#payMsg').textContent = e.message + (e.data?.demo ? ' Add STRIPE_SECRET_KEY (sk_test_) and APP_SECRET to enable it.' : ''); }
}
async function claimPaid() {
  const id = new URLSearchParams(location.search).get('paid'); if (!id) return;
  history.replaceState(null, '', location.pathname + '#pricing');
  try { const s = await api('session?id=' + encodeURIComponent(id), null, 'GET'); localStorage.setItem('landed_plan', s.token); $('#payMsg').textContent = `Unlocked: ${s.plan} until ${new Date(s.exp).toLocaleDateString()}. Test payment, no money moved.`; }
  catch (e) { $('#payMsg').textContent = e.message; }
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
    $('#confName').value = r.name; $('#confNote').textContent = r.note || ''; show($('#confirm'), true); $('#confName').focus();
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

async function compare(query, offers) {
  err(''); lastQuery = query;
  const j = await api('compare', { query, offers, dest: $('#dest').value, fxFeePct: $('#fxFee').value });
  render(j, query);
}

function receipt(row, kind) {
  const o = row.offer, t = row.trust, l = row.landed, L = row.link;
  const stamp = kind === 'held' ? (t.verdict === 'avoid' ? ['HELD', 'no'] : ['UNVERIFIED', 'mid']) : ['CLEARED', 'ok'];
  const lines = l.lines.map((x, i) => `<div style="--i:${i}" class="${x.estimated && x.amount > 0 ? 'est' : ''}"><span>${esc(x.label)}${x.note ? `<small>${esc(x.note)}</small>` : ''}</span><span>${money(x.amount, l.currency)}</span></div>`).join('')
    + `<div class="tot" style="--i:${l.lines.length}"><span>Landed total</span><span>${money(l.total, l.currency)}</span></div>`;
  const ico = { pass: '✓', warn: '!', fail: '✕', unknown: '?' };
  const why = t.reasons.map((r) => `<li class="s-${r.status}"><i>${ico[r.status]}</i><span><b>${esc(r.label)}:</b> ${esc(r.detail)}</span></li>`).join('');
  const sv = row.savings ? `<div class="savings"><div class="meter"><b>Possible savings</b></div>${row.savings.applied.map((a) => `<div class="sv"><span>${a.kind === 'giftcard' ? 'Gift card' : 'Coupon'}${a.code ? ' <code>' + esc(a.code) + '</code>' : ''}${a.note ? `<small>${esc(a.note)}${a.stale ? ' · last checked ' + esc(a.verifiedAt) + ', may be stale' : ''}${a.noExpiry ? ' · no expiry stated' : ''}</small>` : ''}</span><span>-${money(a.amount, a.currency)}</span></div>`).join('')}
    <div class="sv tot2"><span>If it works, you pay</span><span>${money(row.savings.landed.total, l.currency)}</span></div><small class="meter">${esc(row.savings.caveats.join(' '))}</small></div>` : '';
  const buy = L.ok ? `<a class="buy ${L.affiliate ? '' : 'off'}" href="${esc(L.url)}" target="_blank" rel="${L.affiliate ? 'sponsored ' : ''}noopener nofollow">${o.source === 'demo' ? 'Sample link (not a real listing)' : 'Go to ' + esc(o.retailerName)}</a><span class="aff-note">${L.affiliate ? esc(L.disclosure) : esc(L.reason)}</span>` : '';
  return `<article class="receipt ${kind}"><span class="stamp ${stamp[1]}">${stamp[0]}</span>
    <div><div class="rh"><span>${esc(o.retailerName)} · from ${esc(o.country)}</span><span>${o.source === 'demo' ? 'DEMO' : o.source === 'user' ? 'YOURS' : 'FEED'}</span></div>
    <div class="rname">${esc(o.sellerName || o.retailerName)}</div><div class="meter">${money(o.price, o.currency)} + ${money(o.shipping || 0, o.currency)} shipping · as of ${esc(o.priceAsOf)}</div><div class="lines">${lines}</div></div>
    <div><div class="meter">Trust <b>${t.score}/100</b> · ${t.coverage}% of checklist known · <b>${esc(t.verdict)}</b></div><ul class="why">${why}</ul>${sv}${buy}</div></article>`;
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

function render(j, query) {
  const box = $('#results'); show(box, true);
  if (j.unavailable) { box.innerHTML = `<h2>Live prices are not connected yet</h2><p class="lede sm">We will not make up numbers. Add the offers you found (link, price, shipping, seller details) in the box below and you get the full landed-cost and trust check on real data.</p>`; $('#ownBox').open = true; return $('#ownBox').scrollIntoView({ behavior: 'smooth' }); }
  if (j.noMatch) { box.innerHTML = `<p class="verdict">No match for "${esc(query)}".</p><p class="mute">${esc(j.label)}</p>${j.catalog ? `<p>The demo catalog only has: ${j.catalog.map(esc).join(', ')}.</p>` : '<p>Nothing in your source matched. Try a shorter name.</p>'}`; return box.scrollIntoView({ behavior: 'smooth' }); }
  const demo = j.mode === 'demo', cur = j.currency;
  let h = `<div class="banner"><b>${demo ? 'DEMO DATA' : j.mode === 'user' ? 'YOUR OFFERS' : 'LIVE FEED'}</b><span>${esc(j.label)}</span><span>FX: ${esc(j.fx.source)}, ${esc(j.fx.date)}${j.fx.live ? '' : ' (not live)'}</span><span>Delivering to ${esc(j.dest)}${j.fxFeePct ? ' · card fee ' + j.fxFeePct + '%' : ''}</span></div><h2>${esc(j.product.name)}</h2>`;
  if (j.winner) {
    h += `<p class="verdict">Cheapest trusted: <b id="big">${money(j.winner.landed.total, cur)}</b> landed, at ${esc(j.winner.offer.retailerName)}${j.saving ? `. That is ${money(j.saving, cur)} under the next trusted offer` : ''}.</p><p class="hint">Duty and tax are estimates. The order of results ignores affiliate links.${j.usage ? ` Fresh searches used today: ${j.usage.used} of ${j.usage.limit}.` : ''}${j.cacheHit ? ' Served from a recent check.' : ''}</p><div class="actions"><button class="go sm" id="shareBtn" type="button">Share this find</button>${rateWidget()}</div>`;
  } else h += `<p class="verdict">No offer passed the trust checklist, so we recommend nothing.</p>`;
  if (j.bestWithSavings) h += `<div class="warnbox good"><b>With savings it changes:</b> if the coupon or gift card works, ${esc(j.bestWithSavings.offer.retailerName)} drops to ${money(j.bestWithSavings.afterTotal, cur)}, under the ${money(j.winner.afterTotal, cur)} at ${esc(j.winner.offer.retailerName)}. Codes are unverified, so the ranking above ignores them.</div>`;
  h += '<div class="grid">' + (j.winner ? receipt(j.winner, 'win') : '') + j.others.map((r) => receipt(r, '')).join('') + '</div>';
  if (j.gated) {
    const n = j.locked.others + j.locked.held;
    h += `<div class="locked"><div class="grid" aria-hidden="true"><div class="ghostcard"><i></i><i></i><i></i><i></i></div><div class="ghostcard"><i></i><i></i><i></i><i></i></div></div>
      <div class="lock-cta"><h3>${n ? `${n} more offer${n > 1 ? 's' : ''} ranked and checked` : 'Create a free account for the full view'}</h3><p class="mute">${j.locked.cheaperHeld ? 'One cheaper offer was held back, and we show you why. ' : ''}A free account shows every offer, the savings, and the trust reasons behind each.</p><button class="go" id="unlock" type="button">Create free account</button></div></div>`;
  } else {
    if (j.cheaperButHeld) h += `<div class="warnbox"><b>Cheaper, but held back:</b> ${esc(j.cheaperButHeld.offer.retailerName)} lands at ${money(j.cheaperButHeld.landed.total, cur)} and did not clear the checklist. Reasons are on its receipt below.</div>`;
    if (j.held.length) h += `<p class="sub">Held back or unverified</p><div class="grid">${j.held.map((r) => receipt(r, 'held')).join('')}</div>`;
  }
  box.innerHTML = h; watch(box); box.scrollIntoView({ behavior: 'smooth' });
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
$('#inviteLink').value = location.origin + '/?ref=invite';
$('#inviteBtn').addEventListener('click', async () => {
  const text = 'Landed shows the real price of a product across countries, with shipping, duty and a trust check. Free to try:';
  try { if (navigator.share) return await navigator.share({ title: 'Landed', text, url: $('#inviteLink').value }); } catch { return; }
  await navigator.clipboard.writeText(`${text} ${$('#inviteLink').value}`); $('#inviteBtn').textContent = 'Copied';
});

// open a shared link straight into a result
loadStatus().then(claimPaid).then(() => {
  const p = new URLSearchParams(location.search), q = p.get('q');
  if (p.get('to') && GUESS[p.get('to')]) $('#dest').value = p.get('to');
  if (q) { $('#q').value = q; resolveInput({ type: 'name', value: q }); }
}).catch(() => ($('#mode').textContent = 'API offline'));
