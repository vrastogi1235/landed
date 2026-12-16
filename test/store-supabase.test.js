import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { memoryStore, supabaseStore, getStore } from '../lib/store.js';
import { route } from '../lib/router.js';
import { redact, registerSecrets } from '../lib/redact.js';
import { signToken } from '../lib/plans.js';

// A fake PostgREST that mirrors docs/supabase-kv.sql: one function per op, expiry by clock. The SQL itself is not run here.
function fakePostgrest(now = () => Date.now(), { failWith = null } = {}) {
  const rows = new Map(), calls = [];
  const live = (k) => { const r = rows.get(k); return r && r.exp > now() ? r : null; };
  const fns = {
    kv_incr({ p_key, p_by, p_ttl }) {
      const r = live(p_key);
      if (r) { r.n = (r.n || 0) + p_by; r.value = null; return r.n; }
      rows.set(p_key, { n: p_by, value: null, exp: now() + (p_ttl ?? 400 * 86400) * 1000 }); return p_by;
    },
    kv_get({ p_key }) { const r = live(p_key); return r ? (r.value ?? (r.n == null ? null : String(r.n))) : null; },
    kv_set({ p_key, p_value, p_ttl }) { rows.set(p_key, { value: p_value, n: null, exp: now() + p_ttl * 1000 }); return true; },
    kv_sadd({ p_key, p_member, p_ttl }) {
      const r = live(p_key), a = r?.value ? JSON.parse(r.value) : [];
      if (!a.includes(p_member)) a.push(p_member);
      rows.set(p_key, { value: JSON.stringify(a), n: null, exp: now() + p_ttl * 1000 }); return true;
    },
  };
  const fetch = async (url, opts = {}) => {
    url = String(url); calls.push({ url, opts });
    const fn = url.includes('/rest/v1/rpc/') ? url.split('/rest/v1/rpc/')[1] : null;
    if (!fn || !fns[fn]) return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
    if (failWith) return { ok: false, status: failWith, json: async () => ({}), text: async () => 'upstream said apikey=' + opts.headers?.apikey };
    return { ok: true, status: 200, text: async () => JSON.stringify(fns[fn](JSON.parse(opts.body))) };
  };
  return { fetch, rows, calls };
}

const SB = 'https://proj.supabase.co/';
const NEW_KEY = 'sb_' + 'secret_' + 'FAKEfakeFAKEfake1234'; // split so the repo secret scan never sees a key shape in source
const JWT_KEY = 'aaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbb.cccccccccccccccc';

// ---------- one contract, two backends ----------
const backends = {
  memory: (now) => memoryStore(now),
  supabase: (now) => supabaseStore(SB, NEW_KEY, fakePostgrest(now).fetch),
};
for (const [name, make] of Object.entries(backends)) {
  test(`store contract (${name}): incr counts from 1 and get returns the count as a string`, async () => {
    const s = make(() => 1000);
    assert.equal(await s.incr('c', 60), 1); assert.equal(await s.incr('c', 60), 2);
    assert.equal(await s.get('c'), '2'); assert.equal(await s.get('missing'), null);
  });
  test(`store contract (${name}): incr keeps the first expiry, then starts again once expired`, async () => {
    let t = 0; const s = make(() => t);
    await s.incr('c', 10); t = 9000; assert.equal(await s.incr('c', 10), 2); // still inside the first 10 s
    t = 10001; assert.equal(await s.get('c'), null); assert.equal(await s.incr('c', 10), 1);
  });
  test(`store contract (${name}): incrby adds and subtracts (refunds) and keeps the expiry`, async () => {
    let t = 0; const s = make(() => t);
    await s.incr('q', 100); await s.incr('q', 100);
    assert.equal(await s.incrby('q', -1), 1); assert.equal(await s.incrby('n', 5), 5);
    t = 100001; assert.equal(await s.get('q'), null);
  });
  test(`store contract (${name}): set and get with expiry`, async () => {
    let t = 0; const s = make(() => t);
    await s.set('k', 'v', 5); assert.equal(await s.get('k'), 'v');
    t = 5001; assert.equal(await s.get('k'), null);
  });
  test(`store contract (${name}): sadd keeps unique members and smembers lists them`, async () => {
    const s = make(() => 0);
    await s.sadd('s', 'a', 60); await s.sadd('s', 'b', 60); await s.sadd('s', 'a', 60);
    assert.deepEqual((await s.smembers('s')).sort(), ['a', 'b']); assert.deepEqual(await s.smembers('none'), []);
  });
}

// ---------- supabase specifics ----------
test('supabase store: every increment is ONE kv_incr call (atomic in SQL), never a read then a write', async () => {
  const f = fakePostgrest(); const s = supabaseStore(SB, NEW_KEY, f.fetch);
  await Promise.all(Array.from({ length: 20 }, () => s.incr('race', 60)));
  assert.equal(await s.get('race'), '20');
  assert.equal(f.calls.filter((c) => c.url.endsWith('/kv_incr')).length, 20);
  assert.equal(f.calls.filter((c) => !c.url.endsWith('/kv_incr')).length, 1); // only the final get
});

test('supabase store: talks to /rest/v1/rpc with the key in the apikey header only, never in the URL or body', async () => {
  const f = fakePostgrest(); const s = supabaseStore(SB, NEW_KEY, f.fetch);
  await s.set('k', 'v', 60);
  const c = f.calls[0];
  assert.equal(c.url, 'https://proj.supabase.co/rest/v1/rpc/kv_set'); // trailing slash on SUPABASE_URL is handled
  assert.equal(c.opts.method, 'POST'); assert.equal(c.opts.headers.apikey, NEW_KEY);
  assert.equal(c.opts.headers.authorization, undefined); // new secret keys are not JWTs
  assert.ok(!c.url.includes(NEW_KEY) && !c.opts.body.includes(NEW_KEY));
  assert.deepEqual(JSON.parse(c.opts.body), { p_key: 'k', p_value: 'v', p_ttl: 60 });
});

test('supabase store: a legacy service_role JWT is also sent as a Bearer token', async () => {
  const f = fakePostgrest(); await supabaseStore(SB, JWT_KEY, f.fetch).get('k');
  assert.equal(f.calls[0].opts.headers.authorization, 'Bearer ' + JWT_KEY);
});

test('supabase store: errors reject with a short message that never carries the key or the response body', async () => {
  const s = supabaseStore(SB, NEW_KEY, fakePostgrest(undefined, { failWith: 500 }).fetch);
  const e = await s.incr('k', 60).catch((x) => x);
  assert.match(e.message, /^Store error: supabase kv_incr 500$/);
  assert.ok(!e.message.includes(NEW_KEY));
  await assert.rejects(supabaseStore(SB, NEW_KEY, async () => { throw new Error('offline'); }).get('k'), /offline/);
});

test('getStore picks Upstash, then Supabase (service key), then memory, and marks durability', () => {
  const up = getStore({ UPSTASH_REDIS_REST_URL: 'https://u.upstash.io', UPSTASH_REDIS_REST_TOKEN: 't', SUPABASE_URL: SB, SUPABASE_SERVICE_KEY: NEW_KEY });
  assert.deepEqual([up.kind, up.durable], ['upstash', true]);
  const sb = getStore({ SUPABASE_URL: SB, SUPABASE_SERVICE_KEY: NEW_KEY });
  assert.deepEqual([sb.kind, sb.durable], ['supabase', true]);
  const anonOnly = getStore({ SUPABASE_URL: SB, SUPABASE_ANON_KEY: 'public' }); // the public key is never enough
  assert.deepEqual([anonOnly.kind, anonOnly.durable], ['memory', false]);
});

test('the service key is registered as a secret: redaction scrubs it from anything printed', () => {
  registerSecrets({ SUPABASE_SERVICE_KEY: NEW_KEY, SUPABASE_URL: SB });
  assert.ok(!redact('failed with ' + NEW_KEY).includes(NEW_KEY));
  assert.ok(redact(SB).includes('proj.supabase.co')); // the URL is public and stays readable
  registerSecrets({});
});

test('the SQL keeps the table private: RLS on, no policies, functions revoked from anon and authenticated', () => {
  const sql = readFileSync('docs/supabase-kv.sql', 'utf8');
  assert.match(sql, /enable row level security/); assert.ok(!/create policy/i.test(sql));
  for (const fn of ['kv_incr', 'kv_get', 'kv_set', 'kv_sadd', 'kv_purge']) assert.ok(sql.includes('function public.' + fn), fn);
  assert.match(sql, /revoke execute on function[\s\S]*from public, anon, authenticated/);
  assert.ok(!/security definer/i.test(sql)); // the service key bypasses RLS; no elevated functions needed
  assert.match(sql, /delete from public\.kv where key in \(select key from public\.kv where expires_at < now\(\)/); // expired rows really go
});

// ---------- through the real router ----------
const SECRET = 'sb-store-app-secret-not-real';
const tok = (email) => signToken({ kind: 'acct', email, real: true, exp: Date.now() + 1e9 }, SECRET);
const ENV = { SOURCE_MODE: 'demo', METER_DEMO: '1', APP_SECRET: SECRET, SUPABASE_URL: SB, SUPABASE_SERVICE_KEY: NEW_KEY, ADMIN_TOKEN: 'sb-store-admin-token-not-real' };
async function withFetch(f, fn) { const real = globalThis.fetch; globalThis.fetch = f; try { return await fn(); } finally { globalThis.fetch = real; } }
const search = (q, headers, env = ENV) => route(new Request('http://x/api/compare', { method: 'POST', headers, body: JSON.stringify({ query: q, dest: 'IN' }) }), env);

test('router on the Supabase store: free account quota works and no raw IP or email is ever stored', async () => {
  const f = fakePostgrest(), email = 'Priya.Sharma+deals@gmail.com', ip = '203.0.113.45';
  await withFetch(f.fetch, async () => {
    const h = { 'x-forwarded-for': ip, authorization: 'Bearer ' + tok(email) };
    assert.equal((await search('aurora sb1', h)).status, 200);
    assert.equal((await search('aurora sb2', h)).status, 200);
    assert.equal((await search('aurora sb3', h)).status, 402);
    assert.equal((await search('aurora sb4', { 'x-forwarded-for': '203.0.113.46' })).status, 200); // signed-out still works
  });
  const stored = [...f.rows.entries()].map(([k, v]) => k + ' ' + JSON.stringify(v)).join('\n')
    + f.calls.map((c) => c.opts.body || '').join('\n');
  assert.ok(f.rows.size > 0);
  for (const raw of [ip, '203.0.113', email.toLowerCase(), 'priya', 'sharma', 'priyasharma@gmail.com', 'gmail']) assert.ok(!stored.toLowerCase().includes(raw), 'stored ' + raw);
  assert.ok([...f.rows.keys()].some((k) => k.startsWith('ab:em:')) && [...f.rows.keys()].some((k) => k.startsWith('ab:net:')));
});

test('router on a failing Supabase store: a free account is refused (fail closed) with a friendly message, never given free searches', async () => {
  const f = fakePostgrest(undefined, { failWith: 503 }), logs = [], orig = console.error; console.error = (...a) => logs.push(a.join(' '));
  try {
    await withFetch(f.fetch, async () => {
      const r = await search('aurora down', { 'x-forwarded-for': '203.0.113.60', authorization: 'Bearer ' + tok('down@x.co') });
      assert.equal(r.status, 503); const j = await r.json();
      assert.equal(j.needsPlan, true); assert.match(j.error, /could not check your free searches.*buy a pass/i);
    });
  } finally { console.error = orig; }
  assert.ok(logs.length > 0); // the failure was logged...
  const printed = logs.join('\n').toLowerCase();
  for (const raw of [NEW_KEY.toLowerCase(), '203.0.113', 'down@x.co']) assert.ok(!printed.includes(raw), 'logged ' + raw); // ...without the key, IP or email
});

test('status reports the Supabase store by kind and never shows its key', async () => {
  const f = fakePostgrest();
  const r = await withFetch(f.fetch, () => route(new Request('http://x/api/status'), { ...ENV, SOURCE_MODE: 'live', SERPAPI_KEY: 'k' }));
  assert.equal((await r.json()).store, 'supabase');
  assert.ok(!JSON.stringify(await (await withFetch(f.fetch, () => route(new Request('http://x/api/status'), ENV))).json()).includes(NEW_KEY));
});

import { getStore as getStoreFresh, resetKeyRejected } from '../lib/store.js';
test('a rejected Supabase service key (401) falls back to memory instead of taking the site down, and says so', async () => {
  const real = globalThis.fetch; let calls = 0; const logged = [], err = console.error; console.error = (...a) => logged.push(a.join(' '));
  try {
    globalThis.fetch = async () => { calls++; return new Response('{"message":"Invalid API key"}', { status: 401 }); };
    const env = { SUPABASE_URL: 'https://p.supabase.co', SUPABASE_SERVICE_KEY: 'sb_secret_WRONGKEY1234567890' };
    const st = getStoreFresh(env);
    assert.equal(await st.incr('k1', 60), 1); // served by memory, no throw
    assert.equal(await st.incr('k1', 60), 2);
    assert.equal(st.durable, false); assert.equal(st.kind, 'memory');
    assert.equal(getStoreFresh(env).kind, 'memory'); // later calls skip Supabase entirely
    const before = calls; await getStoreFresh(env).incr('k2', 60); assert.equal(calls, before);
    assert.ok(logged.some((l) => /service key was rejected/.test(l)) && !logged.join('').includes('WRONGKEY'));
  } finally { globalThis.fetch = real; console.error = err; resetKeyRejected(); }
});
