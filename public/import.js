import { $, el, NAV, fmtMoney } from './common.js';
$('#nav').innerHTML = NAV;
const root = $('#app');
const sel = (name, opts) => { const l = el('label', 'fld'); l.append(el('span', null, name[0].toUpperCase() + name.slice(1))); const s = el('select'); s.name = name; for (const [v, t] of opts) { const o = el('option', null, t); o.value = v; s.append(o); } l.append(s); return l; };
const num = (name, label, req) => { const l = el('label', 'fld'); l.append(el('span', null, label)); const i = el('input'); i.name = name; i.type = 'number'; i.step = '0.01'; i.min = '0'; i.required = !!req; l.append(i); return l; };
const f = el('form', 'ordform');
f.append(sel('origin', [['US', 'United States'], ['AE', 'Dubai / UAE'], ['CN', 'China'], ['GB', 'United Kingdom'], ['DE', 'Germany / EU']]), num('price', 'Item price', true), sel('currency', [['USD', 'USD'], ['AED', 'AED'], ['EUR', 'EUR'], ['GBP', 'GBP'], ['INR', 'INR']]), num('shipping', 'Shipping to India (0 if the seller does not say)'),
  sel('category', [['', 'Not sure'], ['phone', 'Smartphone'], ['laptop', 'Laptop or tablet'], ['audio', 'Audio'], ['watch', 'Watch'], ['camera', 'Camera'], ['console', 'Console'], ['tv', 'TV'], ['sneakers', 'Sneakers'], ['clothing', 'Clothing'], ['appliance', 'Appliance']]), num('indiaPrice', 'Price in India for the same item (INR, optional)'), el('button', 'go sm', 'Work out the cost'));
const out = el('div', 'plancard'); out.hidden = true;
root.append(f, out);
f.addEventListener('submit', async (ev) => {
  ev.preventDefault(); const b = Object.fromEntries(new FormData(f)); const india = Number(b.indiaPrice); delete b.indiaPrice; for (const k of Object.keys(b)) if (b[k] === '') delete b[k];
  out.hidden = false; out.replaceChildren(el('p', 'mute', 'Working it out'));
  try {
    const r = await fetch('/api/importcost', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }), q = await r.json();
    if (!r.ok) throw new Error(q.error || 'Something went wrong');
    out.replaceChildren(el('h2', null, `About ${fmtMoney(q.landed.total, 'INR')} landed in India`));
    const rows = el('dl', 'rows'); for (const l of q.landed.lines) { const d = el('div'); const dd = el('dd', null, fmtMoney(l.amount, 'INR')); d.append(el('dt', null, l.label), dd); rows.append(d); if (l.note) rows.append(el('p', 'hint', l.note)); } out.append(rows);
    out.append(el('p', null, `That is about ${q.extraPercent}% more than the item price once duty and tax are added.`));
    if (india > 0) { const diff = Math.round(india - q.landed.total); out.append(el('p', 'verdict', diff > 0 ? `Importing could save you about ${fmtMoney(diff, 'INR')} against the Indian price you entered. Weigh it against warranty and delivery risk.` : `Buying in India looks cheaper by about ${fmtMoney(-diff, 'INR')} once import costs are counted.`)); }
    out.append(el('h3', null, 'About this route'), el('p', null, q.origin.note), el('h3', null, 'How importing works'));
    const ol = el('ol'); for (const s of q.steps) ol.append(el('li', null, s)); out.append(ol);
    const be = el('div', 'plancard honest'); be.append(el('h3', null, 'Can Landed do this for me?'), el('p', null, q.weDoItNote)); out.append(be, el('p', 'hint', `${q.disclaimer} Exchange rates: ${q.ratesLive ? 'live' : 'sample'}, ${q.ratesDate}.`));
  } catch (e) { out.replaceChildren(el('p', 'err', e.message)); }
});
