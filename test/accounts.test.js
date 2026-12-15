import test from 'node:test';
import assert from 'node:assert/strict';
import { supabaseUser } from '../lib/auth.js';
import { addHistory, listHistory, clearHistory } from '../lib/history.js';
import { memoryStore } from '../lib/store.js';
import { route } from '../lib/router.js';

const ENV = { SUPABASE_URL: 'https://proj.supabase.co/', SUPABASE_ANON_KEY: 'public-anon' };
const JWT = 'aaa.bbb.ccc';
const reply = (status, body) => async (url, opts) => { reply.last = { url, opts }; return { ok: status === 200, status, json: async () => body }; };

test('managed login: a token Supabase accepts becomes an account; the key and token are sent as headers, not in the URL', async () => {
  const u = await supabaseUser('t1.t1.t1', ENV, reply(200, { id: 'uuid-1', email: 'A@X.co', email_confirmed_at: '2026-12-01', user_metadata: { full_name: 'Asha K' }, app_metadata: { provider: 'google' } }));
  assert.deepEqual(u, { id: 'uuid-1', email: 'a@x.co', name: 'Asha K', real: true, provider: 'google' });
  assert.equal(reply.last.url, 'https://proj.supabase.co/auth/v1/user');
  assert.equal(reply.last.opts.headers.apikey, 'public-anon'); assert.equal(reply.last.opts.headers.authorization, 'Bearer t1.t1.t1');
});

test('managed login: unconfirmed email is not "real"; rejected, malformed or unconfigured tokens give nothing', async () => {
  assert.equal((await supabaseUser('t2.t2.t2', ENV, reply(200, { id: 'u2', email: 'b@x.co' }))).real, false);
  assert.equal(await supabaseUser('t3.t3.t3', ENV, reply(401, { msg: 'bad' })), null);
  assert.equal(await supabaseUser('t4.t4.t4', ENV, async () => { throw new Error('down'); }), null);
  assert.equal(await supabaseUser('not-a-jwt', ENV, reply(200, { id: 'x' })), null);
  assert.equal(await supabaseUser(JWT, {}, reply(200, { id: 'x' })), null);
  assert.equal(await supabaseUser('t5.t5.t5', ENV, reply(200, { id: 42 })), null); // wrong shape
});

test('managed login: a successful lookup is cached briefly so one page load is not many round trips', async () => {
  let calls = 0; const f = async () => { calls++; return { ok: true, json: async () => ({ id: 'u6', email: 'c@x.co', email_confirmed_at: 'x' }) }; };
  await supabaseUser('t6.t6.t6', ENV, f, 1000); await supabaseUser('t6.t6.t6', ENV, f, 2000);
  assert.equal(calls, 1);
  await supabaseUser('t6.t6.t6', ENV, f, 70000); assert.equal(calls, 2); // expired after 60s
});

test('saved searches: newest first, capped at 30, per account, and erasable', async () => {
  const s = memoryStore();
  for (let i = 0; i < 35; i++) await addHistory(s, 'u1', { q: 'item ' + i }, 'salt');
  const list = await listHistory(s, 'u1', 'salt');
  assert.equal(list.length, 30); assert.equal(list[0].q, 'item 34');
  assert.deepEqual(await listHistory(s, 'u2', 'salt'), []);
  await clearHistory(s, 'u1', 'salt'); assert.deepEqual(await listHistory(s, 'u1', 'salt'), []);
  assert.ok(![...Object.keys(s)].join().includes('u1'));
});

test('API: /me and /history need a real signed-in account, and /status never leaks tokens', async () => {
  assert.equal((await route(new Request('http://x/api/me'), {})).status, 401);
  assert.equal((await route(new Request('http://x/api/history'), {})).status, 401);
  const st = await (await route(new Request('http://x/api/status'), ENV)).json();
  assert.deepEqual(st.auth.supabase, { url: 'https://proj.supabase.co', anonKey: 'public-anon' });
  assert.equal(st.auth.demo, false); // demo sign-in turns off once real login exists
  assert.ok(!JSON.stringify(st).includes('APP_SECRET'));
});
