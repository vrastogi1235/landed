import { $, el, NAV } from './common.js';
import { postJSON, extLink, focusOut } from './value-ui.js';
$('#nav').innerHTML = NAV;

const form = $('#scForm'), out = $('#scOut'), go = $('#scGo'), say = (m) => { $('#scStatus').textContent = m; };
const LEVEL = { red: 'Red flag', amber: 'Warning', info: 'Note', good: 'Good sign' };
const ICON = { red: '!', amber: '?', info: 'i', good: '✓' };

function render(r) {
  const card = el('div', 'vc-card vc-' + r.verdict);
  const h = el('h2', null, r.headline); h.id = 'scHead';
  const what = r.input.domain ? `Checked: ${r.input.domain}` : `Checked the name: ${r.input.name}`;
  card.append(el('p', 'kicker dark', what), h);
  const ul = el('ul', 'vc-sigs');
  for (const s of r.signals) {
    const li = el('li', 'vc-sig vc-' + s.level);
    const badge = el('span', 'vc-badge', ICON[s.level]); badge.setAttribute('aria-hidden', 'true');
    li.append(badge, el('span', 'sr-only', LEVEL[s.level] + ': '), el('span', null, s.text));
    ul.append(li);
  }
  card.append(ul, el('p', 'vc-cannot', r.cannotProve));
  const help = el('div', 'vc-help');
  help.append(el('h3', null, 'If something already went wrong'));
  const hl = el('ul');
  for (const x of r.help) { const li = el('li'); li.append(extLink(x.label, x.href)); hl.append(li); }
  help.append(hl, el('p', 'hint', `Official numbers read on ${r.helpRead}.`));
  out.replaceChildren(card, help);
  focusOut(out, h);
  say(r.headline);
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#scIn').value.trim(); if (!input) return;
  go.disabled = true; go.textContent = 'Checking'; out.hidden = false; out.replaceChildren(el('p', 'mute', 'Checking the address and asking the domain registry...')); say('Checking');
  try {
    render(await postJSON('shopcheck', { input, price: $('#scPrice').value || undefined, typicalPrice: $('#scTypical').value || undefined, product: $('#scProduct').value || undefined }));
  } catch (err) {
    out.replaceChildren(el('p', 'vc-err', err.message || 'Something went wrong. Try again.')); say(err.message || 'Error');
  } finally { go.disabled = false; go.textContent = 'Check shop'; }
});

const q = new URLSearchParams(location.search).get('u');
if (q) { $('#scIn').value = q.slice(0, 500); form.requestSubmit(); }
