// Partners page: loads the rate card and any live Sponsored slots, and sends the application form.
// textContent and createElement only. Sponsored cards come from sponsored.js, in their own box, never in results.
import { renderSponsored } from './sponsored.js';

const $ = (s) => document.querySelector(s);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };

fetch('/api/partners').then((r) => (r.ok ? r.json() : null)).then((j) => {
  if (!j?.tiers) return;
  const box = $('#tiers'); box.replaceChildren();
  for (const t of j.tiers) box.append(el('h3', t.name), el('p', t.what), el('p', 'Never: ' + t.never, 'note'), el('p', 'Price: ' + t.price, 'mute'));
}).catch(() => {});

fetch('/api/sponsored').then((r) => (r.ok ? r.json() : null)).then((j) => {
  const box = renderSponsored(document, j?.items);
  if (box) $('#sponsoredDemo').replaceChildren(box);
}).catch(() => {});

$('#pf').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, msg = $('#pfMsg'), btn = f.querySelector('button[type=submit]');
  const v = (n) => f.elements[n].value.trim();
  const data = { company: v('company'), contactName: v('contactName'), email: v('email'), website: v('website'), category: v('category'), feedUrl: v('feedUrl'), message: v('message'), hp: v('hp'),
    tiers: [...f.querySelectorAll('input[name=tiers]:checked')].map((c) => c.value), agree: f.elements.agree.checked };
  btn.disabled = true; msg.textContent = 'Sending';
  try {
    const r = await fetch('/api/partners', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    const j = await r.json().catch(() => ({}));
    msg.textContent = r.ok ? j.message || 'Thanks. We will reply by email.' : j.error || 'Could not send. Try again later.';
    if (r.ok) f.reset();
  } catch { msg.textContent = 'Could not send. Check your connection and try again.'; } finally { btn.disabled = false; }
});
