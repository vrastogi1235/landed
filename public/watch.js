import { $, el, NAV, fmtMoney, needSignIn } from './common.js';
import { postJSON } from './value-ui.js';
$('#nav').innerHTML = NAV;
$('#wReturnNote').textContent = 'No Indian retailer we checked refunds the difference when a price drops after you buy. If it drops while you can still return the item, the retailer\'s return policy is your only firm remedy, and only if the item is eligible.';

const list = $('#wList'), msg = (m) => { $('#wStatus').textContent = m; };

async function load() {
  try {
    const r = await postJSON('watch', null, { method: 'GET' });
    if (!r.watches.length) { list.replaceChildren(el('p', 'mute', `No watches yet. Free accounts can keep ${r.limits.free}; a pass allows ${r.limits.pass}.`)); return; }
    const ul = el('ul', 'vc-watches');
    for (const w of r.watches) {
      const what = w.paid ? `Paid ${fmtMoney(w.paid, 'INR')}, return by ${w.returnUntil}` : `Target ${fmtMoney(w.target, 'INR')}`;
      const li = el('li'); li.append(el('b', null, w.name), el('span', 'vc-note', what));
      ul.append(li);
    }
    list.replaceChildren(ul, el('p', 'hint', 'To stop a watch, use the stop link in any email about it.'));
  } catch (e) { list.replaceChildren(el('p', 'mute', e.message)); }
}

$('#wForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const go = $('#wGo'); go.disabled = true;
  try {
    await postJSON('watch', { name: $('#wName').value, target: $('#wTarget').value || undefined, paid: $('#wPaid').value || undefined, returnUntil: $('#wUntil').value || undefined, dest: 'IN', consent: $('#wConsent').checked });
    msg('Watch saved.'); e.target.reset(); load();
  } catch (err) { msg(err.message); } finally { go.disabled = false; }
});

if (!(await needSignIn($('#root')))) load();
