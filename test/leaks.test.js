import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { route } from '../lib/router.js';
import { redact, safeLog, registerSecrets } from '../lib/redact.js';
import { signToken } from '../lib/plans.js';

const SECRETS = { STRIPE_SECRET_KEY: 'sk_test_FAKEFAKEFAKE1234567890', APP_SECRET: 'appsecret-appsecret-XYZ-123456', SERPAPI_KEY: 'a1b2c3d4e5f60718-293a4b5c6d7e8f90a1b2c3d4e5f60718-293a4b5c6d7e8f90',
  ANTHROPIC_API_KEY: 'sk-ant-FAKEFAKEFAKE12345', ADMIN_TOKEN: 'admin-token-FAKE-123456789012', GOOGLE_CLIENT_ID: 'public-client-id.apps.googleusercontent.com' };
const ENV = { ...SECRETS, SOURCE_MODE: 'live', LINK_CHECK: '0', LIVE_ALLOW_MEMORY: '1', SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_ANON_KEY: 'sb_publishable_PUBLICKEY1234567890' };
const PRIVATE = Object.entries(SECRETS).filter(([k]) => k !== 'GOOGLE_CLIENT_ID').map(([, v]) => v);

const leaks = (text) => PRIVATE.filter((s) => text.includes(s));

test('no endpoint, success or failure, ever returns a secret in its body or headers', async () => {
  const real = globalThis.fetch, logged = [], origErr = console.error; console.error = (...a) => logged.push(a.join(' '));
  // every outbound call fails with an error message that CONTAINS the secrets, the worst case for leaking through error text
  globalThis.fetch = async (url) => { throw Object.assign(new Error(`connect failed ${url} Authorization: Bearer ${SECRETS.STRIPE_SECRET_KEY} api_key=${SECRETS.SERPAPI_KEY}`), { cause: new Error(SECRETS.APP_SECRET) }); };
  try {
    const acct = signToken({ kind: 'acct', email: 'leak@x.co', real: true, exp: Date.now() + 1e9 }, SECRETS.APP_SECRET);
    const calls = [
      ['status', 'GET'], ['compare', 'POST', { query: 'Samsung Galaxy S25 256GB', dest: 'IN' }], ['checkout', 'POST', { plan: 'week', terms: true }], ['session?id=cs_test_abc123', 'GET'],
      ['resolve', 'POST', { type: 'image', image: { mime: 'image/jpeg', data: 'aa' } }], ['referral', 'GET'], ['stats', 'GET'], ['me', 'GET'], ['history', 'GET'], ['signin', 'POST', { credential: 'x' }], ['affiliate', 'POST', { url: 'https://www.amazon.in/dp/B0ABCDEFGH' }],
    ];
    for (const [path, method, body] of calls) {
      const res = await route(new Request('http://x/api/' + path, { method, headers: { authorization: 'Bearer ' + acct, 'x-forwarded-for': '198.51.100.90', 'x-plan-token': acct }, body: body ? JSON.stringify(body) : undefined }), ENV);
      const text = await res.text() + JSON.stringify([...res.headers]);
      assert.deepEqual(leaks(text), [], `${path} leaked a secret`);
    }
    assert.deepEqual(leaks(logged.join('\n')), [], 'logs leaked a secret'); // what we print is scrubbed too
  } finally { globalThis.fetch = real; console.error = origErr; }
});

test('the status page shows only public values', async () => {
  const j = await (await route(new Request('http://x/api/status'), ENV)).json();
  const s = JSON.stringify(j);
  assert.deepEqual(leaks(s), []); assert.ok(s.includes('sb_publishable_')); // the publishable key is public by design
  assert.ok(!/service_role|sb_secret_/.test(s));
});

test('redaction scrubs keys, tokens and long hex from anything we print', () => {
  const dirty = `GET https://serpapi.com/search.json?q=a&api_key=${SECRETS.SERPAPI_KEY} failed; Authorization: Bearer abcdefghijklmnop; key sk_live_ABCDEFGH12345678; sb_secret_ABCDEFGHIJKL; eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4ifQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c`;
  const clean = redact(dirty);
  for (const bad of [SECRETS.SERPAPI_KEY, 'abcdefghijklmnop', 'sk_live_ABCDEFGH12345678', 'sb_secret_ABCDEFGHIJKL', 'SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c']) assert.ok(!clean.includes(bad), bad);
  assert.ok(clean.includes('serpapi.com')); // useful context survives
  const out = []; const orig = console.error; console.error = (m) => out.push(m);
  registerSecrets(ENV);
  safeLog('x', Object.assign(new Error('boom ' + SECRETS.STRIPE_SECRET_KEY), { cause: new Error('api_key=' + SECRETS.SERPAPI_KEY) })); console.error = orig;
  assert.deepEqual(leaks(out.join()), []);
});

test('no secret-shaped string is committed anywhere in the repository', () => {
  const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean).filter((f) => !/\.(png|jpg|ico|woff2?)$/.test(f));
  const bad = [/\b[0-9a-f]{64}\b/, /\bsk_(live|test)_[A-Za-z0-9]{12,}/, /\brk_(live|test)_[A-Za-z0-9]{12,}/, /\bsb_secret_[A-Za-z0-9_-]{8,}/, /AKIA[0-9A-Z]{12,}/, /sk-ant-[A-Za-z0-9_-]{12,}/, /api_key=[0-9a-f]{20,}/i, /ghp_[A-Za-z0-9]{20,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/];
  // Test files hold deliberately fake keys, so they are checked only for shapes a real key would have (64 hex, key=hex, private key blocks).
  const strictOnly = [bad[0], bad[6], bad[8]];
  for (const f of files) { const t = readFileSync(f, 'utf8'); for (const re of (f.startsWith('test/') ? strictOnly : bad)) assert.ok(!re.test(t), `${f} contains something shaped like a secret: ${re}`); }
  assert.ok(files.includes('.env.example') && !files.some((f) => /^\.env($|\.local)/.test(f)));
});

test('search queries are capped so a huge input cannot run up cost', async () => {
  const real = globalThis.fetch; let q = '';
  globalThis.fetch = async (u) => { const s = new URL(u).searchParams.get('q'); if (s) q = s; return { ok: true, status: 200, json: async () => ({ shopping_results: [] }) }; };
  try {
    await route(new Request('http://x/api/compare', { method: 'POST', headers: { 'x-forwarded-for': '198.51.100.91' }, body: JSON.stringify({ query: 'galaxy '.repeat(2000), dest: 'IN' }) }), { SOURCE_MODE: 'live', LINK_CHECK: '0', SERPAPI_KEY: 'k', LIVE_ALLOW_MEMORY: '1', LIVE_MARKETS: 'IN' });
    assert.ok(q.length <= 200);
  } finally { globalThis.fetch = real; }
});
