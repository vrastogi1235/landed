import test from 'node:test';
import assert from 'node:assert/strict';
import { photoCost, imageTokens, monthly } from '../lib/economics.js';

test('economics: image tokens, photo cost, and break-even arithmetic', () => {
  assert.equal(imageTokens(1000, 750), 1000);
  assert.ok(Math.abs(photoCost('claude-haiku-5-5', { w: 1000, h: 750, promptTokens: 0, outTokens: 0 }) - 0.0001) < 1e-12);
  const a = { price: 10, payFeePct: 10, fixed: 20, dataCostPerSearch: 0.1, cacheHit: 0, photoShare: 0, photoCost: 0, freeUsers: 0, freeSearches: 0, paidUsers: 10, paidSearches: 10 };
  const r = monthly(a); // revenue 100, fees 10, data 10, fixed 20
  assert.equal(r.net, 60); assert.equal(r.perPaidMargin, 8); assert.equal(r.breakEvenPaidUsers, 3);
  assert.equal(monthly({ ...a, paidSearches: 1000 }).breakEvenPaidUsers, Infinity);
});
