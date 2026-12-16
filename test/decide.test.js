import test from 'node:test';
import assert from 'node:assert/strict';
import { decide, recommend, warrantyFor, decideHandlers, FACTS, WARRANTY_RISK_MIN_SAVING_PCT } from '../lib/decide.js';
import { SAMPLE_RATES } from '../lib/fx.js';
import { ALLOWANCE_INR } from '../lib/importguide.js';

const R = SAMPLE_RATES; // fixed: USD 1, INR 85, AED 3.6725
const base = { brand: 'Apple', category: 'phone', price: 999, currency: 'USD', origin: 'US' };
const route = (r, id) => r.routes.find((x) => x.id === id);

// ---------- facts data ----------
test('every brand fact has a source URL, a level and a read date', () => {
  for (const [k, f] of Object.entries(FACTS.brands)) { assert.match(f.source, /^https:\/\//, k); assert.ok(FACTS.levels[f.level], k); assert.match(f.read, /^\d{4}-\d{2}-\d{2}$/, k); assert.ok(f.appliesTo.length, k); }
});
test('the customs gift fact cites the customs page', () => assert.ok(FACTS.customs.giftTrap.sources.some((s) => /customs/.test(s.href))));
test('the courier fee fact says it is not in the total', () => assert.match(FACTS.customs.courierFee.fact, /not in our total/));

// ---------- warranty ----------
test('warranty: Apple phone is "may refuse", from the policy', () => { const w = warrantyFor('Apple', 'phone'); assert.equal(w.status, 'may_refuse'); assert.equal(w.level, 'policy'); });
test('warranty: Samsung phone is "chargeable", marked as a support reply', () => { const w = warrantyFor('samsung', 'phone'); assert.equal(w.status, 'chargeable'); assert.equal(w.level, 'support_reply'); });
test('warranty: brand name is matched loosely (case, spaces)', () => assert.equal(warrantyFor(' APPLE ', 'phone').status, 'may_refuse'));
test('warranty: unknown brand says unknown and tells you what to check', () => { const w = warrantyFor('Nothing', 'phone'); assert.equal(w.status, 'unknown'); assert.match(w.text, /Check the brand's India warranty page/); });
test('warranty: a known brand outside the categories read is unknown, not extended', () => { const w = warrantyFor('Apple', 'laptop'); assert.equal(w.status, 'unknown'); assert.match(w.text, /covers smartphones only/); });
test('warranty: empty brand is unknown', () => assert.equal(warrantyFor('', 'phone').status, 'unknown'));
test('warranty: brand text is cut short in the message', () => assert.ok(warrantyFor('x'.repeat(300), 'phone').text.length < 400));

// ---------- routes ----------
test('routes: courier total equals the sourced landed total', () => { const r = decide(base, R); assert.equal(route(r, 'courier').total, Math.round(r.landed.total)); });
test('routes: no India price means no India route', () => assert.equal(route(decide(base, R), 'india'), undefined));
test('routes: India price adds an India route', () => assert.equal(route(decide({ ...base, indiaPrice: 100000 }, R), 'india').total, 100000));
test('routes: carry within the allowance is priced at the item cost', () => { const r = decide({ ...base, price: 500 }, R); assert.equal(route(r, 'carry').total, Math.round(500 * 85)); });
test('routes: carry above the allowance is not priced', () => { const r = decide({ ...base, price: 2000 }, R); assert.equal(route(r, 'carry').total, null); assert.match(route(r, 'carry').note, /not read the current baggage duty rate/); });
test('routes: carry boundary uses the CBIC allowance', () => { const p = ALLOWANCE_INR / 85; assert.ok(route(decide({ ...base, price: p }, R), 'carry').known); assert.ok(!route(decide({ ...base, price: p + 1 }, R), 'carry').known); });
test('routes: card fee raises the carry cost', () => assert.equal(route(decide({ ...base, price: 500, fxFeePct: 3.5 }, R), 'carry').total, Math.round(500 * 85 * 1.035)));
test('routes: card fee is capped at 10%', () => assert.equal(route(decide({ ...base, price: 500, fxFeePct: 99 }, R), 'carry').total, Math.round(500 * 85 * 1.1)));
test('routes: China has no carry route', () => assert.equal(route(decide({ ...base, origin: 'CN' }, R), 'carry'), undefined));
test('routes: forwarder is never given an invented total', () => { const f = route(decide(base, R), 'forwarder'); assert.equal(f.total, null); assert.equal(f.href, '/ship-to-me.html'); });
test('routes: courier note mentions the fee we cannot quote', () => assert.match(route(decide(base, R), 'courier').note, /cannot quote/));
test('routes: AED prices convert through the peg', () => assert.equal(route(decide({ ...base, origin: 'AE', currency: 'AED', price: 3672.5 }, R), 'carry').total, 85000 > ALLOWANCE_INR ? null : 85000));
test('routes: currency defaults to the origin currency', () => assert.ok(decide({ brand: 'x', price: 100, origin: 'GB' }, R).landed.total > 0));
test('routes: shipping is added to the courier total', () => assert.ok(route(decide({ ...base, shipping: 50 }, R), 'courier').total > route(decide(base, R), 'courier').total));

// ---------- validation ----------
test('validation: unknown origin is a 400', () => assert.throws(() => decide({ ...base, origin: 'FR' }, R), (e) => e.status === 400));
test('validation: missing price is a 400', () => assert.throws(() => decide({ ...base, price: '' }, R), (e) => e.status === 400));
test('validation: negative India price is a 400', () => assert.throws(() => decide({ ...base, indiaPrice: -5 }, R), (e) => e.status === 400));
test('validation: text in India price is a 400', () => assert.throws(() => decide({ ...base, indiaPrice: 'abc' }, R), (e) => e.status === 400));
test('validation: unknown category falls back to the general guess, not an error', () => assert.ok(decide({ ...base, category: 'spaceship' }, R).routes.length));
test('validation: lowercase origin is accepted', () => assert.ok(decide({ ...base, origin: 'us' }, R)));

// ---------- traps ----------
test('traps: always the gift trap and the courier fee', () => { const t = decide(base, R).traps.map((x) => x.id); assert.ok(t.includes('gift')); assert.ok(t.includes('courier_fee')); });
test('traps: phones get the official IMEI check', () => { const t = decide(base, R).traps.find((x) => x.id === 'imei'); assert.match(t.text, /14422/); assert.match(t.sources[0].href, /sancharsaathi\.gov\.in/); });
test('traps: non-phones do not get the IMEI check', () => assert.ok(!decide({ ...base, category: 'laptop' }, R).traps.some((x) => x.id === 'imei')));
test('the answer always says it assumes declared value and paid duty', () => assert.match(decide(base, R).legalOnly, /declared/));

// ---------- recommendation ----------
const rt = (india, courier, carry = null) => [{ id: 'india', total: india, known: true }, { id: 'courier', total: courier, known: true }, ...(carry ? [{ id: 'carry', total: carry, known: true }] : []), { id: 'forwarder', total: null, known: false }];
const W = { status: 'unknown' }, APPLE = { status: 'may_refuse', brand: 'Apple' }, SAM = { status: 'chargeable', brand: 'Samsung' };
test('recommend: no India price asks for it', () => assert.equal(recommend(rt(0, 1).slice(1), W).verdict, 'need_india_price'));
test('recommend: import costs more, buy in India', () => assert.equal(recommend(rt(100, 120), W).verdict, 'india'));
test('recommend: equal cost, buy in India', () => assert.equal(recommend(rt(100, 100), W).verdict, 'india'));
test('recommend: big saving with unknown warranty says import, with a warranty warning', () => { const r = recommend(rt(100000, 70000), W); assert.equal(r.verdict, 'import'); assert.match(r.text, /Check the warranty first/); assert.equal(r.pct, 30); });
test('recommend: small saving with Apple warranty risk says India', () => { const r = recommend(rt(100000, 90000), APPLE); assert.equal(r.verdict, 'india'); assert.match(r.text, /may refuse warranty repairs/); });
test('recommend: the warranty threshold is applied exactly', () => { const s = WARRANTY_RISK_MIN_SAVING_PCT; assert.equal(recommend(rt(100000, 100000 - s * 1000 + 1000), APPLE).verdict, 'india'); assert.equal(recommend(rt(100000, 100000 - s * 1000), APPLE).verdict, 'import'); });
test('recommend: Samsung risk is called chargeable repairs', () => assert.match(recommend(rt(100000, 95000), SAM).text, /charges for repairs/));
test('recommend: big saving with risk still names the catch', () => assert.match(recommend(rt(100000, 60000), APPLE).text, /The catch/));
test('recommend: picks the cheapest known route (carry over courier)', () => assert.equal(recommend(rt(100000, 80000, 70000), W).route, 'carry'));
test('recommend: courier text mentions the clearance fee', () => assert.match(recommend(rt(100000, 70000), W).text, /clearance fee/));
test('recommend: no priced import route says buy in India', () => assert.equal(recommend([{ id: 'india', total: 1, known: true }, { id: 'forwarder', total: null, known: false }], W).verdict, 'india'));
test('recommend: rupee amounts use Indian grouping', () => assert.match(recommend(rt(250000, 100000), W).text, /Rs 1,50,000/));

// ---------- handler ----------
const deps = { json: (b) => ({ body: b }), bad: (m, s = 400) => Object.assign(new Error(m), { status: s }), body: async (req) => JSON.parse(await req.text()), throttle: async () => {}, getRates: async () => R };
test('handler: POST returns routes and a recommendation', async () => { const r = await decideHandlers(deps).decide(new Request('http://x', { method: 'POST', body: JSON.stringify({ ...base, indiaPrice: 134900 }) }), {}); assert.ok(r.body.routes.length >= 3); assert.ok(r.body.recommendation.text); });
test('handler: GET is refused', async () => assert.rejects(decideHandlers(deps).decide(new Request('http://x'), {}), (e) => e.status === 405));
