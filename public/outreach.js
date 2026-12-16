// Owner outreach workspace. Drafts only: nothing here sends email or calls an AI service.
// The pipeline, settings and do-not-contact list live in this browser's localStorage. Built with textContent only.
import { STAGES, draft, classifyReply, toCsv, mailto, eml, blocked, norm } from './outreach-model.js';

const $ = (s) => document.querySelector(s);
const K = { pipe: 'landed.outreach.pipeline', set: 'landed.outreach.settings', dnc: 'landed.outreach.dnc' };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const DAILY_DRAFTS = 20; // keep outreach small and personal
let kit = null, current = null;

const settings = () => ({ siteUrl: location.origin, ...load(K.set, {}) });
const dncList = () => load(K.dnc, []);
const pipeline = () => load(K.pipe, []);

$('#tf').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await fetch('/api/outreachtemplates', { headers: { authorization: 'Bearer ' + $('#t').value } }).catch(() => null);
  if (!r || !r.ok) { $('#tmsg').textContent = r && r.status === 404 ? 'Wrong token, or ADMIN_TOKEN is not set.' : 'Could not load templates.'; return; }
  kit = await r.json();
  $('#tpl').replaceChildren(...Object.entries(kit.templates).map(([k, t]) => Object.assign(document.createElement('option'), { value: k, textContent: t.name })));
  const s = settings(); for (const n of ['ownerName', 'ownerEmail', 'siteUrl', 'postalAddress']) $('#sf').elements[n].value = s[n] || '';
  $('#dnc').value = dncList().join('\n');
  $('#tmsg').textContent = ''; $('#ws').hidden = false; renderPipe();
});

$('#sf').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.elements; save(K.set, { ownerName: f.ownerName.value.trim(), ownerEmail: f.ownerEmail.value.trim(), siteUrl: f.siteUrl.value.trim(), postalAddress: f.postalAddress.value.trim() });
});

$('#nf').addEventListener('submit', (e) => { e.preventDefault(); save(K.dnc, [...new Set($('#dnc').value.split('\n').map((s) => s.trim()).filter(Boolean))]); });

function make(tplKey) {
  const f = $('#df').elements, msg = $('#dmsg');
  const fields = { brand: f.brand.value.trim(), email: f.email.value.trim(), sourceUrl: f.sourceUrl.value.trim(), category: f.category.value.trim(), ...(f.contactName.value.trim() ? { contactName: f.contactName.value.trim() } : {}) };
  if (!/^https:\/\//.test(fields.sourceUrl)) { msg.textContent = 'Paste the https page where the brand publishes this contact.'; return; }
  const today = new Date().toISOString().slice(0, 10);
  if (tplKey === 'first_touch' && pipeline().filter((p) => p.createdAt?.startsWith(today)).length >= DAILY_DRAFTS) { msg.textContent = `You have made ${DAILY_DRAFTS} new drafts today. Keep outreach small: continue tomorrow.`; return; }
  const s = settings();
  const d = draft(kit, tplKey, { ...fields, ownerName: s.ownerName, ownerEmail: s.ownerEmail, siteUrl: s.siteUrl, postalAddress: s.postalAddress, rateSponsored: kit.rates?.sponsored, rateFeed: kit.rates?.feed }, dncList());
  if (!d.ok) { msg.textContent = d.error; $('#out').hidden = true; return; }
  current = fields;
  $('#subj').value = d.subject; $('#bodyTxt').value = d.body; $('#out').hidden = false;
  msg.textContent = d.missing.length ? 'Fill these before sending (shown in [brackets]): ' + d.missing.join(', ') : 'Draft ready. Read it, edit it, then send it yourself.';
  updateMail();
}
const updateMail = () => { $('#mail').href = mailto(current?.email, $('#subj').value, $('#bodyTxt').value); };
$('#df').addEventListener('submit', (e) => { e.preventDefault(); make($('#tpl').value); });
$('#subj').addEventListener('input', updateMail); $('#bodyTxt').addEventListener('input', updateMail);
$('#copy').addEventListener('click', () => navigator.clipboard.writeText('Subject: ' + $('#subj').value + '\n\n' + $('#bodyTxt').value).then(() => { $('#dmsg').textContent = 'Copied.'; }));
$('#dl').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([eml(current?.email, $('#subj').value, $('#bodyTxt').value)], { type: 'message/rfc822' }));
  a.download = 'landed-draft-' + norm(current?.brand || 'brand').replace(/[^a-z0-9]+/g, '-') + '.eml'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#track').addEventListener('click', () => {
  if (!current) return;
  const rows = pipeline(), now = new Date().toISOString(), i = rows.findIndex((r) => norm(r.brand) === norm(current.brand));
  if (i >= 0) rows[i].updatedAt = now; else rows.push({ ...current, stage: 'drafted', notes: '', createdAt: now, updatedAt: now });
  save(K.pipe, rows); renderPipe();
});

$('#rf').addEventListener('submit', (e) => {
  e.preventDefault();
  const c = classifyReply($('#reply').value), msg = $('#rmsg');
  const words = { unsubscribe: 'They asked to stop. Added to your do-not-contact list.', not_interested: 'Not interested. Marked lost. Do not follow up.', wants_ranking: 'They want paid ranking. Suggested: the polite decline.', wants_price: 'They asked about price. Suggested: the price reply.', interested: 'Interested. Suggested: the next-steps reply.', unclear: 'Could not tell. Read it and pick a template yourself.' };
  const rows = pipeline(), row = rows[Number($('#who').value)];
  if (!row) { msg.textContent = 'Pick which brand replied first. Add the brand to the pipeline if it is not listed.'; return; }
  msg.textContent = row.brand + ': ' + words[c.kind];
  row.stage = c.stage; row.updatedAt = new Date().toISOString(); save(K.pipe, rows);
  if (c.kind === 'unsubscribe') addDnc(row);
  renderPipe();
  if (c.next) { // load that brand into the draft form, so the suggested reply goes to the brand that wrote
    const f = $('#df').elements;
    for (const k of ['brand', 'email', 'sourceUrl', 'category', 'contactName']) f[k].value = row[k] || '';
    $('#tpl').value = c.next; make(c.next);
  }
});

// Opt-outs block the brand name, its email and its email domain.
function addDnc(r) {
  const d = new Set(dncList());
  for (const v of [r.brand, r.email, (r.email || '').split('@')[1]]) if (v) d.add(v);
  save(K.dnc, [...d]); $('#dnc').value = [...d].join('\n');
}

function renderPipe() {
  const rows = pipeline(), box = $('#pipe');
  $('#who').replaceChildren(Object.assign(document.createElement('option'), { value: '', textContent: 'Choose the brand' }), ...rows.map((r, i) => Object.assign(document.createElement('option'), { value: String(i), textContent: r.brand })));
  if (!rows.length) { box.textContent = 'No brands yet.'; return; }
  const t = document.createElement('table'), head = t.insertRow();
  for (const h of ['Brand', 'Contact', 'Found at', 'Stage', 'Updated', '']) head.append(Object.assign(document.createElement('th'), { textContent: h }));
  rows.forEach((r, i) => {
    const tr = t.insertRow();
    tr.insertCell().textContent = r.brand; tr.insertCell().textContent = r.email || '';
    tr.insertCell().textContent = r.sourceUrl || '';
    const sel = document.createElement('select');
    sel.append(...STAGES.map((s) => Object.assign(document.createElement('option'), { value: s, textContent: s, selected: s === r.stage })));
    sel.addEventListener('change', () => { const all = pipeline(); all[i].stage = sel.value; all[i].updatedAt = new Date().toISOString(); save(K.pipe, all);
      if (sel.value === 'do-not-contact') addDnc(r); renderPipe(); });
    tr.insertCell().append(sel); tr.insertCell().textContent = (r.updatedAt || '').slice(0, 10);
    const del = Object.assign(document.createElement('button'), { type: 'button', className: 'ghost', textContent: 'Remove' });
    del.addEventListener('click', () => { const all = pipeline(); all.splice(i, 1); save(K.pipe, all); renderPipe(); });
    tr.insertCell().append(del);
    if (blocked(dncList(), r) && r.stage !== 'do-not-contact') tr.insertCell().textContent = 'On do-not-contact list';
  });
  box.replaceChildren(t);
}

$('#csv').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([toCsv(pipeline())], { type: 'text/csv' }));
  a.download = 'landed-outreach.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
