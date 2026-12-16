import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryStore } from '../lib/store.js';
import { recordPoint } from '../lib/pricehist.js';
import { cleanWatch, addWatch, listWatches, stopWatch, evaluate, alertText, dueAlerts, markSent, unsubToken, tokenOk, userKey, productKeyOf, watchHandlers, LIMITS, RETURN_NOTE } from '../lib/watch.js';

const NOW = Date.parse('2026-12-16T12:00:00Z'), SECRET = 'test-secret-value';
const durable = () => ({ ...memoryStore(), durable: true });
const ok = { name: 'Samsung Galaxy S25 256GB', target: 70000, consent: true };
const day = (d) => new Date(NOW - d * 86400000).toISOString().slice(0, 10);

// ---------- validation ----------
test('clean: a target watch is accepted and keyed like price history', () => { const w = cleanWatch(ok, NOW); assert.equal(w.target, 70000); assert.equal(w.key, productKeyOf(ok.name)); assert.equal(w.dest, 'IN'); });
test('clean: needs consent', () => assert.throws(() => cleanWatch({ ...ok, consent: false }), /Tick the box/));
test('clean: consent must be exactly true', () => assert.throws(() => cleanWatch({ ...ok, consent: 'yes' }), /Tick the box/));
test('clean: short names are refused', () => assert.throws(() => cleanWatch({ ...ok, name: 'S2' }), /brand and model/));
test('clean: needs a target or a paid price', () => assert.throws(() => cleanWatch({ name: ok.name, consent: true }), /target price/));
test('clean: negative target refused', () => assert.throws(() => cleanWatch({ ...ok, target: -1 }), /above 0/));
test('clean: text target refused', () => assert.throws(() => cleanWatch({ ...ok, target: 'cheap' }), /above 0/));
test('clean: paid price needs a return date', () => assert.throws(() => cleanWatch({ name: ok.name, paid: 80000, consent: true }, NOW), /last day you can return/));
test('clean: return date far in the future refused', () => assert.throws(() => cleanWatch({ name: ok.name, paid: 80000, returnUntil: '2027-12-01', consent: true }, NOW), /next 120 days/));
test('clean: return date in the past refused', () => assert.throws(() => cleanWatch({ name: ok.name, paid: 80000, returnUntil: '2026-11-01', consent: true }, NOW), /next 120 days/));
test('clean: bad country refused', () => assert.throws(() => cleanWatch({ ...ok, dest: 'FR' }), /Unsupported/));
test('clean: angle brackets and control characters are stripped from the name', () => assert.ok(!/[<>\u0000]/.test(cleanWatch({ ...ok, name: '<b>Pixel 10</b>\u0000 128GB' }).name)));
test('clean: prices are rounded to paise', () => assert.equal(cleanWatch({ ...ok, target: 123.456 }).target, 123.46));

// ---------- storage ----------
test('add: refuses on the memory store with a clear 503, saving nothing', async () => { const s = memoryStore(); await assert.rejects(addWatch(s, { email: 'a@x.co' }, ok), (e) => e.status === 503 && /not switched on/.test(e.message)); assert.equal(await s.get('wu:' + userKey('a@x.co')), null); });
test('add: needs a valid email', async () => assert.rejects(addWatch(durable(), { email: 'nope' }, ok), (e) => e.status === 401));
test('add: saves, lists and returns a stop link', async () => { const s = durable(); const r = await addWatch(s, { email: 'A@X.co', secret: SECRET }, ok, NOW); assert.match(r.unsubscribe, /^\/api\/watchoff\?id=[a-f0-9]{24}&t=[a-f0-9]{32}$/); const l = await listWatches(s, 'a@x.co'); assert.equal(l.length, 1); assert.equal(l[0].name, ok.name); });
test('add: listing never exposes the email', async () => { const s = durable(); await addWatch(s, { email: 'a@x.co' }, ok); assert.ok(!JSON.stringify(await listWatches(s, 'a@x.co')).includes('@')); });
test('add: duplicate watch is a 409', async () => { const s = durable(); await addWatch(s, { email: 'a@x.co' }, ok); await assert.rejects(addWatch(s, { email: 'a@x.co' }, ok), (e) => e.status === 409); });
test('add: free accounts stop at the free limit', async () => { const s = durable(); for (let i = 0; i < LIMITS.free; i++) await addWatch(s, { email: 'a@x.co' }, { ...ok, target: 1000 + i }); await assert.rejects(addWatch(s, { email: 'a@x.co' }, { ...ok, target: 5 }), (e) => e.status === 429); });
test('add: a pass allows more than the free limit', async () => { const s = durable(); for (let i = 0; i <= LIMITS.free; i++) await addWatch(s, { email: 'a@x.co', plan: 'pass' }, { ...ok, target: 1000 + i }); assert.equal((await listWatches(s, 'a@x.co')).length, LIMITS.free + 1); });
test('add: stopped watches free up a slot', async () => { const s = durable(); const ids = []; for (let i = 0; i < LIMITS.free; i++) ids.push((await addWatch(s, { email: 'a@x.co', secret: SECRET }, { ...ok, target: 1000 + i })).id); await stopWatch(s, ids[0], unsubToken(ids[0], SECRET), SECRET); await addWatch(s, { email: 'a@x.co' }, { ...ok, target: 9 }); assert.equal((await listWatches(s, 'a@x.co')).length, LIMITS.free); });
test('add: two people watching one product share one product entry', async () => { const s = durable(); await addWatch(s, { email: 'a@x.co' }, ok); await addWatch(s, { email: 'b@x.co' }, ok); assert.equal((await s.smembers('wprod')).length, 1); });

// ---------- stop links ----------
test('token: verifies its own id only', () => { const id = 'a'.repeat(24); assert.ok(tokenOk(id, unsubToken(id, SECRET), SECRET)); assert.ok(!tokenOk('b'.repeat(24), unsubToken(id, SECRET), SECRET)); });
test('token: wrong secret fails', () => { const id = 'a'.repeat(24); assert.ok(!tokenOk(id, unsubToken(id, 'other'), SECRET)); });
test('token: no secret configured means no valid links', () => assert.ok(!tokenOk('a'.repeat(24), unsubToken('a'.repeat(24), ''), '')));
test('token: malformed input is refused without throwing', () => { assert.ok(!tokenOk('x', 'y', SECRET)); assert.ok(!tokenOk('a'.repeat(24), null, SECRET)); assert.ok(!tokenOk('a'.repeat(24), 'z'.repeat(31), SECRET)); });
test('stop: a valid link stops the watch', async () => { const s = durable(); const { id } = await addWatch(s, { email: 'a@x.co', secret: SECRET }, ok); await stopWatch(s, id, unsubToken(id, SECRET), SECRET); assert.equal((await listWatches(s, 'a@x.co')).length, 0); });
test('stop: a stopped watch keeps no email', async () => { const s = durable(); const { id } = await addWatch(s, { email: 'a@x.co' }, ok); await stopWatch(s, id, unsubToken(id, SECRET), SECRET); assert.ok(!(await s.get('w:' + id)).includes('a@x.co')); });
test('stop: a forged link is a 403', async () => { const s = durable(); const { id } = await addWatch(s, { email: 'a@x.co' }, ok); await assert.rejects(stopWatch(s, id, 'f'.repeat(32), SECRET), (e) => e.status === 403); });
test('stop: stopping twice is harmless', async () => { const s = durable(); const { id } = await addWatch(s, { email: 'a@x.co' }, ok); const t = unsubToken(id, SECRET); await stopWatch(s, id, t, SECRET); assert.deepEqual(await stopWatch(s, id, t, SECRET), { stopped: true }); });

// ---------- evaluate ----------
const W = { on: true, name: 'Phone', target: 70000, lastAlertDay: null };
const pts = (p, d = 0) => [{ d: day(5), p: 80000, c: 'INR', s: 'A' }, { d: day(d), p, c: 'INR', s: 'Croma' }];
test('evaluate: at or below target alerts', () => { const a = evaluate(W, pts(70000), NOW); assert.equal(a.kind, 'target'); assert.equal(a.shop, 'Croma'); });
test('evaluate: above target is quiet', () => assert.equal(evaluate(W, pts(70001), NOW), null));
test('evaluate: stale prices (older than two days) do not alert', () => assert.equal(evaluate(W, pts(60000, 3), NOW), null));
test('evaluate: already alerted today is quiet', () => assert.equal(evaluate({ ...W, lastAlertDay: day(0) }, pts(60000), NOW), null));
test('evaluate: same price as the last alert is not repeated', () => assert.equal(evaluate({ ...W, lastAlertPrice: 60000 }, pts(60000), NOW), null));
test('evaluate: a lower price than the last alert alerts again', () => assert.ok(evaluate({ ...W, lastAlertPrice: 65000 }, pts(60000), NOW)));
test('evaluate: stopped watches never alert', () => assert.equal(evaluate({ ...W, on: false }, pts(1), NOW), null));
test('evaluate: no history, no alert', () => { assert.equal(evaluate(W, [], NOW), null); assert.equal(evaluate(W, null, NOW), null); });
const P = { on: true, name: 'Phone', paid: 80000, returnUntil: day(-5) };
test('evaluate: a 3% drop inside the return window alerts with the honest note', () => { const a = evaluate(P, pts(77600), NOW); assert.equal(a.kind, 'return_window'); assert.equal(a.drop, 2400); assert.equal(a.note, RETURN_NOTE); });
test('evaluate: a tiny drop (under 3%) is not worth a return', () => assert.equal(evaluate(P, pts(79000), NOW), null));
test('evaluate: after the return window nothing alerts', () => assert.equal(evaluate({ ...P, returnUntil: day(1) }, pts(50000), NOW), null));
test('return note never promises a refund', () => { assert.match(RETURN_NOTE, /not your right/); assert.ok(!/you can claim|guaranteed/i.test(RETURN_NOTE)); });

// ---------- emails ----------
test('alert text: target email has subject, shop, date, the not-a-promise line and the stop link', () => { const t = alertText({ ...W, target: 70000 }, { kind: 'target', price: 69000, currency: 'INR', shop: 'Croma', day: day(0) }, 'https://x/stop'); assert.match(t.subject, /reached your price/); for (const s of ['Croma', day(0), 'not a promise', 'https://x/stop']) assert.ok(t.text.includes(s), s); });
test('alert text: return-window email carries the return date and note', () => { const t = alertText(P, { kind: 'return_window', price: 77000, currency: 'INR', shop: 'X', day: day(0), drop: 3000, returnUntil: P.returnUntil, note: RETURN_NOTE }, 'u'); assert.ok(t.text.includes(P.returnUntil)); assert.ok(t.text.includes(RETURN_NOTE)); });

// ---------- owner script core ----------
test('due: reads each product history once, however many watchers', async () => {
  const s = durable(); await addWatch(s, { email: 'a@x.co' }, ok, NOW); await addWatch(s, { email: 'b@x.co' }, ok, NOW);
  await recordPoint(s, productKeyOf(ok.name), 'IN', { price: 69000, currency: 'INR', shop: 'Croma' }, NOW);
  let reads = 0; const get = s.get; s.get = async (k) => { if (k.startsWith('ph:')) reads++; return get(k); };
  const due = await dueAlerts(s, { secret: SECRET, now: NOW });
  assert.equal(due.length, 2); assert.equal(reads, 1);
  assert.deepEqual(due.map((d) => d.to).sort(), ['a@x.co', 'b@x.co']);
  for (const d of due) assert.match(d.text, /\/api\/watchoff\?id=[a-f0-9]{24}&t=[a-f0-9]{32}/);
});
test('due: marking sent stops a repeat the same day', async () => {
  const s = durable(); await addWatch(s, { email: 'a@x.co' }, ok, NOW);
  await recordPoint(s, productKeyOf(ok.name), 'IN', { price: 69000, currency: 'INR', shop: 'Croma' }, NOW);
  const [d] = await dueAlerts(s, { secret: SECRET, now: NOW }); await markSent(s, d.id, d.alert, NOW);
  assert.equal((await dueAlerts(s, { secret: SECRET, now: NOW })).length, 0);
});
test('due: no recorded price means no email', async () => { const s = durable(); await addWatch(s, { email: 'a@x.co' }, ok, NOW); assert.equal((await dueAlerts(s, { secret: SECRET, now: NOW })).length, 0); });
test('due: refuses on the memory store', async () => assert.rejects(dueAlerts(memoryStore(), { secret: SECRET }), (e) => e.status === 503));

// ---------- handlers ----------
const mk = (account, store = durable(), paid = () => null) => watchHandlers({ json: (b, st = 200) => ({ status: st, body: b }), bad: (m, st = 400) => Object.assign(new Error(m), { status: st }), body: async (req) => JSON.parse(await req.text()), throttle: async () => {}, acct: () => account, getStore: () => store, paid });
const post = (b) => new Request('http://x/api/watch', { method: 'POST', body: JSON.stringify(b) });
test('handler: signed-out POST is a 401', async () => assert.rejects(mk(null).watch(post(ok), {}), (e) => e.status === 401));
test('handler: unverified demo accounts are refused', async () => assert.rejects(mk({ email: 'a@x.co', real: false }).watch(post(ok), {}), (e) => e.status === 401));
test('handler: the email always comes from the account, never the body', async () => { const s = durable(); await mk({ email: 'me@x.co', real: true }, s).watch(post({ ...ok, email: 'victim@x.co' }), { APP_SECRET: SECRET }); assert.equal((await listWatches(s, 'victim@x.co')).length, 0); assert.equal((await listWatches(s, 'me@x.co')).length, 1); });
test('handler: GET lists my watches with the limits', async () => { const h = mk({ email: 'a@x.co', real: true }); await h.watch(post(ok), {}); const r = await h.watch(new Request('http://x/api/watch'), {}); assert.equal(r.body.watches.length, 1); assert.deepEqual(r.body.limits, LIMITS); });
test('handler: a pass raises the limit', async () => { const s = durable(), h = mk({ email: 'a@x.co', real: true }, s, () => ({ plan: 'week' })); for (let i = 0; i <= LIMITS.free; i++) await h.watch(post({ ...ok, target: 100 + i }), {}); assert.equal((await listWatches(s, 'a@x.co')).length, LIMITS.free + 1); });
test('handler: watchoff works from the email link without sign-in', async () => { const s = durable(); const { id } = await addWatch(s, { email: 'a@x.co' }, ok); const r = await mk(null, s).watchoff(new Request('http://x'), { APP_SECRET: SECRET }, new URL(`http://x/api/watchoff?id=${id}&t=${unsubToken(id, SECRET)}`)); assert.equal(r.body.stopped, true); });
test('handler: DELETE is refused', async () => assert.rejects(mk({ email: 'a@x.co', real: true }).watch(new Request('http://x', { method: 'DELETE' }), {}), (e) => e.status === 405));
