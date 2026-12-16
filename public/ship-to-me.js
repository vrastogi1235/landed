// Ship to me page. Every data string goes in with textContent; links are checked against the service's own domains.
import { $, el, NAV } from './common.js';
import { filterServices, deliveryNote, receivesText, customsText, OTHER_DEST, safeLink, countryName, TYPE_LABEL, ORIGINS, DESTS, REL, NOTICE, STEPS, PICK, SCAMS, DO, COSTS, EXAMPLE, EXAMPLE_NOTE, SAFETY_SOURCES, REPORT } from './ship-model.js';

$('#nav').innerHTML = NAV; // static constant from common.js, no data
$('#notice').textContent = NOTICE;
$('#report').textContent = REPORT;
$('#exampleNote').textContent = EXAMPLE_NOTE;
$('#otherDest').textContent = OTHER_DEST;

function ext(text, href, cls) {
  const a = el('a', cls, text); a.href = href; a.target = '_blank'; a.rel = REL;
  a.append(el('span', 'sr-only', ' (opens in a new tab)')); return a;
}
const list = (id, items) => $(id).replaceChildren(...items.map((t) => el('li', null, t)));

$('#steps').replaceChildren(...STEPS.map(([h, p]) => { const li = el('li'); li.append(el('b', null, h), el('span', null, p)); return li; }));
list('#pick', PICK); list('#scams', SCAMS); list('#do', DO); list('#costs', COSTS);
$('#example').replaceChildren(...EXAMPLE.flatMap(([k, v]) => [el('dt', null, k), el('dd', null, v)]));
$('#safeSources').replaceChildren(...SAFETY_SOURCES.map(([t, u]) => { const li = el('li'); li.append(ext(t, u)); return li; }));

const opt = (v, label) => { const o = el('option', null, label); o.value = v; return o; };
$('#origin').replaceChildren(...ORIGINS.map((c) => opt(c, c ? countryName(c) : 'Any country')));
$('#dest').replaceChildren(...DESTS.map((c) => opt(c, countryName(c))));
$('#dest').value = 'IN';

function row(dl, k, v) { if (!v) return; dl.append(el('dt', null, k)); const dd = el('dd'); if (typeof v === 'string') dd.textContent = v; else dd.append(v); dl.append(dd); }

function card(s, dest) {
  const c = el('article', 'stm-card'), h = el('h3', null, s.name);
  const tags = el('p', 'stm-tags');
  tags.append(el('span', 'pill', TYPE_LABEL[s.type]), el('span', 'pill', 'Checked ' + s.checkedOn));
  c.append(tags, h, el('p', 'stm-legal', s.legalName), el('p', null, s.summary));
  const dl = el('dl', 'stm-facts');
  row(dl, 'Receives parcels in', receivesText(s));
  row(dl, 'Delivers to', deliveryNote(s, dest));
  const price = el('span', null, s.pricing.model);
  const pu = safeLink(s.pricing.url, s.domains); if (pu) { price.append(' '); price.append(ext('Their price page', pu)); }
  row(dl, 'Pricing', price);
  row(dl, 'Insurance', s.insurance);
  row(dl, 'Customs and duty', customsText(s, dest));
  const pro = el('span', null, s.prohibited.note);
  const pr = safeLink(s.prohibited.url, s.domains); if (pr) { pro.append(' '); pro.append(ext('Their list', pr)); }
  row(dl, 'Prohibited items', pro);
  row(dl, 'Combine and repack', s.consolidation);
  if (s.pitfalls.length) { const ul = el('ul'); s.pitfalls.forEach((p) => ul.append(el('li', null, p))); row(dl, 'Watch out for', ul); }
  row(dl, 'Real website', s.verifyDomain);
  c.append(dl);
  const src = el('details', 'stm-srcs'); src.append(el('summary', null, 'Sources (' + s.sources.length + ')'));
  const ul = el('ul');
  for (const x of s.sources) { const u = safeLink(x.url, s.domains); if (!u) continue; const li = el('li', null, x.claim + ', read ' + x.readOn + (x.via ? ' (' + x.via + '). ' : '. ')); li.append(ext('Source', u)); ul.append(li); }
  src.append(ul); c.append(src);
  const site = safeLink(s.site, s.domains); if (site) c.append(ext('Open ' + s.domains[0], site, 'go sm stm-go'));
  return c;
}

let services = [];
function render() {
  const f = { origin: $('#origin').value, dest: $('#dest').value, type: $('#type').value };
  const rows = filterServices(services, f), box = $('#list');
  box.replaceChildren(...(rows.length ? rows.map((s) => card(s, f.dest)) : [el('p', 'mute', 'No checked service matches. Try "Any country" or both types.')]));
  box.setAttribute('aria-busy', 'false');
  $('#count').textContent = rows.length + (rows.length === 1 ? ' service' : ' services') + ', sorted by type and then name. Nobody pays to be listed or to be placed higher.';
}
$('#filters').addEventListener('change', render);
$('#filters').addEventListener('submit', (e) => e.preventDefault());

fetch('/api/forwarders').then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((d) => {
  services = Array.isArray(d.services) ? d.services : [];
  $('#rejected').replaceChildren(...(d.rejected || []).map((x) => el('li', null, x.name + ': ' + x.reason + ' Checked ' + x.checkedOn + '.')));
  render();
}).catch(() => {
  const box = $('#list'); box.setAttribute('aria-busy', 'false');
  box.replaceChildren(el('p', 'note', 'The directory could not be loaded right now. The steps and safety advice below still apply. Try again later.'));
});
