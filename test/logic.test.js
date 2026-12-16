import test from 'node:test';
import assert from 'node:assert/strict';
import { convert, SAMPLE_RATES } from '../lib/fx.js';
import { landedCost } from '../lib/landed.js';
import { scoreTrust } from '../lib/trust.js';
import { buildAffiliateLink } from '../lib/affiliate.js';
import { compareOffers } from '../lib/compare.js';
import { parseProductLink } from '../lib/linkparse.js';
import { stripeParams, assertTestKey, signToken, verifyToken, PLANS } from '../lib/plans.js';
import { SOURCES } from '../lib/sources.js';

const R = { USD: 1, INR: 100, EUR: 0.5, GBP: 0.5, AED: 4 };
const good = { url: 'https://x.test/p', country: 'US', price: 100, currency: 'USD', shipping: 10, sellerType: 'authorised_retailer', returnDays: 30, warrantyValidInDest: true, buyerProtection: true, rating: { value: 4.6, count: 500 } };

test('convert goes through USD and rejects unknown currencies', () => {
  assert.equal(convert(100, 'USD', 'INR', R), 10000);
  assert.equal(convert(10000, 'INR', 'USD', R), 100);
  assert.throws(() => convert(1, 'USD', 'JPY', R));
});

test('landed cost: import adds duty then tax on goods+ship+duty, all labelled estimates', () => {
  const l = landedCost(good, 'IN', R); // goods 10000, ship 1000, personal-import duty 11% = 1210, igst 18% of 12210 = 2197.8
  const by = Object.fromEntries(l.lines.map((x) => [x.key, x]));
  assert.equal(by.goods.amount, 10000); assert.equal(by.shipping.amount, 1000);
  assert.equal(by.duty.amount, 1210); assert.equal(by.tax.amount, 2197.8);
  assert.equal(l.total, 14407.8); assert.ok(by.duty.estimated && by.tax.estimated && l.hasEstimates);
  assert.equal(l.currency, 'INR');
});

test('landed cost: domestic has no duty and no added tax; seller-prepaid duties are noted not trusted', () => {
  const d = landedCost({ ...good, country: 'IN', currency: 'INR', price: 1000, shipping: 0 }, 'IN', R);
  assert.equal(d.total, 1000); assert.ok(!d.imported);
  const p = landedCost({ ...good, dutiesIncluded: true }, 'IN', R);
  assert.equal(p.total, 11000); assert.match(p.lines.find((x) => x.key === 'duty').note, /cannot check/);
});

test('landed cost: card fee applies only to imports', () => {
  assert.equal(landedCost(good, 'IN', R, { fxFeePct: 3.5 }).lines.find((x) => x.key === 'fxfee').amount, 385);
  assert.ok(!landedCost({ ...good, country: 'IN', currency: 'INR' }, 'IN', R, { fxFeePct: 3.5 }).lines.some((x) => x.key === 'fxfee'));
});

test('trust: strong offer is trusted; unknowns are not scored as good', () => {
  assert.equal(scoreTrust(good).verdict, 'trusted');
  const thin = scoreTrust({ url: 'https://x.test', sellerType: null, returnDays: null, warrantyValidInDest: null, buyerProtection: null, rating: null });
  assert.equal(thin.verdict, 'unverified'); assert.ok(thin.coverage < 50);
  assert.equal(thin.reasons.filter((r) => r.status === 'unknown').length, 5);
});

test('trust: gray market and non-https are hard fails whatever else is true', () => {
  assert.equal(scoreTrust({ ...good, sellerType: 'gray_market' }).verdict, 'avoid');
  assert.equal(scoreTrust({ ...good, url: 'http://x.test' }).verdict, 'avoid');
  assert.equal(scoreTrust({ ...good, warrantyValidInDest: false, returnDays: 0, buyerProtection: false, sellerType: 'marketplace_third_party' }).verdict, 'avoid');
});

test('affiliate: amazon tag per marketplace, strips old tags, keeps ASIN', () => {
  const r = buildAffiliateLink('https://www.amazon.in/Some-Name/dp/B0ABCDEFGH/ref=x?tag=other-21&th=1', { AMAZON_TAG_IN: 'mine-21' });
  assert.equal(r.url, 'https://www.amazon.in/dp/B0ABCDEFGH?tag=mine-21'); assert.ok(r.affiliate); assert.match(r.disclosure, /Amazon Associate/);
  const none = buildAffiliateLink('https://www.amazon.com/dp/B0ABCDEFGH', { AMAZON_TAG_IN: 'mine-21' });
  assert.equal(none.affiliate, false); assert.match(none.reason, /AMAZON_TAG_US/);
});

test('affiliate: flipkart, custom template, plain fallback, bad input and bad IDs', () => {
  assert.equal(new URL(buildAffiliateLink('https://www.flipkart.com/x/p/itm1?pid=A', { FLIPKART_AFFID: 'abc123' }).url).searchParams.get('affid'), 'abc123');
  const c = buildAffiliateLink('https://shop.test/a b', { AFFILIATE_TEMPLATES: '{"shop.test":"https://net.test/c?id=Z&u={encoded}"}' });
  assert.match(c.url, /^https:\/\/net\.test\/c\?id=Z&u=https%3A%2F%2Fshop\.test/);
  assert.equal(buildAffiliateLink('https://other.test/x', {}).affiliate, false);
  assert.equal(buildAffiliateLink('javascript:alert(1)', {}).ok, false);
  assert.equal(buildAffiliateLink('https://www.amazon.in/dp/B0ABCDEFGH', { AMAZON_TAG_IN: 'x&evil=1' }).affiliate, false);
});

test('ranking ignores affiliate config entirely', () => {
  const offers = [{ ...good, id: 'a', price: 120 }, { ...good, id: 'b', price: 90, url: 'https://www.amazon.com/dp/B0ABCDEFGH' }, { ...good, id: 'c', price: 50, sellerType: 'gray_market' }];
  const plain = compareOffers(offers, 'US', R, { env: {} });
  const paid = compareOffers(offers, 'US', R, { env: { AMAZON_TAG_US: 'mine-20' } });
  assert.equal(plain.winner.offer.id, 'b'); assert.equal(paid.winner.offer.id, 'b');
  assert.equal(plain.winner.link.affiliate, false); assert.equal(paid.winner.link.affiliate, true);
  assert.equal(plain.cheaperButHeld.offer.id, 'c'); assert.equal(plain.saving, 30);
});

test('no trusted offer means no winner, never a silent pick', () => {
  assert.equal(compareOffers([{ ...good, sellerType: 'gray_market' }], 'US', R).winner, null);
});

test('link parse reads names from text only', () => {
  assert.equal(parseProductLink('https://www.amazon.in/Aurora-X2-Headphones/dp/B0ABCDEFGH?x=1').nameGuess, 'Aurora X2 Headphones');
  assert.equal(parseProductLink('https://www.flipkart.com/aurora-x2-wireless/p/itm123?pid=ABC').retailerId, 'ABC');
  assert.equal(parseProductLink('not a url'), null);
});

test('plans: stripe params, test-key guard, token signing and expiry', () => {
  const f = stripeParams('week', { successUrl: 's', cancelUrl: 'c', meta: { ref: 'ABCDEFGH', none: null } });
  assert.equal(f.get('mode'), 'payment'); assert.equal(f.get('line_items[0][price_data][unit_amount]'), String(PLANS.week.cents));
  assert.equal(f.get('metadata[ref]'), 'ABCDEFGH'); assert.equal(f.get('metadata[none]'), null);
  assert.deepEqual([PLANS.day.searches, PLANS.week.searches], [10, 30]); assert.ok(!('pro' in PLANS));
  assert.throws(() => stripeParams('nope', {}));
  assert.throws(() => assertTestKey('sk_live_abc')); assert.throws(() => assertTestKey('')); assert.doesNotThrow(() => assertTestKey('sk_test_abc')); assert.doesNotThrow(() => assertTestKey('rk_test_abc')); assert.throws(() => assertTestKey('rk_live_abc'));
  const t = signToken({ plan: 'week', exp: 2000 }, 'secret');
  assert.equal(verifyToken(t, 'secret', 1000).plan, 'week');
  assert.equal(verifyToken(t, 'secret', 3000), null);
  assert.equal(verifyToken(t, 'other', 1000), null);
  assert.equal(verifyToken(t.replace(/^./, 'x'), 'secret', 1000), null);
});

test('unbuilt adapters say so instead of returning data', async () => {
  await assert.rejects(SOURCES['amazon-paapi'].search('x'), /not implemented/);
  assert.equal(SOURCES.demo.configured({}), true); assert.ok(SAMPLE_RATES.live === false);
});

import { limitForAnon } from '../lib/compare.js';
import { signIn, authSecret } from '../lib/auth.js';

test('anonymous results keep only the winner; withheld data is absent, not hidden', () => {
  const offers = [{ ...good, id: 'a', price: 120 }, { ...good, id: 'b', price: 90 }, { ...good, id: 'c', price: 50, sellerType: 'gray_market' }];
  const r = limitForAnon(compareOffers(offers, 'US', R));
  assert.equal(r.winner.offer.id, 'b'); assert.deepEqual([r.others.length, r.held.length, r.saving, r.cheaperButHeld], [0, 0, null, null]);
  assert.deepEqual(r.locked, { others: 1, held: 1, cheaperHeld: true, forwarderOnly: 0 }); // forwarderOnly: additive field, withheld like the rest
  assert.deepEqual([r.forwarderOnly, r.hidden], [[], []]);
  assert.ok(!JSON.stringify(r).includes('"id":"a"') && !JSON.stringify(r).includes('"id":"c"'));
});

test('demo sign-in issues a verifiable account token, rejects bad email, and is off when Google is set', async () => {
  const { token, verified } = await signIn({ email: 'A@B.com' }, {});
  assert.equal(verified, false); assert.equal(verifyToken(token, authSecret({})).email, 'a@b.com');
  assert.equal(verifyToken(token, 'wrong'), null);
  await assert.rejects(signIn({ email: 'nope' }, {}), /valid email/);
  await assert.rejects(signIn({ email: 'a@b.com' }, { GOOGLE_CLIENT_ID: 'id', APP_SECRET: 's' }), /Google/);
});

test('google sign-in checks audience and verified email', async () => {
  const ok = (j) => async () => ({ ok: true, json: async () => j });
  const env = { GOOGLE_CLIENT_ID: 'cid', APP_SECRET: 's' };
  assert.equal((await signIn({ credential: 'x' }, env, ok({ aud: 'cid', iss: 'https://accounts.google.com', email: 'a@b.com', email_verified: 'true' }))).verified, true);
  await assert.rejects(signIn({ credential: 'x' }, env, ok({ aud: 'other', email: 'a@b.com', email_verified: 'true' })), /verified/);
  await assert.rejects(signIn({ credential: 'x' }, env, ok({ aud: 'cid', email: 'a@b.com', email_verified: 'false' })), /verified/);
});

import { applySavings } from '../lib/savings.js';
const inr = { ...good, url: 'https://www.amazon.in/dp/B0ABCDEFGH', country: 'IN', currency: 'INR', price: 1000, shipping: 0 };
const NOW = Date.parse('2026-12-15');
const cp = { host: 'amazon.in', kind: 'coupon', code: 'X10', percent: 10, maxDiscount: 60, source: 'feed', verifiedAt: '2026-12-10' };

test('savings: percent coupon is capped, gift card stacks on the remainder, caveats say unverified', () => {
  const r = applySavings(inr, 'IN', R, [cp, { host: 'amazon.in', kind: 'giftcard', percent: 5, country: 'IN', source: 'feed' }], { now: NOW });
  assert.deepEqual(r.applied.map((a) => [a.kind, a.amount]), [['coupon', 60], ['giftcard', 47]]);
  assert.equal(r.landed.total, 893); assert.match(r.caveats.join(' '), /Not verified/); assert.match(r.caveats.join(' '), /country/);
});

test('savings: expired, below min spend, wrong shop, and cross-country gift cards are ignored', () => {
  assert.equal(applySavings(inr, 'IN', R, [{ ...cp, expires: '2026-12-01' }], { now: NOW }), null);
  assert.equal(applySavings(inr, 'IN', R, [{ ...cp, minSpend: 5000 }], { now: NOW }), null);
  assert.equal(applySavings(inr, 'IN', R, [{ ...cp, host: 'flipkart.com' }], { now: NOW }), null);
  assert.equal(applySavings(inr, 'IN', R, [{ host: 'amazon.in', kind: 'giftcard', percent: 5, country: 'US' }], { now: NOW }), null);
  assert.equal(applySavings(inr, 'IN', R, [{ host: 'amazon.in', kind: 'coupon', flat: 50, currency: 'USD' }], { now: NOW }), null);
});

test('savings: on an import, duty and tax shrink with the price, and stale entries are flagged', () => {
  const imp = { ...good, url: 'https://www.amazon.com/dp/B0ABCDEFGH', price: 100, shipping: 0 }; // US offer into IN, R: 1 USD = 100 INR
  const r = applySavings(imp, 'IN', R, [{ host: 'amazon.com', kind: 'coupon', percent: 10, source: 'feed', verifiedAt: '2026-11-01' }], { now: NOW });
  assert.equal(r.landed.total, 11788.2); // 9000 + 11% personal-import duty (990) + 18% tax on 9990 (1798.2)
  assert.equal(r.applied[0].stale, true); assert.equal(r.applied[0].noExpiry, true);
});

test('coupons never change the ranking, only report where they would', () => {
  const a = { ...inr, id: 'a', price: 1000 }, b = { ...inr, id: 'b', price: 1020, url: 'https://www.flipkart.com/x/p/itm1' };
  const none = compareOffers([a, b], 'IN', R);
  const withS = compareOffers([a, b], 'IN', R, { savings: [{ host: 'flipkart.com', kind: 'coupon', percent: 10, source: 'feed' }] });
  assert.equal(none.winner.offer.id, 'a'); assert.equal(withS.winner.offer.id, 'a');
  assert.equal(withS.bestWithSavings.offer.id, 'b'); assert.equal(none.bestWithSavings, null);
  assert.equal(compareOffers([a, b], 'IN', R, { savings: [{ host: 'flipkart.com', kind: 'coupon', percent: 10, source: 'feed' }] }).winner.offer.id, 'a');
  assert.equal(limitForAnon(withS).bestWithSavings, null);
});
