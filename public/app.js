const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n, cur) => new Intl.NumberFormat('en', { style: 'currency', currency: cur }).format(n);
const token = () => localStorage.getItem('landed_token') || '';
const api = async (name, body, method = 'POST') => {
  const r = await fetch('/api/' + name, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token() }, body: method === 'POST' ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({ error: 'Bad response' }));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Request failed'), { data: j, status: r.status });
  return j;
};
const show = (el, on) => (el.hidden = !on);
const err = (m) => { const e = $('#err'); e.textContent = m || ''; show(e, !!m); };

let tab = 'name', status = null, ownOffers = [], slipNo = 1;

// reveal on scroll
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.12 });
const watch = (root = document) => root.querySelectorAll('.reveal:not(.in), .receipt:not(.in)').forEach((el) => io.observe(el));
watch();

// input tabs
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  tab = b.dataset.t;
  document.querySelectorAll('.tabs button').forEach((x) => x.setAttribute('aria-selected', x === b));
  document.querySelectorAll('[data-for]').forEach((f) => show(f, f.dataset.for === tab));
  show($('#imgNote'), tab === 'image'); err(''); show($('#confirm'), false);
  if (tab === 'image') $('#imgNote').textContent = status?.vision ? 'Photo search is a paid feature. Open a plan below to use it.' : 'Photo recognition is off on this deployment (no vision key). You can still pick a photo, but you will be asked to type the name.';
}));

async function loadStatus() {
  status = await api('status', null, 'GET');
  const m = $('#mode'), demo = status.mode === 'demo';
  m.textContent = demo ? 'Demo data' : 'Live: ' + status.mode; m.className = 'pill ' + (demo ? 'demo' : 'live');
  $('#demoHint').textContent = demo ? 'Demo mode: only fictional sample products exist. Try "Aurora headphones" or "Ember kettle". Real prices need a source (see README).' : '';
  $('#payNote').textContent = status.payments ? 'Checkout runs in Stripe test mode, so no real money moves.' : 'Payments are in demo mode until a Stripe test key is set.';
  renderPlans();
}

function renderPlans() {
  const free = ['Name and link comparison', 'Landed cost and trust reasons', 'Affiliate link builder'];
  const card = (id, p, hot) => `<div class="plan ${hot ? 'hot' : ''}"><h3>${esc(p.name)}</h3><div class="price">$${(p.cents / 100).toFixed(2)}<small>${p.interval ? ' / month' : ' once'}</small></div>
    <ul><li>${esc(p.blurb)}</li><li>Everything in Free</li></ul><button class="go ${hot ? '' : 'alt'}" data-plan="${id}">${p.interval ? 'Subscribe (test mode)' : 'Buy (test mode)'}</button></div>`;
  $('#plans').innerHTML = `<div class="plan"><h3>Free</h3><div class="price">$0</div><ul>${free.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><a class="go alt" style="text-align:center;text-decoration:none" href="#top">Start</a></div>`
    + card('pass', status.plans.pass, false) + card('pro', status.plans.pro, true);
  $('#plans').querySelectorAll('[data-plan]').forEach((b) => b.addEventListener('click', () => checkout(b.dataset.plan)));
  if (status.session.active) $('#payMsg').textContent = 'Paid access is active on this browser.';
}

async function checkout(plan) {
  $('#payMsg').textContent = 'Opening Stripe…';
  try { location.href = (await api('checkout', { plan })).url; }
  catch (e) { $('#payMsg').textContent = e.message + (e.data?.demo ? ' Add STRIPE_SECRET_KEY (sk_test_) and APP_SECRET to enable it.' : ''); }
}

async function claimPaid() {
  const id = new URLSearchParams(location.search).get('paid');
  if (!id) return;
  history.replaceState(null, '', location.pathname + '#pricing');
  try { const s = await api('session?id=' + encodeURIComponent(id), null, 'GET'); localStorage.setItem('landed_token', s.token); $('#payMsg').textContent = `Unlocked: ${s.plan} until ${new Date(s.exp).toLocaleDateString()}. Test payment, no money moved.`; }
  catch (e) { $('#payMsg').textContent = e.message; }
}

async function shrink(file) {
  const bmp = await createImageBitmap(file), k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return { mime: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.82).split(',')[1] };
}

$('#slip').addEventListener('submit', async (e) => {
  e.preventDefault(); err(''); show($('#confirm'), false);
  const btn = $('#go'); btn.disabled = true;
  try {
    let body;
    if (tab === 'name') body = { type: 'name', value: $('#inName').value };
    else if (tab === 'link') body = { type: 'link', value: $('#inLink').value };
    else { const f = $('#inImage').files[0]; if (!f) throw new Error('Choose a photo first'); body = { type: 'image', image: await shrink(f) }; }
    const r = await api('resolve', body);
    if (tab === 'name') return await compare(r.name);
    $('#confName').value = r.name; $('#confNote').textContent = r.note || '';
    show($('#confirm'), true);
    if (!r.name) $('#confName').focus();
  } catch (x) { err(x.message); } finally { btn.disabled = false; }
});
$('#confGo').addEventListener('click', () => compare($('#confName').value).catch((x) => err(x.message)));

async function compare(query, offers) {
  err('');
  const j = await api('compare', { query, offers, dest: $('#dest').value, fxFeePct: $('#fxFee').value });
  render(j, query);
}

function receipt(row, kind, j) {
  const o = row.offer, t = row.trust, l = row.landed, L = row.link;
  const stamp = kind === 'win' ? ['CLEARED', 'ok'] : kind === 'held' ? [t.verdict === 'avoid' ? 'HELD' : 'UNVERIFIED', t.verdict === 'avoid' ? 'no' : 'mid'] : ['CLEARED', 'ok'];
  const lines = l.lines.map((x, i) => `<div style="--i:${i}" class="${x.estimated && x.amount > 0 ? 'est' : ''}"><span>${esc(x.label)}${x.note ? `<small>${esc(x.note)}</small>` : ''}</span><span>${money(x.amount, l.currency)}</span></div>`).join('')
    + `<div class="tot" style="--i:${l.lines.length}"><span>Landed total</span><span>${money(l.total, l.currency)}</span></div>`;
  const ico = { pass: '✓', warn: '!', fail: '✕', unknown: '?' };
  const why = t.reasons.map((r) => `<li class="s-${r.status}"><i>${ico[r.status]}</i><span><b>${esc(r.label)}:</b> ${esc(r.detail)}</span></li>`).join('');
  const buy = L.ok ? `<a class="buy ${L.affiliate ? '' : 'off'}" href="${esc(L.url)}" target="_blank" rel="${L.affiliate ? 'sponsored ' : ''}noopener nofollow">${o.source === 'demo' ? 'Sample link (not a real listing)' : 'Go to ' + esc(o.retailerName)}</a>
    <span class="aff-note">${L.affiliate ? esc(L.disclosure) : esc(L.reason)}</span>` : '';
  const inner = `<div><div class="rh"><span>${esc(o.retailerName)} · ships from ${esc(o.country)}</span><span>${o.source === 'demo' ? 'DEMO' : o.source === 'user' ? 'YOURS' : 'FEED'}</span></div>
    <div class="rname">${esc(o.sellerName || o.retailerName)}</div><div class="meter">${money(o.price, o.currency)} + ${money(o.shipping || 0, o.currency)} shipping · price as of ${esc(o.priceAsOf)}</div>
    <div class="lines">${lines}</div></div>
    <div><div class="meter">Trust ${t.score}/100 · ${t.coverage}% of checklist known · <b>${esc(t.verdict)}</b></div><ul class="why">${why}</ul>${buy}</div>`;
  return `<article class="receipt ${kind}"><span class="stamp ${stamp[1]}">${stamp[0]}</span>${inner}</article>`;
}

function render(j, query) {
  const box = $('#results'); show(box, true);
  if (j.noMatch) { box.innerHTML = `<p class="verdict">No match for "${esc(query)}".</p><p>${esc(j.label)}</p>${j.catalog ? `<p>The demo catalog only has: ${j.catalog.map(esc).join(', ')}.</p>` : '<p>Nothing in your source matched. Try a shorter name.</p>'}`; return box.scrollIntoView({ behavior: 'smooth' }); }
  const demo = j.mode === 'demo', cur = j.currency;
  let h = `<div class="banner"><b class="${demo ? 'demo' : ''}">${demo ? 'DEMO DATA' : j.mode === 'user' ? 'YOUR ENTERED OFFERS' : 'LIVE FEED'}</b><span>${esc(j.label)}</span>
    <span>FX: ${esc(j.fx.source)}, ${esc(j.fx.date)}${j.fx.live ? '' : ' (not live)'}</span><span>Destination: ${esc(j.dest)}${j.fxFeePct ? ' · card fee ' + j.fxFeePct + '%' : ''}</span></div>`;
  h += `<h2>${esc(j.product.name)}</h2>`;
  if (j.winner) h += `<p class="verdict">Cheapest trusted: <b>${money(j.winner.landed.total, cur)}</b> landed at ${esc(j.winner.offer.retailerName)}${j.saving ? `, ${money(j.saving, cur)} under the next trusted offer` : ''}.</p><p class="hint">Duty and tax are estimates. The ranking ignores affiliate links.</p>`;
  else h += `<p class="verdict">No offer passed the trust checklist, so nothing is recommended.</p><p class="hint">Cheaper offers may exist below, but we would not point you at them on the facts we have.</p>`;
  if (j.cheaperButHeld) h += `<div class="warnbox"><b>Cheaper, but held back:</b> ${esc(j.cheaperButHeld.offer.retailerName)} lands at ${money(j.cheaperButHeld.landed.total, cur)}. It did not clear the checklist. Reasons are on its receipt below.</div>`;
  h += '<div class="grid">';
  if (j.winner) h += receipt(j.winner, 'win', j);
  h += j.others.map((r) => receipt(r, '', j)).join('');
  h += '</div>';
  if (j.held.length) h += `<p class="sub">Held back or unverified</p><div class="grid">${j.held.map((r) => receipt(r, 'held', j)).join('')}</div>`;
  box.innerHTML = h; $('#slipNo').textContent = 'No. ' + String(++slipNo).padStart(4, '0');
  watch(box); box.scrollIntoView({ behavior: 'smooth' });
}

// own offers
$('#ownForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  const tri = (v) => (v === 'true' ? true : v === 'false' ? false : null);
  ownOffers.push({ ...f, sellerType: f.sellerType || null, returnDays: f.returnDays === '' ? null : Number(f.returnDays), warrantyValidInDest: tri(f.warrantyValidInDest), buyerProtection: tri(f.buyerProtection), dutiesIncluded: !!f.dutiesIncluded });
  $('#ownCount').textContent = ownOffers.length + (ownOffers.length === 1 ? ' offer added' : ' offers added'); e.target.reset();
});
$('#ownRun').addEventListener('click', () => ownOffers.length ? compare($('#inName').value || 'Your product', ownOffers).catch((x) => err(x.message)) : ($('#ownCount').textContent = 'Add at least one offer first'));

$('#affForm').addEventListener('submit', async (e) => {
  e.preventDefault(); const out = $('#affOut'); show(out, true);
  try { const r = await api('affiliate', { url: $('#affUrl').value }); out.innerHTML = `<b>${r.affiliate ? 'Affiliate link ready' : 'Plain link, no commission'}</b><code>${esc(r.url)}</code>${esc(r.reason)}${r.disclosure ? `<br><i>Required notice: ${esc(r.disclosure)}</i>` : ''}`; }
  catch (x) { out.textContent = x.message; }
});

loadStatus().then(claimPaid).catch(() => ($('#mode').textContent = 'API offline'));
