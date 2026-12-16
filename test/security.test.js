import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { route } from '../lib/router.js';
import { CSP, SECURITY_HEADERS } from '../lib/security.js';
import { signToken, verifyToken } from '../lib/plans.js';

const post = (path, body, env = {}, headers = {}) => route(new Request('http://x/api/' + path, { method: 'POST', headers: { 'x-forwarded-for': '192.0.2.' + Math.floor(Math.random() * 250), ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }), env);

test('every API response carries the security headers', async () => {
  const r = await post('affiliate', { url: 'https://www.amazon.in/dp/B0ABCDEFGH' });
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) assert.equal(r.headers.get(k), v);
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('vercel.json and netlify.toml serve the same headers as the code', () => {
  const v = JSON.parse(readFileSync('vercel.json', 'utf8')).headers[0].headers;
  assert.equal(v.find((h) => h.key === 'content-security-policy').value, CSP);
  assert.ok(readFileSync('netlify.toml', 'utf8').includes(CSP));
  assert.ok(!CSP.includes("script-src 'self' 'unsafe") && !/script-src[^;]*unsafe/.test(CSP)); // no inline or eval scripts
  assert.ok(CSP.includes("frame-ancestors 'none'") && CSP.includes("object-src 'none'"));
});

test('the page ships no inline script or handler that the CSP would block or that signals XSS risk', () => {
  for (const f of ['index', 'terms', 'privacy', 'admin', '404', 'billing', 'how-it-works', 'pricing', 'faq', 'orders', 'account', 'import']) {
    const html = readFileSync(`public/${f}.html`, 'utf8');
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(html), f); assert.ok(!/\son\w+\s*=/.test(html), f);
  }
});

test('oversized and malformed bodies are rejected without leaking internals', async () => {
  assert.equal((await post('compare', 'x'.repeat(5_000_100))).status, 413);
  const bad = await post('compare', '{not json');
  assert.equal(bad.status, 400);
  const arr = await post('compare', '[1,2]'); assert.equal(arr.status, 400);
  assert.equal((await route(new Request('http://x/api/__proto__', { method: 'POST' }))).status, 404);
  assert.equal((await route(new Request('http://x/api/constructor', { method: 'POST' }))).status, 404);
});

test('dangerous URL schemes are refused in offers and affiliate input', async () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,<script>1</script>', 'file:///etc/passwd', 'ftp://x.test/a']) {
    assert.equal((await post('compare', { query: 'x', dest: 'IN', offers: [{ url, price: 1, currency: 'USD', country: 'US' }] })).status, 400, url);
    assert.equal((await post('affiliate', { url })).status, 400, url);
  }
});

test('forged, tampered, expired and cross-purpose tokens get nothing', async () => {
  const env = { APP_SECRET: 'real-secret-real-secret', GOOGLE_CLIENT_ID: 'cid' };
  const forged = signToken({ kind: 'acct', email: 'a@b.co', real: true, exp: Date.now() + 1e9 }, 'attacker-secret');
  const r = await route(new Request('http://x/api/compare', { method: 'POST', headers: { authorization: 'Bearer ' + forged }, body: JSON.stringify({ query: 'aurora', dest: 'IN' }) }), env);
  assert.equal((await r.json()).gated, true); // treated as signed out
  const acct = signToken({ kind: 'acct', email: 'a@b.co', real: true, exp: Date.now() + 1e9 }, env.APP_SECRET);
  const img = await route(new Request('http://x/api/resolve', { method: 'POST', headers: { 'x-plan-token': acct }, body: JSON.stringify({ type: 'image', image: { mime: 'image/jpeg', data: 'aa' } }) }), { ...env, ANTHROPIC_API_KEY: 'k' });
  assert.equal(img.status, 402); // an account token is not a paid plan token
  assert.equal(verifyToken(signToken({ exp: 1 }, 's'), 's'), null);
});

const acctTok = (secret = 's', real = true, email = 'a@x.co') => signToken({ kind: 'acct', email, real, exp: Date.now() + 1e9 }, secret);

test('paid features and payments fail closed without keys, accounts or consent, and refuse live Stripe keys', async () => {
  assert.equal((await post('resolve', { type: 'image', image: { mime: 'image/jpeg', data: 'aa' } }, { ANTHROPIC_API_KEY: 'k' })).status, 402);
  const env = { APP_SECRET: 's' }, h = { authorization: 'Bearer ' + acctTok() };
  assert.equal((await post('checkout', { plan: 'week', terms: true }, env)).status, 401); // must be signed in
  assert.equal((await post('checkout', { plan: 'week', terms: true }, env, h)).status, 503); // no key
  assert.equal((await post('checkout', { plan: 'week' }, { ...env, STRIPE_SECRET_KEY: 'sk_test_x' }, h)).status, 400); // no terms
  const live = await post('checkout', { plan: 'week', terms: true }, { ...env, STRIPE_SECRET_KEY: 'sk_live_abc' }, h);
  assert.equal(live.status, 503); assert.match((await live.json()).error, /test/i);
  const s = await route(new Request('http://x/api/session?id=cs_live_123'), { STRIPE_SECRET_KEY: 'sk_test_x' });
  assert.equal(s.status, 400);
  const evil = await route(new Request('http://x/api/session?id=cs_test_a/../../v1/customers'), { STRIPE_SECRET_KEY: 'sk_test_x' });
  assert.equal(evil.status, 400);
});

test('unverified demo sign-in cannot dodge limits by changing email', async () => {
  const env = { METER_DEMO: '1', FREE_DAILY_SEARCHES: '1', ACCOUNT_DAILY_SEARCHES: '1' };
  const ip = { 'x-forwarded-for': '198.51.100.99' };
  const t1 = (await (await post('signin', { email: 'one@x.co' }, env, ip)).json()).token, t2 = (await (await post('signin', { email: 'two@x.co' }, env, ip)).json()).token;
  const go = (tok, q) => route(new Request('http://x/api/compare', { method: 'POST', headers: { ...ip, authorization: 'Bearer ' + tok }, body: JSON.stringify({ query: q, dest: 'IN' }) }), env);
  assert.equal((await go(t1, 'aurora sec1')).status, 200);
  assert.equal((await go(t2, 'aurora sec2')).status, 429);
});

test('markup in offer fields is accepted as plain data (the UI escapes every server string, audited by hand)', async () => {
  const r = await post('compare', { query: '<img src=x onerror=alert(1)>', dest: 'IN', offers: [{ url: 'https://a.test/x', retailerName: '<script>1</script>', price: 5, currency: 'USD', country: 'US' }] });
  assert.equal(r.status, 200);
  const app = readFileSync('public/app.js', 'utf8');
  assert.ok(!/\beval\(|new Function|document\.write|insertAdjacentHTML/.test(app));
});

test('no secrets are committed', () => {
  const files = ['.env.example', 'README.md', 'lib/router.js', 'public/app.js'];
  for (const f of files) assert.ok(!/(sk_(live|test)_[A-Za-z0-9]{10,}|AKIA[0-9A-Z]{12,}|sk-ant-[A-Za-z0-9_-]{10,})/.test(readFileSync(f, 'utf8')), f);
});

test('marketing opt-in is never pre-ticked, and the privacy page explains it', () => {
  const html = readFileSync('public/index.html', 'utf8');
  for (const id of ['sbOptin', 'mkt']) assert.ok(!new RegExp(`id="${id}"[^>]*checked`).test(html), id);
  assert.ok(/marketing emails \(only if you opt in\)/i.test(readFileSync('public/privacy.html', 'utf8')));
  assert.ok(/marketing_opt_in: \$\('#sbOptin'\)\.checked/.test(readFileSync('public/app.js', 'utf8'))); // the box value, not a constant true
});
