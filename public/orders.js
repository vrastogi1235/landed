import { $, el, api, needSignIn, getStatus, fmtMoney, fmtDate, NAV } from './common.js';
$('#nav').innerHTML = NAV; // static markup defined in common.js, no server text
const root = $('#app'), msg = el('p', 'hint'); msg.setAttribute('role', 'status');
const STATUS = { planned: 'Planned', placed: 'Order placed', shipped: 'Shipped', out_for_delivery: 'Out for delivery', delivered: 'Delivered', problem: 'Problem', cancelled: 'Cancelled' };
const CARRIERS = { '': 'Carrier', dhl: 'DHL', fedex: 'FedEx', ups: 'UPS', usps: 'USPS', royalmail: 'Royal Mail', indiapost: 'India Post', delhivery: 'Delhivery', bluedart: 'Blue Dart', aramex: 'Aramex', other: 'Other' };
const field = (name, label, attrs = {}) => { const l = el('label', 'fld'); l.append(el('span', null, label)); const i = el('input'); i.name = name; Object.assign(i, attrs); l.append(i); return l; };
const select = (name, opts, value) => { const s = el('select'); s.name = name; for (const [v, t] of Object.entries(opts)) { const o = el('option', null, t); o.value = v; s.append(o); } s.value = value || ''; return s; };

async function list() {
  root.replaceChildren(el('p', 'mute', 'Loading your orders'));
  let d; try { d = await api('orders'); } catch (e) { root.replaceChildren(el('p', 'err', e.message)); return; }
  root.replaceChildren();
  const add = el('details', 'addbox'); add.append(el('summary', 'go sm', 'Add an order'));
  const f = el('form', 'ordform');
  f.append(field('title', 'What did you buy?', { required: true, maxLength: 200 }), field('seller', 'Seller', { maxLength: 120 }), field('url', 'Product link (https://)', { type: 'url', maxLength: 1000 }), field('landed_total', 'Total paid (number)', { type: 'number', step: '0.01', min: '0' }), field('currency', 'Currency (e.g. INR)', { maxLength: 3 }), field('order_ref', 'Order number', { maxLength: 80 }));
  f.append(select('status', STATUS, 'placed'), el('button', 'go sm', 'Save order'));
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault(); const b = Object.fromEntries(new FormData(f)); for (const k of Object.keys(b)) if (b[k] === '') delete b[k];
    msg.textContent = 'Saving';
    try { await api('orders', { method: 'POST', body: b }); await list(); } catch (e) { msg.textContent = e.message; }
  });
  add.append(f); root.append(add, msg);
  if (!d.orders.length) { root.append(el('p', 'mute', 'No orders yet. When you buy something using a Landed result, add it here to track it.')); return; }
  const ul = el('div', 'orderlist');
  for (const o of d.orders) {
    const a = el('a', 'ordercard'); a.href = '/orders.html?id=' + encodeURIComponent(o.id);
    const t = el('div', 'plan-top'); t.append(el('strong', null, o.title), el('span', 'status ' + (o.status === 'delivered' ? 'active' : o.status === 'problem' ? 'expired' : 'expiring'), o.label));
    a.append(t, el('div', 'mute', [o.seller, o.landed_total != null ? fmtMoney(o.landed_total, o.currency) : null, fmtDate(o.created_at)].filter(Boolean).join(' · ')));
    ul.append(a);
  }
  root.append(ul);
}

async function detail(id) {
  let d; try { d = await api('orders?id=' + encodeURIComponent(id)); } catch (e) { root.replaceChildren(el('p', 'err', e.message)); return; }
  const o = d.order; root.replaceChildren();
  const back = el('a', 'go sm ghosty', 'All orders'); back.href = '/orders.html'; root.append(back);
  const card = el('div', 'plancard'); const top = el('div', 'plan-top'); top.append(el('h2', null, o.title), el('span', 'status expiring', o.label)); card.append(top);
  const rows = el('dl', 'rows'), row = (k, v, href) => { if (!v) return; const x = el('div'); const dd = el('dd'); if (href) { const a = el('a', null, v); a.href = href; a.rel = 'noopener noreferrer'; a.target = '_blank'; dd.append(a); } else dd.textContent = v; x.append(el('dt', null, k), dd); rows.append(x); };
  row('Seller', o.seller); row('Total paid', o.landed_total != null ? fmtMoney(o.landed_total, o.currency) : null); row('Order number', o.order_ref);
  row('Product page', o.url ? 'Open the listing' : null, o.url && /^https:\/\//.test(o.url) ? o.url : null);
  row('Tracking', o.tracking_no ? `${CARRIERS[o.carrier] || ''} ${o.tracking_no}`.trim() : null, o.trackUrl);
  card.append(rows);
  const tl = el('ol', 'timeline'); for (const e of d.events) { const li = el('li'); li.append(el('strong', null, e.label), el('span', 'mute', ' · ' + fmtDate(e.created_at)), ...(e.note ? [el('div', null, e.note)] : [])); tl.append(li); }
  card.append(el('h3', null, 'History'), tl);
  const f = el('form', 'ordform'); f.append(select('status', STATUS, o.status), select('carrier', CARRIERS, o.carrier), field('tracking_no', 'Tracking number', { value: o.tracking_no || '', maxLength: 40 }), field('note', 'Note (optional)', { maxLength: 300 }), el('button', 'go sm', 'Update'));
  f.addEventListener('submit', async (ev) => { ev.preventDefault(); const b = Object.fromEntries(new FormData(f)); msg.textContent = 'Saving'; try { await api('order?id=' + encodeURIComponent(id), { method: 'POST', body: b }); await detail(id); } catch (e) { msg.textContent = e.message; } });
  const del = el('button', 'go sm ghosty', 'Delete this order'); del.type = 'button';
  del.addEventListener('click', async () => { if (!confirm('Delete this order and its history?')) return; try { await api('order?id=' + encodeURIComponent(id), { method: 'DELETE' }); location.href = '/orders.html'; } catch (e) { msg.textContent = e.message; } });
  card.append(f, msg, del, el('p', 'hint', 'To see where the parcel really is, open the tracking link: it goes to the carrier\'s own page. Landed does not fetch carrier data.'));
  root.append(card);
}

if (!(await needSignIn(root))) { const id = new URLSearchParams(location.search).get('id'); if (id) await detail(id); else await list(); }
await getStatus();
