import { $, el, api, needSignIn, NAV } from './common.js';
$('#nav').innerHTML = NAV;
const root = $('#app'), msg = el('p', 'hint'); msg.setAttribute('role', 'status');
const field = (name, label, attrs = {}) => { const l = el('label', 'fld'); l.append(el('span', null, label)); const i = el('input'); i.name = name; Object.assign(i, attrs); l.append(i); return l; };
async function load() {
  let d; try { d = await api('addresses'); } catch (e) { root.replaceChildren(el('p', 'err', e.message)); return; }
  root.replaceChildren();
  for (const a of d.addresses) {
    const c = el('div', 'plancard addr'); c.append(el('strong', null, a.label || 'Address'), el('div', null, [a.name, a.line1, a.line2, `${a.city}${a.region ? ', ' + a.region : ''} ${a.postal}`, a.country, a.phone].filter(Boolean).join('\n')));
    c.lastChild.style.whiteSpace = 'pre-line';
    const del = el('button', 'go sm ghosty', 'Delete'); del.type = 'button';
    del.addEventListener('click', async () => { try { await api('addresses?id=' + encodeURIComponent(a.id), { method: 'DELETE' }); await load(); } catch (e) { msg.textContent = e.message; } });
    c.append(del); root.append(c);
  }
  if (d.addresses.length >= 5) { root.append(el('p', 'mute', 'You have the five addresses allowed. Delete one to add another.')); return; }
  const f = el('form', 'ordform'); f.append(field('label', 'Label (Home, Work)', { maxLength: 40 }), field('name', 'Full name', { required: true, maxLength: 100 }), field('line1', 'Address line 1', { required: true, maxLength: 150 }), field('line2', 'Address line 2', { maxLength: 150 }), field('city', 'City', { required: true, maxLength: 80 }), field('region', 'State or region', { maxLength: 80 }), field('postal', 'Postcode', { required: true, maxLength: 20 }), field('country', 'Country code (IN, US, GB)', { required: true, maxLength: 2 }), field('phone', 'Phone (needed by most couriers)', { maxLength: 25 }), el('button', 'go sm', 'Save address'));
  f.addEventListener('submit', async (ev) => { ev.preventDefault(); const b = Object.fromEntries(new FormData(f)); for (const k of Object.keys(b)) if (b[k] === '') delete b[k]; msg.textContent = 'Saving'; try { await api('addresses', { method: 'POST', body: b }); await load(); } catch (e) { msg.textContent = e.message; } });
  root.append(el('h3', null, 'Add an address'), f, msg);
}
if (!(await needSignIn(root))) await load();
