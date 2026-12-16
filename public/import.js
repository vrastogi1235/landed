import { $, el, NAV, fmtMoney, accountToken } from './common.js';
import { importVerdict, bestByCountry, friendCarry, friendText, orderSteps, countryName, LEVERS, LEGAL_ONLY, NOT_DOING, READ_ON, SOURCES } from './import-model.js';
$('#nav').innerHTML = NAV;
$('#legalOnly').textContent = LEGAL_ONLY;
$('#notDoing').textContent = NOT_DOING;

// ---------- the search: same API, headers and limits as the home page ----------
const DEST = 'IN', TIMEOUT_MS = 30000;
const out = $('#impOut'), statusEl = $('#impStatus'), form = $('#impForm'), input = $('#impQ'), go = $('#impGo');
const say = (m) => { statusEl.textContent = m; };
const readJSON = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const safeUrl = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : null);
const money = (n, cur = 'INR') => fmtMoney(Math.round(n), cur);

async function call(name, body, signal) {
  const h = { 'content-type': 'application/json' };
  const tok = (await accountToken()) || readJSON('landed_user')?.token; if (tok) h.authorization = 'Bearer ' + tok;
  const plan = localStorage.getItem('landed_plan'); if (plan) h['x-plan-token'] = plan;
  const r = await fetch('/api/' + name, { method: 'POST', headers: h, body: JSON.stringify(body), signal });
  const j = await r.json().catch(() => ({ error: 'Bad response' }));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Request failed'), { data: j, status: r.status });
  return j;
}

let inflight = null;
function busy(on, label) {
  out.setAttribute('aria-busy', String(on)); go.disabled = on; go.textContent = on ? 'Searching' : 'Compare';
  if (on) { out.hidden = false; out.replaceChildren(el('p', 'mute', label)); say(label); }
}
function land(h) { out.hidden = false; const t = h || out.querySelector('h2'); if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); } out.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
const link = (text, href, cls) => { const a = el('a', cls, text); a.href = href; return a; };
const ext = (text, href, cls) => { const u = safeUrl(href); if (!u) return el('span', 'mute', text); const a = link(text, u, cls); a.target = '_blank'; a.rel = 'noopener nofollow'; return a; };

async function run(raw) {
  const v = String(raw || '').trim(); if (!v) return;
  inflight?.abort(); const ctl = inflight = new AbortController(); let timedOut = false;
  const to = setTimeout(() => { timedOut = true; ctl.abort(); }, TIMEOUT_MS);
  busy(true, 'Searching shops in India and abroad, then adding duty and IGST...');
  try {
    let query = v;
    if (/^https?:\/\//i.test(v)) { // a link: read the product name from its text, as the home page does
      const r = await call('resolve', { type: 'link', value: v }, ctl.signal);
      if (!r.name) throw Object.assign(new Error(r.note || 'Could not read a product name from that link. Type the name instead.'), { status: 400 });
      query = r.name; input.value = r.name;
    }
    const j = await call('compare', { query, dest: DEST }, ctl.signal);
    if (ctl !== inflight) return;
    render(j, query);
  } catch (x) {
    if (ctl !== inflight) return;
    fail(x, timedOut, () => run(v));
  } finally { clearTimeout(to); if (ctl === inflight) { inflight = null; busy(false); } }
}
form.addEventListener('submit', (e) => { e.preventDefault(); if (!go.disabled) run(input.value); });

function fail(x, timedOut, retry) {
  out.replaceChildren();
  if (x.data?.needsPlan || x.status === 402) {
    out.append(el('h2', null, 'You have used your free searches'), el('p', null, x.message), link('See passes', '/pricing.html', 'go sm'));
    say(x.message); return land();
  }
  const net = x instanceof TypeError, msg = timedOut ? 'The shops took too long to answer. This sometimes works on a second try.' : net ? 'We could not reach Landed. Check your connection and try again.' : x.message || 'Something went wrong.';
  out.append(el('h2', null, 'That search did not finish'), el('p', null, msg));
  if (x.status === 429) out.append(link('See passes', '/pricing.html', 'go sm ghosty'));
  if (timedOut || net || !x.status || x.status >= 500) { const b = el('button', 'go sm', 'Try again'); b.type = 'button'; b.addEventListener('click', retry); out.append(b); }
  say('Search failed. ' + msg); land();
}

// ---------- results ----------
function render(j, query) {
  out.replaceChildren();
  if (j.unavailable) {
    out.append(el('h2', null, 'Live prices are not connected yet'), el('p', null, 'We will not make up prices. Open "Already have a price?" below and type the price you found: Landed adds duty and IGST and compares it with the Indian price.'));
    say('Live prices are not connected.'); return land();
  }
  if (j.needsVariant) {
    out.append(el('h2', null, j.product?.name || query), el('p', 'verdict sm', j.variantKind === 'size' ? 'Which size do you want?' : 'Which version do you mean?'), el('p', 'hint', 'Prices change a lot between versions, so we never mix them. Pick one and we compare only that.'));
    const box = el('div', 'variant-opts');
    for (const o of j.options || []) { const b = el('button', 'vopt'); b.type = 'button'; b.append(el('b', null, o.label), el('span', null, ` from ${fmtMoney(o.from.price, o.from.currency)} · ${o.from.shop} · ${o.count} listing${o.count > 1 ? 's' : ''}`)); b.addEventListener('click', () => { input.value = o.query; run(o.query); }); box.append(b); }
    if (!box.children.length) box.append(el('p', 'mute', 'We found no listings with a stated size. Try adding it to the name.'));
    out.append(box); say('Which version do you mean? Pick one.'); return land();
  }
  if (j.exactNone || j.noMatch) {
    out.append(el('h2', null, query), el('p', 'verdict sm', 'We found no listing that matches that exact item.'), el('p', 'hint', 'We only compare an exact match. Check the model name and storage size.'));
    if (Array.isArray(j.catalog)) out.append(el('p', null, 'The demo catalog only has: ' + j.catalog.join(', ') + '.'));
    say('No exact match found.'); return land();
  }
  const v = importVerdict(j, DEST), cur = v.currency || j.currency || 'INR';
  if (j.mode === 'demo') out.append(el('p', 'imp-tag', 'DEMO DATA: fictional products and prices, not real listings.'));
  out.append(el('h2', null, j.product?.name || query));
  const vb = el('div', 'imp-verdict k-' + v.kind); vb.append(el('p', 'verdict sm', v.text));
  if (v.kind === 'gated') {
    vb.append(el('p', null, 'A free account shows every offer from India and abroad. Sign in on the home page, then come back here.'), link('Sign in on the home page', '/', 'go sm'));
    out.append(vb); if (j.winner) out.append(offerCard({ row: j.winner, trusted: true, cond: 'new', status: 'trusted' }, 'Cheapest trusted offer'));
    say(v.text); return land();
  }
  const nums = el('dl', 'imp-nums');
  const pair = (k, val, note) => { const d = el('div'); d.append(el('dt', null, k), el('dd', null, val)); if (note) d.append(el('dd', 'hint', note)); nums.append(d); };
  pair('Best trusted price in India', v.india ? money(v.india.landed.total, cur) : 'None found', v.india ? `${v.india.offer.retailerName}` : null);
  pair('Best trusted import, landed', v.imported ? money(v.imported.landed.total, cur) : 'None found', v.imported ? `${v.imported.offer.retailerName}, ${countryName(v.imported.offer.country)}, duty and IGST included${v.imported.landed.incomplete ? ', shipping not stated' : ''}` : null);
  if (v.diff) pair(v.diff > 0 ? 'Import saves' : 'India saves', `${money(Math.abs(v.diff), cur)} (${v.pct}%)`, 'Duty and IGST are estimates. Courier fees are not included.');
  vb.append(nums);
  if (v.cheaperUntrusted) {
    const c = v.cheaperUntrusted.row;
    vb.append(el('p', 'imp-warn', `Not recommended: ${c.offer.retailerName} (${countryName(c.offer.country)}) lands at ${money(c.landed.total, cur)}, but it did not pass our checks. ${v.cheaperUntrusted.reason}`));
  }
  if (j.usage) vb.append(el('p', 'hint', `Searches used: ${j.usage.used} of ${j.usage.limit}${j.usage.plan ? ' (' + j.usage.plan + ')' : ''}.`));
  out.append(vb);

  const per = bestByCountry(j, DEST);
  const sec = el('div', 'imp-countries'); sec.append(el('h3', null, 'Best import option per country'));
  if (!per.length) sec.append(el('p', 'mute', 'No listings from outside India came back for this item.'));
  for (const it of per) sec.append(offerCard(it, `${countryName(it.row.offer.country)}: best of ${it.count} listing${it.count > 1 ? 's' : ''}`, j.attrs?.category || j.category));
  if (j.coverage) sec.append(el('p', 'hint', 'Where we looked: ' + j.coverage.map((c) => c.ok ? `${c.name} (${c.count})` : `${c.name}: ${c.error}`).join(' · ')));
  out.append(sec);

  const f = friendCarry(j, DEST);
  const fr = el('div', 'imp-friend'); fr.append(el('h3', null, 'What a friend bringing it really costs'));
  if (f) {
    fr.append(el('p', null, `Shop price abroad: ${money(f.goods, cur)} at ${f.row.offer.retailerName} (${countryName(f.row.offer.country)}), an established shop. By courier it would land at about ${money(f.courierTotal, cur)}.`));
    if (f.row.eligible === false) fr.append(el('p', 'imp-warn', `We did not mark this offer trusted for delivery to India (${(f.row.heldReason || 'it did not pass our checks').replace(/\.$/, '')}). For someone buying in person, shipping to India does not matter, but the warranty question still does.`));
    fr.append(el('p', null, friendText(f)));
  } else fr.append(el('p', 'mute', 'No established shop abroad came back for this item, so there is no price to work from.'));
  fr.append(el('p', 'hint', 'It does not save the shop price, travel costs or the warranty problem, and it only works if someone is genuinely travelling. Rules: see "A friend or relative who is really travelling" below.'));
  out.append(fr);
  out.append(el('p', 'hint', `Exchange rates: ${j.fx?.source || 'unknown'}, ${j.fx?.date || ''}${j.fx?.live ? '' : ' (not live)'}. Duty and IGST are estimates, not a customs ruling.`));
  say(v.text); land();
}

const COND = { new: 'New', refurbished: 'Refurbished', used: 'Used' };
const STATUS = { trusted: 'Trusted', noship: 'Shipping to India not confirmed', unverified: 'Unverified seller', caution: 'Caution', held: 'Held back' };
function offerCard(it, heading, category) {
  const r = it.row, o = r.offer, l = r.landed, card = el('article', 'imp-card' + (it.trusted ? ' ok' : ''));
  card.append(el('p', 'imp-k', heading), el('h4', null, o.sellerName || o.retailerName));
  const tags = el('p', 'imp-tags');
  tags.append(el('span', 'chip', COND[it.cond] || o.condition || 'New'), el('span', 'chip ' + (it.trusted ? 'ok' : 'mid'), STATUS[it.status] || it.status));
  card.append(tags);
  card.append(el('p', 'hint', `${o.retailerName} · ${o.country === DEST ? 'India' : countryName(o.country)} · ${o.country === DEST ? 'sold in India' : o.shipsToDest === true ? 'ships to India' : 'shipping to India not confirmed'}`));
  const dl = el('dl', 'rows');
  for (const x of l.lines) { const d = el('div'); d.append(el('dt', null, x.label + (x.estimated ? ' (estimate)' : '')), el('dd', null, fmtMoney(x.amount, l.currency))); dl.append(d); if (x.note) dl.append(el('p', 'hint', x.note)); }
  const t = el('div', 'tot'); t.append(el('dt', null, 'Landed total'), el('dd', null, fmtMoney(l.total, l.currency))); dl.append(t);
  card.append(dl);
  if (!it.trusted && r.heldReason) card.append(el('p', 'imp-warn', r.heldReason));
  if (r.link?.ok) card.append(ext(o.directLink === false ? 'See listing (opens Google Shopping first)' : 'Go to ' + o.retailerName, r.link.url, 'go sm ghosty'));
  if (o.country && o.country !== DEST) {
    const d = el('details', 'imp-how'); d.append(el('summary', null, 'How to order this'));
    const ol = el('ol'); for (const s of orderSteps(r, { category })) ol.append(el('li', null, s)); d.append(ol); card.append(d);
  }
  return card;
}

// ---------- the legal levers, always on the page ----------
(function levers() {
  const box = $('#levers');
  box.append(el('h2', null, 'Legal ways to pay less'));
  box.lastChild.id = 'leversH';
  box.append(el('p', 'hint', `Each point says where it comes from and whether we read it on an official page (read ${READ_ON}).`));
  for (const x of LEVERS) {
    const d = el('div', 'imp-lever');
    d.append(el('h3', null, x.title), el('p', null, x.text));
    const src = el('p', 'hint'); src.append(el('b', null, x.verified ? 'Verified. ' : 'Not verified. '));
    for (const u of [x.source, x.source2].filter(Boolean)) { src.append(safeUrl(u) ? ext(u, u) : document.createTextNode(u), document.createTextNode(' ')); }
    d.append(src); box.append(d);
  }
  const p = el('p', 'hint'); p.append(document.createTextNode('Official traveller declaration: '), ext('ICEGATE / Atithi', SOURCES.atithi), document.createTextNode('. iPhone specs by model: '), ext('Apple tech specs', SOURCES.appleSpecs), document.createTextNode('.'));
  box.append(p);
})();

// ---------- manual calculator, for a price you already have ----------
const root = $('#app');
const sel = (name, opts) => { const l = el('label', 'fld'); l.append(el('span', null, name[0].toUpperCase() + name.slice(1))); const s = el('select'); s.name = name; for (const [v, t] of opts) { const o = el('option', null, t); o.value = v; s.append(o); } l.append(s); return l; };
const num = (name, label, req) => { const l = el('label', 'fld'); l.append(el('span', null, label)); const i = el('input'); i.name = name; i.type = 'number'; i.step = '0.01'; i.min = '0'; i.required = !!req; l.append(i); return l; };
const CUR = { US: 'USD', AE: 'AED', CN: 'USD', GB: 'GBP', DE: 'EUR' };
const f = el('form', 'ordform');
f.append(sel('origin', [['US', 'United States'], ['AE', 'Dubai / UAE'], ['CN', 'China'], ['GB', 'United Kingdom'], ['DE', 'Germany / EU']]), num('price', 'Item price', true), sel('currency', [['USD', 'USD'], ['AED', 'AED'], ['EUR', 'EUR'], ['GBP', 'GBP'], ['INR', 'INR']]), num('shipping', 'Shipping to India (0 if the seller does not say)'),
  sel('category', [['', 'Not sure'], ['phone', 'Smartphone'], ['laptop', 'Laptop or tablet'], ['audio', 'Audio'], ['watch', 'Watch'], ['camera', 'Camera'], ['console', 'Console'], ['tv', 'TV'], ['sneakers', 'Sneakers'], ['clothing', 'Clothing'], ['appliance', 'Appliance']]), num('indiaPrice', 'Price in India for the same item (INR, optional)'), el('button', 'go sm', 'Work out the cost'));
f.elements.origin.addEventListener('change', () => { f.elements.currency.value = CUR[f.elements.origin.value] || 'USD'; }); // match the currency to the country
const res = el('div', 'plancard'); res.hidden = true; res.setAttribute('aria-live', 'polite');
root.append(f, res);
f.addEventListener('submit', async (ev) => {
  ev.preventDefault(); const b = Object.fromEntries(new FormData(f)); const india = Number(b.indiaPrice); delete b.indiaPrice; for (const k of Object.keys(b)) if (b[k] === '') delete b[k];
  res.hidden = false; res.replaceChildren(el('p', 'mute', 'Working it out'));
  try {
    const r = await fetch('/api/importcost', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }), q = await r.json();
    if (!r.ok) throw new Error(q.error || 'Something went wrong');
    res.replaceChildren(el('h3', null, `About ${fmtMoney(q.landed.total, 'INR')} landed in India`));
    const rows = el('dl', 'rows'); for (const l of q.landed.lines) { const d = el('div'); d.append(el('dt', null, l.label), el('dd', null, fmtMoney(l.amount, 'INR'))); rows.append(d); if (l.note) rows.append(el('p', 'hint', l.note)); } res.append(rows);
    res.append(el('p', null, `That is about ${q.extraPercent}% more than the item price once duty and tax are added.`));
    if (india > 0) { const diff = Math.round(india - q.landed.total); res.append(el('p', 'verdict sm', diff > 0 ? `Importing could save about ${fmtMoney(diff, 'INR')} against the Indian price you entered, before courier fees. Weigh it against warranty and delivery risk.` : `Buying in India is cheaper by about ${fmtMoney(-diff, 'INR')} once import costs are counted.`)); }
    res.append(el('h3', null, 'About this route'), el('p', null, q.origin.note), el('p', 'hint', `${q.disclaimer} Exchange rates: ${q.ratesLive ? 'live' : 'sample'}, ${q.ratesDate}.`));
  } catch (e) { res.replaceChildren(el('p', 'err', e.message)); }
});

const q0 = new URLSearchParams(location.search).get('q');
if (q0) { input.value = q0.slice(0, 300); run(input.value); }
