import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canonicalEmail, isDisposableEmail, networkPrefix, hmacId, abuseConfig, verifyTurnstile, reserveFreeSearch, commitFreeSearch } from '../lib/abuse.js';
import { DISPOSABLE_DOMAINS, LAST_REVIEWED } from '../lib/disposable-emails.js';
import { memoryStore } from '../lib/store.js';
import { recordAbuse, abuseReport, ABUSE_REASONS } from '../lib/analytics.js';
import { CSP } from '../lib/security.js';
import { route } from '../lib/router.js';
import { signToken } from '../lib/plans.js';

const SECRET = 'abuse-test-app-secret-not-real';
const ENV = { APP_SECRET: SECRET };

// ---------- canonical email ----------
test('canonical email: Gmail ignores dots', () => assert.equal(canonicalEmail('a.s.h.a@gmail.com'), 'asha@gmail.com'));
test('canonical email: Gmail +tags are dropped', () => assert.equal(canonicalEmail('asha+deals+2@gmail.com'), 'asha@gmail.com'));
test('canonical email: googlemail.com is gmail.com', () => assert.equal(canonicalEmail('A.sha+x@GoogleMail.com'), 'asha@gmail.com'));
test('canonical email: case is folded', () => assert.equal(canonicalEmail('ASHA@Example.ORG'), 'asha@example.org'));
test('canonical email: surrounding whitespace is trimmed, inner whitespace is invalid', () => {
  assert.equal(canonicalEmail('  asha@gmail.com \n'), 'asha@gmail.com');
  assert.equal(canonicalEmail('as ha@gmail.com'), null);
});
test('canonical email: zero-width and soft-hyphen characters are removed', () => assert.equal(canonicalEmail('as​h­a@gm‍ail.com'), 'asha@gmail.com'));
test('canonical email: full-width letters are folded by NFKC', () => assert.equal(canonicalEmail('ａｓｈａ@ｇｍａｉｌ.com'), 'asha@gmail.com'));
test('canonical email: a trailing dot on the domain is dropped', () => assert.equal(canonicalEmail('asha@gmail.com.'), 'asha@gmail.com'));
test('canonical email: Outlook family drops +tags but keeps dots (dots are significant there)', () => {
  assert.equal(canonicalEmail('a.sha+news@outlook.com'), 'a.sha@outlook.com');
  assert.equal(canonicalEmail('a.sha+x@hotmail.com'), 'a.sha@hotmail.com');
  assert.notEqual(canonicalEmail('a.sha@outlook.com'), canonicalEmail('asha@outlook.com'));
});
test('canonical email: Yahoo "-" addresses and "+" are left alone (separate mailboxes there)', () => {
  assert.equal(canonicalEmail('asha-shop@yahoo.com'), 'asha-shop@yahoo.com');
  assert.equal(canonicalEmail('asha+x@yahoo.com'), 'asha+x@yahoo.com');
});
test('canonical email: Proton aliases share one namespace', () => {
  const c = canonicalEmail('asha@proton.me');
  for (const e of ['asha@protonmail.com', 'Asha+x@pm.me', 'asha@protonmail.ch']) assert.equal(canonicalEmail(e), c, e);
});
test('canonical email: unknown domains keep +tags (conservative, a wrong merge would deny a real person)', () => assert.equal(canonicalEmail('a+b@company.example'), 'a+b@company.example'));
test('canonical email: invalid input gives null', () => {
  for (const v of [null, undefined, 42, '', 'no-at', '@gmail.com', 'a@', 'a@localhost', '+tag@gmail.com', 'x'.repeat(400) + '@gmail.com']) assert.equal(canonicalEmail(v), null, String(v).slice(0, 20));
});
test('canonical email: an internationalised domain becomes punycode', () => assert.equal(canonicalEmail('a@bücher.example'), 'a@xn--bcher-kva.example'));
test('canonical email: Cyrillic look-alikes are NOT folded (documented limit, never guessed)', () => assert.notEqual(canonicalEmail('аsha@gmail.com'), 'asha@gmail.com'));

// ---------- disposable domains ----------
test('disposable: known temporary inboxes are blocked', () => {
  for (const e of ['x@mailinator.com', 'x@guerrillamail.com', 'x@yopmail.com', 'x@10minutemail.com', 'x@temp-mail.org']) assert.equal(isDisposableEmail(e), true, e);
});
test('disposable: subdomains of a listed domain are blocked too', () => assert.equal(isDisposableEmail('x@eu.mx.mailinator.com'), true));
test('disposable: case, whitespace and invisible characters do not get around the list', () => assert.equal(isDisposableEmail('  X@MailInator​.com '), true));
test('disposable: mainstream and test domains are not blocked', () => {
  for (const e of ['x@gmail.com', 'x@outlook.com', 'x@yahoo.com', 'x@icloud.com', 'x@proton.me', 'x@x.co', 'x@example.test', 'x@notmailinator.com', null]) assert.equal(isDisposableEmail(e), false, String(e));
});
test('disposable: the list is clean data with a recent review date', () => {
  assert.match(LAST_REVIEWED, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(Date.now() - Date.parse(LAST_REVIEWED) < 400 * 86400000, 'review the disposable list at least once a year');
  assert.ok(DISPOSABLE_DOMAINS.size >= 100);
  for (const d of DISPOSABLE_DOMAINS) assert.match(d, /^[a-z0-9-]+(\.[a-z0-9-]+)+$/, d);
  for (const d of ['gmail.com', 'outlook.com', 'hotmail.com', 'yahoo.com', 'icloud.com', 'proton.me', 'x.co']) assert.ok(!DISPOSABLE_DOMAINS.has(d), d);
});

// ---------- network keys ----------
test('network: IPv4 is grouped by /24', () => {
  assert.equal(networkPrefix('203.0.113.7'), '203.0.113.0/24');
  assert.equal(networkPrefix('203.0.113.250'), networkPrefix('203.0.113.1'));
  assert.notEqual(networkPrefix('203.0.114.1'), networkPrefix('203.0.113.1'));
});
test('network: IPv4 with a port and IPv4-mapped IPv6 give the same /24', () => {
  assert.equal(networkPrefix('203.0.113.7:4431'), '203.0.113.0/24');
  assert.equal(networkPrefix('::ffff:203.0.113.9'), '203.0.113.0/24');
});
test('network: IPv6 is expanded and grouped by /64 by default (one home or phone)', () => {
  assert.equal(networkPrefix('2001:db8:abcd:12::1'), '2001:db8:abcd:12::/64');
  assert.equal(networkPrefix('2001:0DB8:ABCD:0012:aaaa:bbbb:cccc:dddd'), '2001:db8:abcd:12::/64');
  assert.equal(networkPrefix('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(networkPrefix('::1'), '0:0:0:0::/64');
});
test('network: IPv6 /48 and /56 are available for a coarser grouping', () => {
  assert.equal(networkPrefix('2001:db8:abcd:12ff::1', 48), '2001:db8:abcd::/48');
  assert.equal(networkPrefix('2001:db8:abcd:12ff::1', 56), '2001:db8:abcd:1200::/56');
  assert.equal(abuseConfig({ ABUSE_IPV6_PREFIX: '48' }).v6bits, 48); assert.equal(abuseConfig({ ABUSE_IPV6_PREFIX: '33' }).v6bits, 64);
});
test('network: bracketed IPv6 with a port, and a zone id, are understood', () => {
  assert.equal(networkPrefix('[2001:db8:1:2::5]:443'), '2001:db8:1:2::/64');
  assert.equal(networkPrefix('fe80::1%eth0'), 'fe80:0:0:0::/64');
});
test('network: unreadable addresses give null (skipped, never lumped together)', () => {
  for (const v of ['unknown', '', null, '999.1.1.1', '1.2.3', 'not:an:ip::zz', '1.2.3.4.5']) assert.equal(networkPrefix(v), null, String(v));
});
test('hashes are keyed on the server secret, short, and never contain the input', () => {
  const a = hmacId('net', '203.0.113.0/24', 's1'), b = hmacId('net', '203.0.113.0/24', 's2');
  assert.match(a, /^[0-9a-f]{24}$/); assert.notEqual(a, b);
  assert.notEqual(hmacId('net', 'x', 's1'), hmacId('email', 'x', 's1')); // kinds are separated
});

// ---------- config ----------
test('config: safe defaults, env overrides, junk falls back, ABUSE_GUARD=0 turns it off', () => {
  const d = abuseConfig({});
  assert.deepEqual([d.on, d.retentionDays, d.perNetwork, d.netWindowDays, d.v6bits, d.turnstile], [true, 90, 10, 30, 64, null]);
  const o = abuseConfig({ ABUSE_GUARD: '0', ABUSE_RETENTION_DAYS: '30', FREE_TRIALS_PER_NETWORK: '4' });
  assert.deepEqual([o.on, o.retentionDays, o.perNetwork], [false, 30, 4]);
  assert.deepEqual([abuseConfig({ FREE_TRIALS_PER_NETWORK: 'lots' }).perNetwork, abuseConfig({ ABUSE_RETENTION_DAYS: '-5' }).retentionDays], [10, 90]);
  assert.equal(abuseConfig({ TURNSTILE_SECRET: 's' }).turnstile, null); // both keys or nothing
});

// ---------- Turnstile ----------
const tsReply = (body) => { const f = async (url, opts) => { f.last = { url, opts }; return { ok: true, json: async () => body }; }; return f; };
test('turnstile: a missing or oversized token fails without a network call', async () => {
  const f = tsReply({ success: true });
  assert.deepEqual(await verifyTurnstile(undefined, 's', f), { ok: false, reason: 'missing' });
  assert.deepEqual(await verifyTurnstile('x'.repeat(3000), 's', f), { ok: false, reason: 'missing' });
  assert.equal(f.last, undefined);
});
test('turnstile: a valid token passes; secret and token are POSTed in the body, no visitor IP is sent', async () => {
  const f = tsReply({ success: true });
  assert.deepEqual(await verifyTurnstile('tok', 'the-secret', f), { ok: true });
  assert.equal(f.last.url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
  const p = new URLSearchParams(f.last.opts.body);
  assert.deepEqual([p.get('secret'), p.get('response'), p.has('remoteip')], ['the-secret', 'tok', false]);
  assert.ok(!f.last.url.includes('the-secret'));
});
test('turnstile: an invalid token is refused', async () => assert.deepEqual(await verifyTurnstile('tok', 's', tsReply({ success: false, 'error-codes': ['invalid-input-response'] })), { ok: false, reason: 'invalid' }));
test('turnstile: a network error is reported as unreachable (and refused)', async () => assert.deepEqual(await verifyTurnstile('tok', 's', async () => { throw new Error('down'); }), { ok: false, reason: 'unreachable' }));

// ---------- the gate, directly ----------
let n = 0;
const acct = (email, id = 'acct-' + ++n) => ({ id, email, real: true });
const q = () => ({ keys: [], reserved: false, keep: false, used: 0, netKey: null });
const gate = (store, account, opts = {}) => { const quota = q(); return reserveFreeSearch(store, { account, ip: '198.51.100.10', env: ENV, limit: 2, quota, ...opts }).then(() => quota, (e) => Object.assign(e, { quota })); };
const refund = async (s, quota) => { for (const k of quota.keys) await s.incrby(k, -1); };
const keepIt = async (s, quota, env = ENV) => { quota.keep = true; await commitFreeSearch(s, quota, env); };

test('gate: a disposable inbox gets no free searches, with the reason and the next step', async () => {
  const s = memoryStore(), r = await gate(s, acct('x@mailinator.com'));
  assert.equal(r.status, 402); assert.equal(r.needsPlan, true); assert.match(r.message, /permanent email.*buy a pass/);
  assert.deepEqual(r.quota.keys, []); // nothing reserved
  assert.equal((await abuseReport(s, 1)).disposable, 1);
});

test('gate: two accounts with the same canonical Gmail share one trial', async () => {
  const s = memoryStore();
  for (const e of ['asha@gmail.com', 'asha@gmail.com']) { const r = await gate(s, acct(e, 'first')); assert.ok(!r.status); await keepIt(s, r); }
  const r = await gate(s, acct('a.sha+again@googlemail.com', 'second'));
  assert.equal(r.status, 402); assert.match(r.message, /email address.*already used/); assert.equal(r.quota.keys.length, 0);
});

test('gate: a used search on one variant leaves only the remainder for another', async () => {
  const s = memoryStore();
  const a = await gate(s, acct('ravi@gmail.com', 'r1')); await keepIt(s, a);
  const b = await gate(s, acct('r.a.v.i+2@gmail.com', 'r2')); assert.equal(b.used, 2); await keepIt(s, b); // the email counter is at 2
  assert.equal((await gate(s, acct('ravi+3@gmail.com', 'r3'))).status, 402);
});

test('gate: velocity limit per network, counted only for kept trials, other networks unaffected', async () => {
  const s = memoryStore(), env = { ...ENV, FREE_TRIALS_PER_NETWORK: '3', CONTACT_EMAIL: 'help@landed.example' };
  for (let i = 0; i < 3; i++) { const r = await gate(s, acct(`n${i}@x.co`), { env, ip: `198.51.100.${i + 1}` }); assert.ok(!r.status); await keepIt(s, r, env); }
  const fail = await gate(s, acct('n9@x.co'), { env, ip: '198.51.100.200' }); // same /24, different address
  assert.equal(fail.status, 402); assert.match(fail.message, /network.*buy a pass.*help@landed\.example/i);
  assert.ok(!(await gate(s, acct('n10@x.co'), { env, ip: '198.51.101.1' })).status); // the next /24 is a different network
  assert.equal((await abuseReport(s, 1)).network, 1);
});

test('gate: a trial that ends without results is refunded and does not count against the network', async () => {
  const s = memoryStore(), env = { ...ENV, FREE_TRIALS_PER_NETWORK: '1' };
  for (let i = 0; i < 3; i++) { const r = await gate(s, acct('same@x.co', 'nr'), { env, ip: '198.51.100.9' }); assert.ok(!r.status); await refund(s, r); }
  const r = await gate(s, acct('same@x.co', 'nr'), { env }); await keepIt(s, r, env);
  assert.equal((await gate(s, acct('other@x.co'), { env, ip: '198.51.100.50' })).status, 402);
});

test('gate: the network is checked only when a NEW trial starts, never on the second search', async () => {
  const s = memoryStore(), env = { ...ENV, FREE_TRIALS_PER_NETWORK: '1' }, me = acct('second@x.co');
  const a = await gate(s, me, { env }); await keepIt(s, a, env); // this fills the network
  const b = await gate(s, me, { env }); assert.ok(!b.status); assert.equal(b.netKey, null);
});

test('gate: ABUSE_GUARD=0 turns off the disposable, email and network checks (the account limit stays)', async () => {
  const s = memoryStore(), env = { ...ENV, ABUSE_GUARD: '0', FREE_TRIALS_PER_NETWORK: '1' };
  const r = await gate(s, acct('x@mailinator.com', 'off1'), { env }); assert.ok(!r.status); await keepIt(s, r, env);
  assert.deepEqual(r.keys.map((k) => k.split(':')[0]), ['free']);
  assert.ok(!(await gate(s, acct('y@mailinator.com', 'off2'), { env })).status);
  const again = await gate(s, acct('x@mailinator.com', 'off1'), { env }); await keepIt(s, again, env);
  assert.equal((await gate(s, acct('x@mailinator.com', 'off1'), { env })).status, 402);
});

test('gate: without APP_SECRET no hashed fraud keys are written (they would be guessable), the account limit still holds', async () => {
  const s = memoryStore(), r = await gate(s, acct('nosalt@x.co', 'ns'), { env: {} });
  assert.deepEqual(r.keys.map((k) => k.split(':')[0]), ['free']); assert.equal(r.netKey, null);
});

test('gate: parallel first searches cannot pass the quota on the account or the email', async () => {
  const s = memoryStore();
  const all = await Promise.all(Array.from({ length: 6 }, (_, i) => gate(s, acct('par@gmail.com', i % 2 ? 'pa' : 'pb'))));
  assert.equal(all.filter((r) => !r.status).length, 2);
  for (const r of all) if (r.status) await refund(s, r.quota);
});

test('gate fails CLOSED: a store error refuses the free search with a friendly 503, and reserves nothing', async () => {
  const s = { ...memoryStore(), get: async () => { throw new Error('store down'); } };
  const orig = console.error; console.error = () => {};
  try {
    const r = await gate(s, acct('down@x.co'));
    assert.equal(r.status, 503); assert.equal(r.needsPlan, true); assert.match(r.message, /could not check your free searches.*Try again.*pass/);
    assert.deepEqual(r.quota.keys, []);
  } finally { console.error = orig; }
});

test('gate fails CLOSED mid-reservation: the account search already taken stays refundable', async () => {
  const base = memoryStore(), s = { ...base, incr: async (k, t) => { if (k.startsWith('ab:em:')) throw new Error('down'); return base.incr(k, t); } };
  const orig = console.error; console.error = () => {};
  try {
    const r = await gate(s, acct('mid@x.co', 'mid'));
    assert.equal(r.status, 503); assert.equal(r.quota.keys.length, 1); assert.ok(r.quota.keys[0].startsWith('free:'));
    await refund(base, r.quota); assert.equal(await base.get(r.quota.keys[0]), '0');
  } finally { console.error = orig; }
});

test('retention: the email marker expires after ABUSE_RETENTION_DAYS, the network count after 30 days', async () => {
  let t = Date.parse('2026-01-01T00:00:00Z'); const s = memoryStore(() => t), env = { ...ENV, FREE_TRIALS_PER_NETWORK: '1' };
  const r = await gate(s, acct('keep@gmail.com', 'k1'), { env }); await keepIt(s, r, env);
  const [emailKey] = r.keys.filter((k) => k.startsWith('ab:em:'));
  t += 29 * 86400000; assert.equal((await gate(s, acct('fresh@x.co'), { env })).status, 402); // network still full
  t += 2 * 86400000; assert.ok(!(await gate(s, acct('fresh2@x.co'), { env })).status); // 31 days: network window over
  assert.equal(await s.get(emailKey), '1');
  t += 60 * 86400000; assert.equal(await s.get(emailKey), null); // 91 days: the email marker is gone
});

test('privacy: no raw IP, email or local part in any key the gate writes', async () => {
  const seen = [], base = memoryStore();
  const s = { ...base, incr: (k, t) => { seen.push(k); return base.incr(k, t); }, set: (k, v, t) => { seen.push(k + '=' + v); return base.set(k, v, t); }, incrby: (k, v) => { seen.push(k); return base.incrby(k, v); } };
  const env = { ...ENV, TURNSTILE_SECRET: 's', TURNSTILE_SITE_KEY: 'site' };
  const r = await gate(s, acct('Meera.Iyer+x@gmail.com', 'meera-account-uuid'), { env, ip: '192.0.2.77', token: 't', fetchFn: tsReply({ success: true }) });
  await keepIt(s, r, env);
  const all = seen.join('\n').toLowerCase();
  assert.ok(seen.length >= 4);
  for (const raw of ['192.0.2', 'meera', 'iyer', 'gmail', 'meera-account-uuid']) assert.ok(!all.includes(raw), raw);
});

// ---------- turnstile through the gate ----------
const TSENV = { ...ENV, TURNSTILE_SECRET: 'ts-secret-not-real', TURNSTILE_SITE_KEY: 'ts-site-key-public' };
test('gate + turnstile off: no token needed', async () => assert.ok(!(await gate(memoryStore(), acct('tsoff@x.co'))).status));
test('gate + turnstile on, valid token: passes once, then an hour of retries need no new check', async () => {
  const s = memoryStore(), me = acct('tsok@x.co'), f = tsReply({ success: true });
  const a = await gate(s, me, { env: TSENV, token: 'good', fetchFn: f }); assert.ok(!a.status); await refund(s, a); // e.g. a "which size?" answer
  f.last = undefined;
  const b = await gate(s, me, { env: TSENV, fetchFn: f }); assert.ok(!b.status); assert.equal(f.last, undefined);
});
test('gate + turnstile on, invalid token: 403 asking for the check, nothing reserved', async () => {
  const s = memoryStore(), r = await gate(s, acct('tsbad@x.co'), { env: TSENV, token: 'bad', fetchFn: tsReply({ success: false }) });
  assert.equal(r.status, 403); assert.equal(r.needsPlan, false); assert.deepEqual(r.extra, { needsChallenge: true });
  assert.match(r.message, /quick check/); assert.deepEqual(r.quota.keys, []);
  assert.equal((await abuseReport(s, 1)).challenge, 1);
});
test('gate + turnstile on, Cloudflare unreachable: refused with a try-again message', async () => {
  const r = await gate(memoryStore(), acct('tsnet@x.co'), { env: TSENV, token: 'tok', fetchFn: async () => { throw new Error('offline'); } });
  assert.equal(r.status, 403); assert.match(r.message, /could not run the quick human check.*Try again/);
});
test('gate + turnstile is only asked on the first search of a trial', async () => {
  const s = memoryStore(), me = acct('tsfirst@x.co');
  const a = await gate(s, me, { env: TSENV, token: 'good', fetchFn: tsReply({ success: true }) }); await keepIt(s, a, TSENV);
  const b = await gate(s, me, { env: TSENV, fetchFn: async () => { throw new Error('must not be called'); } });
  assert.ok(!b.status);
});

// ---------- owner stats ----------
test('stats: denials are counted by reason from a fixed list; unknown reasons are ignored', async () => {
  const s = memoryStore();
  await recordAbuse(s, 'network'); await recordAbuse(s, 'network'); await recordAbuse(s, 'made-up');
  const r = await abuseReport(s, 7);
  assert.deepEqual(Object.keys(r), ABUSE_REASONS); assert.equal(r.network, 2);
  assert.ok(Object.values(r).every((v) => typeof v === 'number'));
});

test('every denial message names the reason and a next step', async () => {
  const s = memoryStore(), env = { ...ENV, FREE_TRIALS_PER_NETWORK: '1' };
  const msgs = [];
  msgs.push((await gate(s, acct('x@yopmail.com'), { env })).message);
  const a = await gate(s, acct('m@x.co', 'msg'), { env, ip: '192.0.2.1' }); await keepIt(s, a, env); const b = await gate(s, acct('m@x.co', 'msg'), { env, ip: '192.0.2.1' }); await keepIt(s, b, env);
  msgs.push((await gate(s, acct('m@x.co', 'msg'), { env })).message); // account used up
  msgs.push((await gate(s, acct('m@x.co', 'msg-2'), { env })).message); // email used up
  msgs.push((await gate(s, acct('new@x.co'), { env, ip: '192.0.2.99' })).message); // network
  for (const m of msgs) assert.match(m, /buy a pass|Buy a pass/, m);
  assert.ok(msgs.every((m) => !/—/.test(m)));
});

// ---------- through the router ----------
const R = { SOURCE_MODE: 'demo', METER_DEMO: '1', APP_SECRET: SECRET, ADMIN_TOKEN: 'abuse-test-admin-token-long' };
const tok = (email, real = true) => signToken({ kind: 'acct', email, real, exp: Date.now() + 1e9 }, SECRET);
const S = (qy, headers, env = R, extra = {}) => route(new Request('http://x/api/compare', { method: 'POST', headers: { 'x-forwarded-for': '192.0.2.150', ...headers }, body: JSON.stringify({ query: qy, dest: 'IN', ...extra }) }), env);

test('router: a disposable-email account is told why and offered a pass', async () => {
  const r = await S('aurora d1', { authorization: 'Bearer ' + tok('shop@mailinator.com') });
  assert.equal(r.status, 402); const j = await r.json(); assert.equal(j.needsPlan, true); assert.match(j.error, /temporary inbox/);
});

test('router: a pass holder never meets the guard, even with a disposable email or a full network', async () => {
  const pass = signToken({ plan: 'day', sid: 'cs_test_abusepass', exp: Date.now() + 1e9 }, SECRET);
  const env = { ...R, FREE_TRIALS_PER_NETWORK: '1' };
  for (let i = 0; i < 3; i++) assert.equal((await S('aurora p' + i, { authorization: 'Bearer ' + tok('buyer@mailinator.com'), 'x-plan-token': pass, 'x-forwarded-for': '192.0.2.160' }, env)).status, 200);
});

test('router: the signed-out link check is unaffected by the guard', async () => {
  const env = { ...R, FREE_TRIALS_PER_NETWORK: '1', TURNSTILE_SECRET: 'x-secret-not-real', TURNSTILE_SITE_KEY: 'site' };
  const r = await S('aurora anon', { 'x-forwarded-for': '192.0.2.170' }, env);
  assert.equal(r.status, 200); const j = await r.json(); assert.equal(j.gated, true);
});

test('router: with Turnstile on, the first free search asks for the check and the status shows only the site key', async () => {
  const env = { ...R, TURNSTILE_SECRET: 'turnstile-secret-not-real', TURNSTILE_SITE_KEY: 'site-key-public' };
  const r = await S('aurora ts', { authorization: 'Bearer ' + tok('tsrouter@x.co'), 'x-forwarded-for': '192.0.2.180' }, env);
  assert.equal(r.status, 403); const j = await r.json(); assert.equal(j.needsChallenge, true); assert.ok(!j.needsPlan);
  const st = await (await route(new Request('http://x/api/status'), env)).text();
  assert.ok(st.includes('"turnstileSiteKey":"site-key-public"')); assert.ok(!st.includes('turnstile-secret-not-real'));
  const off = await (await route(new Request('http://x/api/status'), { ...env, ABUSE_GUARD: '0' })).json();
  assert.equal(off.turnstileSiteKey, null);
});

test('router: owner stats show denial counts by reason, numbers only, and stay private', async () => {
  await S('aurora d2', { authorization: 'Bearer ' + tok('shop2@yopmail.com') });
  assert.equal((await route(new Request('http://x/api/stats'), R)).status, 404);
  const j = await (await route(new Request('http://x/api/stats', { headers: { authorization: 'Bearer ' + R.ADMIN_TOKEN } }), R)).json();
  assert.ok(j.freeTrialDenials.disposable >= 1); assert.equal(j.abuseGuard, true);
  assert.ok(!JSON.stringify(j.freeTrialDenials).includes('yopmail'));
});

test('CSP allows Cloudflare Turnstile scripts and frames, identically in all three configs', () => {
  assert.match(CSP, /script-src [^;]*https:\/\/challenges\.cloudflare\.com/);
  assert.match(CSP, /frame-src [^;]*https:\/\/challenges\.cloudflare\.com/);
  assert.ok(!/connect-src [^;]*challenges/.test(CSP)); // the browser never calls siteverify; only the server does
  for (const f of ['vercel.json', 'netlify.toml']) assert.ok(readFileSync(f, 'utf8').includes(CSP), f);
});

test('the frontend only loads Turnstile when the server asks, and sends the token once', () => {
  const js = readFileSync('public/app.js', 'utf8');
  assert.match(js, /needsChallenge\) return showChallenge/);
  assert.match(js, /if \(!status\?\.turnstileSiteKey\) return showFailure/);
  assert.match(js, /const turnstile = tsToken \|\| undefined; tsToken = null;/);
});
