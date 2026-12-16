// Partner program: applications, owner-only access, Sponsored isolation and labels, feed rows, outreach drafts and reply rules.
// FIXTURES: every company, email, token and URL here is MADE UP. No network: handlers are called directly with a fresh memory store.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { partnerHandlers, validateSubmission, saveSubmission, listQueue, validateSponsored, activeSponsored, rateCard, validateFeedRow, SPONSORED_LABEL, CATEGORIES } from '../lib/partners.js';
import { memoryStore } from '../lib/store.js';
import { adminOk } from '../lib/analytics.js';
import { meter } from '../lib/limits.js';
import { compareOffers } from '../lib/compare.js';
import { SAMPLE_RATES } from '../lib/fx.js';
import { renderSponsored, LABEL, REL } from '../public/sponsored.js';
import { merge, draft, classifyReply, toCsv, mailto, eml, blocked, STAGES } from '../public/outreach-model.js';

const TOKEN = 'fake-partner-admin-token-long';
const ENV = { ADMIN_TOKEN: TOKEN, APP_SECRET: 'fake-partner-secret', PARTNER_ALLOW_MEMORY: '1' };
const KIT = JSON.parse(readFileSync('data/outreach-templates.json', 'utf8'));

// Stand-ins with the same contract as lib/router.js: json(), bad(), body(), throttle(), and its catch that turns e.status into JSON.
function harness(store = memoryStore()) {
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  const bad = (m, status = 400) => Object.assign(new Error(m), { status });
  const body = async (req) => { try { const j = JSON.parse(await req.text()); if (j && typeof j === 'object' && !Array.isArray(j)) return j; } catch { /* fall through */ } throw bad('Send a JSON body'); };
  const throttle = async (req, env, name, max) => {
    const m = await meter(store, { id: name + ':' + (req.headers.get('x-forwarded-for') || 'x'), signedIn: false, limits: { anon: max, monthly: 1e9 }, kind: 'hit' });
    if (!m.ok) throw bad('Too many requests. Try again later.', 429);
  };
  const h = partnerHandlers({ json, bad, body, throttle, adminOk, getStore: () => store });
  const call = async (name, { method = 'GET', data, headers = {}, env = {}, path = '' } = {}) => {
    const u = new URL('http://localhost/api/' + name + path);
    const req = new Request(u, { method, headers, body: data === undefined ? undefined : typeof data === 'string' ? data : JSON.stringify(data) });
    let r;
    try { r = await h[name](req, { ...ENV, ...env }, u); } catch (e) { if (!Number.isInteger(e.status)) throw e; r = json({ error: e.message }, e.status); }
    const text = await r.text();
    return { status: r.status, text, j: text ? JSON.parse(text) : null };
  };
  return { call, store };
}
const GOOD = () => ({ company: 'Example Audio Ltd', contactName: 'Asha Example', email: 'partners@example-audio.test', website: 'https://example-audio.test', category: 'audio', tiers: ['feed'], agree: true });
let ip = 0;
const post = (hx, data, env, headers = {}) => hx.call('partners', { method: 'POST', data, env, headers: { 'x-forwarded-for': '203.0.113.' + (++ip % 250), ...headers } });
const admin = { authorization: 'Bearer ' + TOKEN };

// ---- validation
test('a complete application is accepted', () => { const v = validateSubmission(GOOD()); assert.equal(v.ok, true); assert.equal(v.value.email, 'partners@example-audio.test'); });
test('company is required', () => assert.equal(validateSubmission({ ...GOOD(), company: '' }).ok, false));
test('company over 100 characters is refused', () => assert.equal(validateSubmission({ ...GOOD(), company: 'x'.repeat(101) }).ok, false));
test('a bad email is refused', () => { for (const e of ['nope', 'a@b', 'a b@c.test', '<x>@y.test']) assert.equal(validateSubmission({ ...GOOD(), email: e }).ok, false, e); });
test('website must be https', () => { for (const w of ['http://x.test', 'javascript:alert(1)', 'ftp://x.test', 'https://user:pw@x.test']) assert.equal(validateSubmission({ ...GOOD(), website: w }).ok, false, w); });
test('feed link is optional but must be https when given', () => {
  assert.equal(validateSubmission({ ...GOOD(), feedUrl: '' }).ok, true);
  assert.equal(validateSubmission({ ...GOOD(), feedUrl: 'http://169.254.169.254/latest' }).ok, false);
  assert.equal(validateSubmission({ ...GOOD(), feedUrl: 'https://example-audio.test/feed.json' }).value.feedUrl, 'https://example-audio.test/feed.json');
});
test('category must be a known one', () => assert.equal(validateSubmission({ ...GOOD(), category: 'weapons' }).ok, false));
test('tiers must be chosen from the three options', () => {
  assert.equal(validateSubmission({ ...GOOD(), tiers: [] }).ok, false);
  assert.equal(validateSubmission({ ...GOOD(), tiers: ['rank_boost'] }).ok, false);
  assert.deepEqual(validateSubmission({ ...GOOD(), tiers: ['feed', 'feed', 'sponsored'] }).value.tiers, ['feed', 'sponsored']);
});
test('consent must be ticked', () => assert.equal(validateSubmission({ ...GOOD(), agree: 'yes' }).ok, false));
test('a non-object body is refused', () => { for (const b of [null, [], 'x', 3]) assert.equal(validateSubmission(b).ok, false); });
test('no personal data beyond the business contact is stored', () => {
  const v = validateSubmission({ ...GOOD(), phone: '+91 99999 00000', address: '1 Fake Road', pan: 'ABCDE1234F' });
  assert.deepEqual(Object.keys(v.value).sort(), ['category', 'company', 'contactName', 'email', 'tiers', 'website']);
});
test('control characters are stripped from text fields', () => assert.equal(validateSubmission({ ...GOOD(), company: 'Acme\r\nBcc: x@y.test' }).value.company, 'Acme  Bcc: x@y.test'));

// ---- no HTML injection through any field
test('angle brackets are refused in every text field', () => {
  for (const k of ['company', 'contactName', 'message']) assert.equal(validateSubmission({ ...GOOD(), [k]: 'Hi <script>alert(1)</script>' }).ok, false, k);
});
test('an injection attempt never reaches the owner queue', async () => {
  const hx = harness();
  const r = await post(hx, { ...GOOD(), company: '<img src=x onerror=alert(1)>' });
  assert.equal(r.status, 400);
  assert.equal((await hx.call('partnerqueue', { headers: admin })).j.items.length, 0);
});
test('the queue is served as JSON, never HTML', async () => {
  const hx = harness(); await post(hx, GOOD());
  const r = await hx.call('partnerqueue', { headers: admin });
  assert.ok(!/<[a-z]/i.test(r.text));
});

// ---- endpoint behaviour, storage, rate limit, owner-only access
test('POST stores an application and the owner can read it', async () => {
  const hx = harness();
  const r = await post(hx, GOOD());
  assert.equal(r.status, 200); assert.equal(r.j.ok, true);
  const q = await hx.call('partnerqueue', { headers: admin });
  assert.equal(q.j.items.length, 1); assert.equal(q.j.items[0].company, 'Example Audio Ltd'); assert.equal(q.j.items[0].status, 'new');
});
test('the stored key is a hash, not the email', async () => {
  const s = memoryStore(); const id = await saveSubmission(s, validateSubmission(GOOD()).value, { salt: 's' });
  assert.match(id, /^[0-9a-f]{16}$/); assert.ok(!id.includes('example'));
});
test('a resubmission replaces the earlier one', async () => {
  const hx = harness(); await post(hx, GOOD()); await post(hx, { ...GOOD(), message: 'second' });
  const q = await listQueue(hx.store); assert.equal(q.length, 1); assert.equal(q[0].message, 'second');
});
test('the queue refuses new entries when full', async () => {
  const s = memoryStore();
  for (let i = 0; i < 500; i++) { await s.sadd('p:idx', 'k' + i, 100); await s.set('p:sub:k' + i, JSON.stringify({ id: 'k' + i, receivedAt: '2026-12-01' }), 100); }
  await assert.rejects(saveSubmission(s, validateSubmission(GOOD()).value), (e) => e.status === 503);
});
test('the form is rate limited per client', async () => {
  const hx = harness(), h = { 'x-forwarded-for': '198.51.100.7' };
  const codes = [];
  for (let i = 0; i < 7; i++) codes.push((await hx.call('partners', { method: 'POST', data: { ...GOOD(), company: 'Co ' + i }, headers: h })).status);
  assert.deepEqual(codes, [200, 200, 200, 200, 200, 429, 429]);
});
test('the rate limit can be set by the owner', async () => {
  const hx = harness(), h = { 'x-forwarded-for': '198.51.100.8' };
  assert.equal((await hx.call('partners', { method: 'POST', data: GOOD(), headers: h, env: { PARTNER_DAILY_MAX: '1' } })).status, 200);
  assert.equal((await hx.call('partners', { method: 'POST', data: GOOD(), headers: h, env: { PARTNER_DAILY_MAX: '1' } })).status, 429);
});
test('a filled honeypot is quietly dropped', async () => {
  const hx = harness(); const r = await post(hx, { ...GOOD(), hp: 'bot' });
  assert.equal(r.status, 200); assert.equal((await listQueue(hx.store)).length, 0);
});
test('a memory store refuses applications in production instead of losing them', async () => {
  const hx = harness(); const r = await post(hx, GOOD(), { PARTNER_ALLOW_MEMORY: '', CONTACT_EMAIL: 'hello@landed.test' });
  assert.equal(r.status, 503); assert.match(r.j.error, /hello@landed\.test/);
});
test('a bad JSON body is refused', async () => assert.equal((await post(harness(), '{nope')).status, 400));
test('other methods are refused', async () => assert.equal((await harness().call('partners', { method: 'DELETE' })).status, 405));
test('expired or deleted ids do not fill the queue for ever', async () => {
  const s = memoryStore();
  for (let i = 0; i < 500; i++) await s.sadd('p:idx', 'k' + i, 100); // index entries whose applications are gone
  assert.match(await saveSubmission(s, validateSubmission(GOOD()).value), /^[0-9a-f]{16}$/);
});
test('the owner can delete an application, and nobody else can', async () => {
  const hx = harness(); await post(hx, GOOD());
  const id = (await hx.call('partnerqueue', { headers: admin })).j.items[0].id;
  assert.equal((await hx.call('partnerqueue', { method: 'DELETE', path: '?id=' + id })).status, 404);
  assert.equal((await hx.call('partnerqueue', { method: 'DELETE', path: '?id=../x', headers: admin })).status, 400);
  assert.equal((await hx.call('partnerqueue', { method: 'DELETE', path: '?id=' + id, headers: admin })).status, 200);
  assert.equal((await hx.call('partnerqueue', { headers: admin })).j.items.length, 0);
});
test('the queue is owner only: no token, wrong token and short token all get 404', async () => {
  const hx = harness();
  assert.equal((await hx.call('partnerqueue')).status, 404);
  assert.equal((await hx.call('partnerqueue', { headers: { authorization: 'Bearer wrong-token-wrong-token-xx' } })).status, 404);
  assert.equal((await hx.call('partnerqueue', { headers: { authorization: 'Bearer short' }, env: { ADMIN_TOKEN: 'short' } })).status, 404);
});
test('outreach templates are owner only', async () => {
  const hx = harness();
  assert.equal((await hx.call('outreachtemplates')).status, 404);
  const r = await hx.call('outreachtemplates', { headers: admin });
  assert.equal(r.status, 200); assert.ok(r.j.templates.first_touch);
});

// ---- rate card: placeholders, never invented numbers, badge never sold
test('the rate card shows "Rates on request" until the owner sets prices', () => {
  for (const t of rateCard({}).filter((t) => t.paid)) assert.equal(t.price, 'Rates on request');
});
test('owner prices come from env, and the Verified badge is never priced', () => {
  const c = rateCard({ PARTNER_RATES: JSON.stringify({ sponsored: 'INR 4,000 a month', verified: 'INR 99,999' }) });
  assert.equal(c.find((t) => t.id === 'sponsored').price, 'INR 4,000 a month');
  assert.match(c.find((t) => t.id === 'verified').price, /never sold/);
});
test('bad or HTML rate config falls back safely', () => {
  assert.equal(rateCard({ PARTNER_RATES: '{bad' }).find((t) => t.id === 'feed').price, 'Rates on request');
  assert.equal(rateCard({ PARTNER_RATES: '{"feed":"<b>x</b>"}' }).find((t) => t.id === 'feed').price, 'Rates on request');
});
test('the public partner info carries no audience or traffic numbers', async () => {
  const r = await harness().call('partners');
  assert.equal(r.status, 200);
  assert.ok(!/visitors|users|traffic|monthly active|impressions|pageviews/i.test(r.text));
});

// ---- Sponsored: validator, isolation from ranking, labels always present
const SP = (o = {}) => ({ id: 'acme-1', advertiser: 'Acme Phones', title: 'The Acme X2 is here', url: 'https://acme.test/x2', category: 'phone', start: '2026-12-01', end: '2026-12-31', ...o });
test('a valid sponsored item passes and gets the fixed label and rel', () => {
  const { items, errors } = validateSponsored({ items: [SP({ label: 'Top pick', rel: 'follow' })] });
  assert.equal(errors.length, 0); assert.equal(items[0].label, 'Sponsored'); assert.equal(items[0].rel, 'sponsored nofollow noopener'); assert.equal(items[0].sponsored, true);
});
test('sponsored copy cannot claim cheapest, best, #1 or winner', () => {
  for (const title of ['Cheapest Acme X2', 'Best price on X2', 'The #1 phone', 'Lowest price anywhere', 'Top rated phone', 'Guaranteed lowest', 'Our winner'])
    assert.equal(validateSponsored({ items: [SP({ title })] }).items.length, 0, title);
  assert.equal(validateSponsored({ items: [SP({ blurb: 'cheapest in India' })] }).items.length, 0);
});
test('sponsored urls must be https and dates sane', () => {
  for (const o of [{ url: 'http://acme.test' }, { url: 'javascript:alert(1)' }, { start: '2026-12-31', end: '2026-12-01' }, { start: 'soon' }, { category: 'nope' }, { id: 'BAD ID' }])
    assert.equal(validateSponsored({ items: [SP(o)] }).items.length, 0, JSON.stringify(o));
});
test('repeated sponsored ids are dropped', () => assert.equal(validateSponsored({ items: [SP(), SP()] }).items.length, 1));
test('only live, matching sponsored items are shown, at most two', () => {
  const data = { items: [SP(), SP({ id: 'b-2' }), SP({ id: 'c-3' }), SP({ id: 'old', end: '2026-11-30', start: '2026-11-01' }), SP({ id: 'tv-1', category: 'tv' })] };
  const now = Date.parse('2026-12-16T10:00:00Z');
  const got = activeSponsored('phone', { data, now });
  assert.equal(got.length, 2); assert.ok(got.every((s) => s.category === 'phone' && s.id !== 'old'));
});
test('the shipped sponsored file is valid and empty by default', () => {
  const d = JSON.parse(readFileSync('data/sponsored.json', 'utf8'));
  assert.deepEqual(validateSponsored(d).errors, []); assert.equal(d.items.length, 0);
});
test('the sponsored endpoint always names the label and refuses unknown categories', async () => {
  const hx = harness();
  const r = await hx.call('sponsored', { path: '?category=phone' });
  assert.equal(r.j.label, 'Sponsored'); assert.match(r.j.note, /Not part of the ranking/);
  assert.equal((await hx.call('sponsored', { path: '?category=<x>' })).status, 400);
});
test('ranking code never imports the partner or sponsored modules', () => {
  for (const f of ['lib/compare.js', 'lib/trust.js', 'lib/landed.js', 'lib/affiliate.js', 'public/results-model.js'])
    assert.ok(!/partners|sponsored/i.test(readFileSync(f, 'utf8').split('\n').filter((l) => /^\s*import\b/.test(l)).join('\n')), f);
});
test('sponsored items never appear in ranked output', () => {
  const sp = activeSponsored('phone', { data: { items: [SP()] }, now: Date.parse('2026-12-16') });
  const offers = [feedRow({ price: 50000 }), feedRow({ price: 52000, url: 'https://shop-b.test/p' })].map((r, i) => validateFeedRow(r, i).offer);
  const out = compareOffers(offers, 'IN', SAMPLE_RATES.rates);
  const s = JSON.stringify(out);
  assert.equal(sp.length, 1); assert.ok(!s.includes('acme.test') && !/sponsored/i.test(s));
  assert.ok(sp.every((x) => validateFeedRow(x).ok === false)); // a sponsored item cannot pass as an offer
});

// ---- render helper: label always present, rel always set, nothing injected
function fakeDoc() {
  const node = (tag) => ({ tag, attrs: {}, children: [], className: '', textContent: '', setAttribute(k, v) { this.attrs[k] = String(v); }, append(...c) { this.children.push(...c); } });
  return { createElement: node };
}
const walk = (n, f) => { f(n); for (const c of n.children || []) if (typeof c === 'object') walk(c, f); };
test('every rendered card shows the Sponsored label and a sponsored nofollow link', () => {
  const box = renderSponsored(fakeDoc(), [SP(), SP({ id: 'b', title: 'Other' })]);
  const labels = [], links = []; walk(box, (n) => { if (n.tag === 'b') labels.push(n.textContent); if (n.tag === 'a') links.push(n); });
  assert.deepEqual(labels, [LABEL, LABEL]); assert.equal(box.attrs['aria-label'], 'Sponsored');
  for (const a of links) { assert.equal(a.attrs.rel, REL); assert.match(a.attrs.rel, /sponsored/); assert.match(a.attrs.rel, /nofollow/); }
});
test('the render helper ignores a label in the data and drops non-https links', () => {
  const box = renderSponsored(fakeDoc(), [SP({ label: 'Best deal' }), SP({ url: 'javascript:alert(1)' })]);
  let cards = 0; walk(box, (n) => { if (n.tag === 'b') { cards++; assert.equal(n.textContent, 'Sponsored'); } });
  assert.equal(cards, 1);
  assert.equal(renderSponsored(fakeDoc(), []), null);
});
test('the render helper uses text only, so markup in data stays text', () => {
  const box = renderSponsored(fakeDoc(), [SP({ title: '<img src=x onerror=alert(1)>' })]);
  let a; walk(box, (n) => { if (n.tag === 'a') a = n; });
  assert.equal(a.textContent, '<img src=x onerror=alert(1)>'); // set as textContent, which the browser never parses as HTML
  const src = readFileSync('public/sponsored.js', 'utf8') + readFileSync('public/partners.js', 'utf8') + readFileSync('public/outreach.js', 'utf8');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(src));
});

// ---- price feed rows: source feed, ranked purely by landed price and trust
function feedRow(o = {}) { return { title: 'Acme X2 256GB', url: 'https://shop-a.test/p', price: 50000, currency: 'INR', country: 'IN', shipping: 0, stock: 'in_stock', sellerType: 'brand_official', returnDays: 30, warrantyValidInDest: true, shipsToDest: true, updatedAt: '2026-12-15T00:00:00Z', ...o }; }
test('a feed row becomes an offer with source feed', () => { const r = validateFeedRow(feedRow()); assert.equal(r.ok, true); assert.equal(r.offer.source, 'feed'); });
test('feed rows are checked field by field', () => {
  for (const o of [{ url: 'http://x.test' }, { price: 0 }, { currency: 'BTC' }, { country: 'ZZ' }, { stock: 'maybe' }, { updatedAt: 'yesterday' }, { title: '<b>x</b>' }, { returnDays: 1.5 }])
    assert.equal(validateFeedRow(feedRow(o)).ok, false, JSON.stringify(o));
});
test('a paid feed with boost or rank fields does not move up the ranking', () => {
  const paid = validateFeedRow(feedRow({ price: 55000, url: 'https://paid-partner.test/p', rank: 1, boost: 999, priority: 'top', sponsored: true, partner: true }), 0).offer;
  const plain = validateFeedRow(feedRow({ price: 50000, url: 'https://plain-shop.test/p' }), 1).offer;
  assert.ok(!('rank' in paid || 'boost' in paid || 'priority' in paid || 'sponsored' in paid));
  const out = compareOffers([paid, plain], 'IN', SAMPLE_RATES.rates);
  assert.equal(out.winner.offer.url, 'https://plain-shop.test/p');
});
test('ranking of feed offers is identical whatever order they arrive in', () => {
  const offers = [52000, 50000, 51000].map((p, i) => validateFeedRow(feedRow({ price: p, url: `https://s${i}.test/p` }), i).offer);
  const a = compareOffers(offers, 'IN', SAMPLE_RATES.rates), b = compareOffers([...offers].reverse(), 'IN', SAMPLE_RATES.rates);
  assert.deepEqual([a.winner, ...a.others].map((r) => r.offer.url), [b.winner, ...b.others].map((r) => r.offer.url));
});

// ---- template merge safety
test('merge fills known fields', () => assert.equal(merge('Hi {{brand}}', { brand: 'Acme' }).text, 'Hi Acme'));
test('a value containing {{field}} is never expanded again', () => {
  const r = merge('Hi {{brand}}, {{ownerName}}', { brand: '{{ownerName}}', ownerName: 'Vansh' });
  assert.equal(r.text, 'Hi {{ownerName}}, Vansh');
});
test('empty and unknown fields show as [name] and are listed', () => {
  const r = merge('{{brand}} {{postalAddress}} {{secret}}', { brand: 'Acme', postalAddress: '' }, ['brand', 'postalAddress']);
  assert.equal(r.text, 'Acme [postalAddress] [secret]'); assert.deepEqual(r.missing.sort(), ['postalAddress', 'secret']);
});
test('fields from the prototype are never read', () => assert.equal(merge('{{constructor}}{{toString}}', {}).text, '[constructor][toString]'));
test('line breaks in a value cannot add lines or headers', () => assert.equal(merge('Subject: {{brand}}', { brand: 'Acme\r\nBcc: all@x.test' }).text, 'Subject: Acme Bcc: all@x.test'));
test('every outreach draft has the compliance footer with an opt-out line', () => {
  for (const k of Object.keys(KIT.templates).filter((k) => KIT.templates[k].footer)) {
    const d = draft(KIT, k, { brand: 'Acme', sourceUrl: 'https://acme.test/partners', ownerName: 'O', ownerEmail: 'o@landed.test', postalAddress: '1 Test St', siteUrl: 'https://landed.test' });
    assert.ok(d.ok, k); assert.ok(d.body.includes('mailto:o@landed.test?subject=Unsubscribe'), k); assert.match(d.body, /1 Test St/, k); assert.match(d.body, /acme\.test\/partners/, k);
  }
});
test('no template promises ranking, and the six templates exist', () => {
  assert.deepEqual(Object.keys(KIT.templates).sort(), ['first_touch', 'follow_up', 'optout_ack', 'polite_decline', 'reply_interest', 'reply_price']);
  for (const t of Object.values(KIT.templates)) assert.ok(!/\b(rank you|top spot guaranteed|guarantee[d]? (placement|ranking)|appear first)\b/i.test(t.body));
});
test('a draft is refused for a brand on the do-not-contact list', () => {
  const f = { brand: 'Acme', email: 'Partners@Acme.test', sourceUrl: 'https://acme.test/p' };
  assert.equal(draft(KIT, 'first_touch', f, ['acme']).ok, false);
  assert.equal(draft(KIT, 'first_touch', f, ['acme.test']).ok, false);
  assert.equal(draft(KIT, 'first_touch', f, ['partners@acme.test']).ok, false);
  assert.equal(draft(KIT, 'optout_ack', f, ['acme']).ok, true); // the confirmation itself is still allowed
  assert.equal(blocked(['other'], f), false);
});
test('an unknown template is refused', () => assert.equal(draft(KIT, 'buy_ranking', {}).ok, false));

// ---- reply classification
const kind = (t) => classifyReply(t).kind;
test('unsubscribe wins over everything', () => { for (const t of ['Please unsubscribe us', 'Not interested, please remove me', 'Stop emailing me about pricing', 'opt-out']) assert.equal(kind(t), 'unsubscribe', t); });
test('"not interested" is never read as interested', () => { for (const t of ['Not interested.', 'No thanks', 'We will pass for now', 'Not a fit for us']) assert.equal(kind(t), 'not_interested', t); });
test('price questions are spotted', () => { for (const t of ['What is your pricing?', 'Can you share a rate card', 'How much does it cost?', 'Send a media kit']) assert.equal(kind(t), 'wants_price', t); });
test('requests for paid ranking get the polite decline', () => {
  for (const t of ['Can we pay to rank first?', 'We want the top spot', 'How much to appear first?', 'We want to be #1']) { assert.equal(kind(t), 'wants_ranking', t); assert.equal(classifyReply(t).next, 'polite_decline'); }
});
test('interest is spotted and suggests the next-steps reply', () => { const c = classifyReply('Sounds good, tell me more'); assert.equal(c.kind, 'interested'); assert.equal(c.next, 'reply_interest'); });
test('unclear replies suggest nothing automatically', () => { const c = classifyReply('Who is this?'); assert.equal(c.kind, 'unclear'); assert.equal(c.next, null); });
test('every suggested stage is a real pipeline stage', () => { for (const t of ['unsubscribe', 'no thanks', 'top spot', 'price', 'interested', '?']) assert.ok(STAGES.includes(classifyReply(t).stage)); });

// ---- export helpers
test('CSV cells are quoted and formulas defused', () => {
  const csv = toCsv([{ brand: '=HYPERLINK("http://x")', email: 'a@b.test', notes: 'say "hi"\nthere', stage: 'sent' }]);
  assert.match(csv, /"'=HYPERLINK\(""http:\/\/x""\)"/); assert.match(csv, /"say ""hi"" there"/); assert.equal(csv.split('\r\n').length, 2);
});
test('mailto links cannot smuggle headers', () => {
  const m = mailto('a@b.test?bcc=all@x.test', 'Hi\r\nBcc: x@y.test', 'body');
  assert.ok(m.startsWith('mailto:?subject=')); assert.ok(!/[\r\n]/.test(m));
  assert.ok(mailto('partners@acme.test', 'Hi', 'a b').startsWith('mailto:partners@acme.test?subject=Hi&body=a%20b'));
});
test('.eml drafts are unsent and keep the subject on one line', () => {
  const e = eml('partners@acme.test', 'Hello\r\nBcc: x@y.test', 'Line 1\nLine 2');
  const head = e.split('\r\n\r\n')[0].split('\r\n');
  assert.ok(head.includes('X-Unsent: 1')); assert.ok(!head.some((l) => /^bcc:/i.test(l))); assert.equal(head[0], 'To: partners@acme.test');
});

// ---- pages: CSP-safe, owner page hidden from search, labels and rules visible, no em dashes
test('new pages have no inline scripts or handlers', () => {
  for (const f of ['partners', 'outreach']) { const html = readFileSync(`public/${f}.html`, 'utf8'); assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(html), f); assert.ok(!/\son\w+\s*=/.test(html), f); }
});
test('the outreach page is noindex and says nothing is sent', () => {
  const html = readFileSync('public/outreach.html', 'utf8');
  assert.match(html, /noindex,nofollow/); assert.match(html, /Nothing is sent from this page/); assert.match(html, /localStorage/);
});
test('the partners page states the ranking rule, the Sponsored label and the affiliate disclosure', () => {
  const html = readFileSync('public/partners.html', 'utf8');
  assert.match(html, /Nobody can pay to rank higher/); assert.match(html, /Sponsored/); assert.match(html, /rel="sponsored nofollow"/);
  assert.match(html, /As an Amazon Associate we earn from qualifying purchases/); assert.ok(!/<input[^>]*value="verified"[^>]*>[^<]*(buy|purchase|paid)/i.test(html));
});
test('no em dashes in any partner program file', () => {
  for (const f of ['lib/partners.js', 'public/partners.html', 'public/partners.js', 'public/outreach.html', 'public/outreach.js', 'public/outreach-model.js', 'public/sponsored.js', 'data/sponsored.json', 'data/rate-card.json', 'data/outreach-templates.json', 'docs/PARTNER-PROGRAM.md', 'test/partners.test.js'])
    assert.ok(!readFileSync(f, 'utf8').includes(String.fromCharCode(0x2014)), f);
});
test('every category in the form is one the server accepts', () => {
  const html = readFileSync('public/partners.html', 'utf8');
  const vals = [...html.matchAll(/<option value="([a-z]+)">/g)].map((m) => m[1]);
  assert.deepEqual(vals.sort(), [...CATEGORIES].sort());
});
test('the label constant is the plain word Sponsored', () => { assert.equal(SPONSORED_LABEL, 'Sponsored'); assert.equal(LABEL, 'Sponsored'); });
