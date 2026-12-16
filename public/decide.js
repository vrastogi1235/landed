import { $, el, NAV, fmtMoney } from './common.js';
import { postJSON, extLink, focusOut } from './value-ui.js';
$('#nav').innerHTML = NAV;

const form = $('#dcForm'), out = $('#dcOut'), go = $('#dcGo'), say = (m) => { $('#dcStatus').textContent = m; };
const CUR = { US: 'USD', AE: 'AED', GB: 'GBP', DE: 'EUR', CN: 'USD' };
$('#dcOrigin').addEventListener('change', (e) => { $('#dcCur').value = CUR[e.target.value]; });
const rs = (n) => fmtMoney(Math.round(n), 'INR').replace(/\.00$/, '');

function render(r) {
  const rec = el('div', 'vc-card vc-rec-' + r.recommendation.verdict);
  const h = el('h2', null, r.recommendation.verdict === 'import' ? 'Importing can save money' : r.recommendation.verdict === 'india' ? 'Buy in India' : 'Add the India price for an answer');
  rec.append(h, el('p', 'vc-rec', r.recommendation.text));

  const tbl = el('table', 'vc-routes'); const cap = el('caption', null, 'Cost to your door, by route'); tbl.append(cap);
  const head = el('tr'); head.append(el('th', null, 'Route'), el('th', null, 'Total')); const th = el('thead'); th.append(head); tbl.append(th);
  const tb = el('tbody');
  for (const x of r.routes) {
    const tr = el('tr'), td = el('td');
    td.append(el('b', null, x.label), el('span', 'vc-note', x.note));
    if (x.href) { td.append(' '); td.append(extLink('Compare forwarders', x.href)); }
    tr.append(td, el('td', 'vc-num', x.total ? rs(x.total) : 'Not priced'));
    tb.append(tr);
  }
  tbl.append(tb);
  const rates = el('p', 'hint', `Exchange rate ${r.ratesLive ? 'from ' + r.ratesDate : 'is a sample, live rates were not reachable'}. ${r.disclaimer}`);

  const w = el('div', 'vc-card vc-warranty');
  w.append(el('h3', null, 'Warranty in India'), el('p', null, r.warranty.text));
  if (r.warranty.source) { const p = el('p', 'hint'); p.append(`${r.warranty.levelText} `, extLink('Source', r.warranty.source), ` (${r.warranty.sourceNote || 'read ' + r.warranty.read})`); w.append(p); }

  const traps = el('div', 'vc-card'); traps.append(el('h3', null, 'Traps people fall into'));
  const ul = el('ul', 'vc-traps');
  for (const t of r.traps) {
    const li = el('li'); li.append(el('b', null, t.title), el('span', 'vc-note', t.text));
    for (const s of t.sources || []) { li.append(' '); li.append(extLink(s.label, s.href)); }
    ul.append(li);
  }
  traps.append(ul);
  const shop = el('p', 'hint'); shop.append('Buying from a shop you have not used before? ', extLink('Check the shop first', '/shop-check.html'), '.');
  out.replaceChildren(rec, tbl, rates, w, traps, shop);
  focusOut(out, h); say(h.textContent);
}

// Prefill from a results page link: /decide.html?brand=&category=&origin=&price=&currency=&india=
const qs = new URLSearchParams(location.search);
const setIf = (id, v, ok) => { if (v != null && v !== '' && ok(v)) $(id).value = String(v).slice(0, 40); };
const num = (v) => Number(v) > 0 && Number(v) < 1e9, opt = (id) => (v) => [...$(id).options].some((o) => o.value === v);
setIf('#dcBrand', qs.get('brand'), () => true); setIf('#dcCat', qs.get('category'), opt('#dcCat')); setIf('#dcOrigin', qs.get('origin'), opt('#dcOrigin'));
if (qs.get('origin') && !qs.get('currency') && CUR[qs.get('origin')]) $('#dcCur').value = CUR[qs.get('origin')];
setIf('#dcCur', qs.get('currency'), opt('#dcCur')); setIf('#dcPrice', qs.get('price'), num); setIf('#dcIndia', qs.get('india'), num);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  go.disabled = true; go.textContent = 'Working it out';
  try {
    render(await postJSON('decide', { brand: $('#dcBrand').value.trim(), category: $('#dcCat').value, origin: $('#dcOrigin').value, price: $('#dcPrice').value, currency: $('#dcCur').value,
      shipping: $('#dcShip').value || 0, indiaPrice: $('#dcIndia').value || undefined, fxFeePct: $('#dcFee').value || 0 }));
  } catch (err) { out.hidden = false; out.replaceChildren(el('p', 'vc-err', err.message)); say(err.message); }
  finally { go.disabled = false; go.textContent = 'Work it out'; }
});
if ($('#dcBrand').value && $('#dcPrice').value) form.requestSubmit();
