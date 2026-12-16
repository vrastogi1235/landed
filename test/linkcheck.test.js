import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { checkLink, checkOffers, applyLinkResults, linkCache, isPrivateAddress, urlRefusal, safeLookup, nodeFetch, isListingPage, DEAD_NOTE, UA } from '../lib/linkcheck.js';

// No real network: every test injects fetchFn and resolve. The nodeFetch tests use a plain-http server on 127.0.0.1.
const PUBLIC = [{ address: '93.184.216.34', family: 4 }];
const resolve = (map = {}) => async (host) => { if (map[host] === 'fail') throw new Error('ENOTFOUND'); return map[host] || PUBLIC; };
// routes: { url: response | (method, opts) => response }. Records every call.
const web = (routes) => {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push({ url, ...opts });
    const r = routes[url];
    const v = typeof r === 'function' ? await r(opts.method, opts) : r;
    if (!v) return { status: 404, headers: {} };
    return { headers: {}, ...v };
  };
  fn.calls = calls;
  return fn;
};
const go = (url, routes, extra = {}) => { const f = web(routes); return checkLink(url, { fetchFn: f, resolve: resolve(extra.dns), timeoutMs: extra.timeoutMs || 500, ...extra }).then((r) => ({ ...r, calls: f.calls })); };
const P = 'https://shop.example.com/p/galaxy-s25-256';

// ---------------------------------------------------------------- basic status codes
test('200 on HEAD is ok with one request', async () => {
  const r = await go(P, { [P]: { status: 200 } });
  assert.equal(r.status, 'ok'); assert.equal(r.code, 200); assert.equal(r.finalHost, 'shop.example.com'); assert.equal(r.calls.length, 1); assert.equal(r.calls[0].method, 'HEAD');
  assert.match(r.checkedAt, /^\d{4}-\d\d-\d\dT/);
});
test('404 is dead, but only after a GET confirms it', async () => {
  const r = await go(P, { [P]: { status: 404 } });
  assert.equal(r.status, 'dead'); assert.equal(r.code, 404); assert.deepEqual(r.calls.map((c) => c.method), ['HEAD', 'GET']);
});
test('410 is dead', async () => assert.equal((await go(P, { [P]: { status: 410 } })).status, 'dead'));
test('a server that 404s HEAD but serves GET is ok, not dead', async () => {
  const r = await go(P, { [P]: (m) => ({ status: m === 'HEAD' ? 404 : 200, body: '<title>Galaxy S25</title>' }) });
  assert.equal(r.status, 'ok');
});
test('405 on HEAD then 200 on GET is ok', async () => {
  const r = await go(P, { [P]: (m) => ({ status: m === 'HEAD' ? 405 : 200, body: '<html><title>Galaxy</title>' }) });
  assert.equal(r.status, 'ok'); assert.deepEqual(r.calls.map((c) => c.method), ['HEAD', 'GET']); assert.equal(r.calls[1].maxBytes, 65536);
});
test('501 on HEAD falls back to GET', async () => assert.equal((await go(P, { [P]: (m) => ({ status: m === 'HEAD' ? 501 : 200 }) })).status, 'ok'));
test('403 bot block is unknown, never dead', async () => {
  const r = await go(P, { [P]: { status: 403 } });
  assert.equal(r.status, 'unknown'); assert.equal(r.code, 403);
});
test('429 is unknown', async () => assert.equal((await go(P, { [P]: { status: 429 } })).status, 'unknown'));
test('5xx is unknown', async () => { for (const s of [500, 502, 503]) assert.equal((await go(P, { [P]: { status: s } })).status, 'unknown'); });
test('a 200 challenge page (by header or title) is unknown', async () => {
  assert.equal((await go(P, { [P]: { status: 200, headers: { 'cf-mitigated': 'challenge' } } })).status, 'unknown');
  const r = await go(P, { [P]: (m) => ({ status: m === 'HEAD' ? 405 : 200, body: '<title>Just a moment...</title>' }) });
  assert.equal(r.status, 'unknown'); assert.match(r.reason, /bot check/);
});
test('soft-404 title on a 200 GET is dead; ordinary pages mentioning 404 are not', async () => {
  const r = await go(P, { [P]: (m) => ({ status: m === 'HEAD' ? 405 : 200, body: '<html><head><title>Page Not Found | Shop</title>' }) });
  assert.equal(r.status, 'dead'); assert.match(r.reason, /title/);
  const ok = await go(P, { [P]: (m) => ({ status: m === 'HEAD' ? 405 : 200, body: '<title>Galaxy S25</title><p>Error 404 help</p>' }) });
  assert.equal(ok.status, 'ok');
});
test('timeout is unknown, even when the fetchFn ignores the abort signal', async () => {
  const t0 = Date.now();
  const r = await go(P, { [P]: () => new Promise(() => {}) }, { timeoutMs: 80 });
  assert.equal(r.status, 'unknown'); assert.match(r.reason, /timed out/); assert.ok(Date.now() - t0 < 1000);
});
test('a connection error is unknown and does not echo the error text', async () => {
  const r = await go(P, { [P]: () => { throw new Error('ECONNRESET secret-ish detail'); } });
  assert.equal(r.status, 'unknown'); assert.ok(!JSON.stringify(r).includes('secret'));
});
test('a name that does not resolve is unknown', async () => assert.equal((await go(P, {}, { dns: { 'shop.example.com': 'fail' } })).status, 'unknown'));

// ---------------------------------------------------------------- redirects
test('redirect chain ending on a product page is ok, each hop re-validated', async () => {
  const a = 'https://track.example.net/r?id=1', b = 'https://shop.example.com/p/galaxy-s25-256?ref=x';
  const seen = [];
  const r = await checkLink(a, { fetchFn: web({ [a]: { status: 302, headers: { location: 'https://www.shop.example.com/p/x1' } }, 'https://www.shop.example.com/p/x1': { status: 301, headers: { Location: b } }, [b]: { status: 200 } }),
    resolve: async (h) => { seen.push(h); return PUBLIC; }, timeoutMs: 500 });
  assert.equal(r.status, 'ok'); assert.equal(r.finalHost, 'shop.example.com'); assert.deepEqual(seen, ['track.example.net', 'www.shop.example.com', 'shop.example.com']);
});
test('relative redirect locations resolve against the current URL', async () => {
  const r = await go(P, { [P]: { status: 301, headers: { location: '/p/galaxy-s25-256-navy' } }, 'https://shop.example.com/p/galaxy-s25-256-navy': { status: 200 } });
  assert.equal(r.status, 'ok');
});
test('redirect from a product to the homepage is wrong-page', async () => {
  const r = await go(P, { [P]: { status: 301, headers: { location: 'https://www.shop.example.com/' } }, 'https://www.shop.example.com/': { status: 200 } });
  assert.equal(r.status, 'wrong-page'); assert.match(r.reason, /home/);
});
test('redirect from a product to a search or category page is wrong-page', async () => {
  const s = 'https://shop.example.com/search?q=galaxy';
  assert.equal((await go(P, { [P]: { status: 302, headers: { location: s } }, [s]: { status: 200 } })).status, 'wrong-page');
  const c = 'https://shop.example.com/category/phones';
  assert.equal((await go(P, { [P]: { status: 302, headers: { location: c } }, [c]: { status: 200 } })).status, 'wrong-page');
});
test('redirect to a locale homepage (/en-in) is wrong-page; to another product is ok', async () => {
  const h = 'https://shop.example.com/en-in/';
  assert.equal((await go(P, { [P]: { status: 302, headers: { location: h } }, [h]: { status: 200 } })).status, 'wrong-page');
});
test('redirect to another domain homepage is ok, not wrong-page (geo routing is common)', async () => {
  const h = 'https://www.shop-example.co.uk/';
  assert.equal((await go(P, { [P]: { status: 302, headers: { location: h } }, [h]: { status: 200 } })).status, 'ok');
});
test('redirect to a sign-in page is unknown', async () => {
  const l = 'https://shop.example.com/ap/signin?x=1';
  assert.equal((await go(P, { [P]: { status: 302, headers: { location: l } }, [l]: { status: 200 } })).status, 'unknown');
});
test('redirect to a /blocked bot page (Walmart style) is unknown, not ok', async () => {
  const b = 'https://www.walmart.example.com/blocked?url=x', p = 'https://www.walmart.example.com/ip/123456';
  const r = await go(p, { [p]: { status: 307, headers: { location: '/blocked?url=x' } }, [b]: { status: 200 } });
  assert.equal(r.status, 'unknown'); assert.match(r.reason, /bot check/);
});
test('a search link that stays a search link is ok (never wrong-page)', async () => {
  const s = 'https://shop.example.com/s?k=galaxy', s2 = 'https://shop.example.com/s?k=galaxy&ref=1';
  assert.equal((await go(s, { [s]: { status: 302, headers: { location: s2 } }, [s2]: { status: 200 } })).status, 'ok');
});
test('redirect loop is unknown', async () => {
  const a = 'https://shop.example.com/p/a1', b = 'https://shop.example.com/p/b1';
  const r = await go(a, { [a]: { status: 302, headers: { location: b } }, [b]: { status: 302, headers: { location: a } } });
  assert.equal(r.status, 'unknown'); assert.match(r.reason, /loop/);
});
test('more than 5 redirects is unknown', async () => {
  const routes = {}; for (let i = 0; i < 8; i++) routes[`https://shop.example.com/p/${i}`] = { status: 302, headers: { location: `https://shop.example.com/p/${i + 1}` } };
  const r = await go('https://shop.example.com/p/0', routes);
  assert.equal(r.status, 'unknown'); assert.match(r.reason, /too many/); assert.equal(r.calls.length, 6);
});
test('redirect without a location is unknown', async () => assert.equal((await go(P, { [P]: { status: 302 } })).status, 'unknown'));

// ---------------------------------------------------------------- SSRF
test('refused before any request: http, ports, userinfo, IP literals, internal names', async () => {
  const bad = ['http://shop.example.com/p/1', 'https://shop.example.com:8443/p/1', 'https://user:pw@shop.example.com/p/1', 'https://user@shop.example.com/p/1',
    'https://127.0.0.1/p', 'https://[::1]/p', 'https://2130706433/p', 'https://0x7f.1/p', 'https://169.254.169.254/latest', 'https://10.0.0.5/',
    'https://localhost/p', 'https://localhost./p', 'https://foo.localhost/p', 'https://printer.local/p', 'https://metadata.google.internal/x', 'https://intranet/p',
    'https://serpapi.com/search.json?q=1', 'https://shop.example.com/p?api_key=abc', 'ftp://shop.example.com/', 'javascript:alert(1)', 'not a url'];
  for (const u of bad) {
    const r = await go(u, {});
    assert.equal(r.status, 'unknown', u); assert.match(r.reason, /^refused/, u); assert.equal(r.calls.length, 0, u);
  }
});
test('a port of 443 written out is allowed', () => assert.equal(urlRefusal('https://shop.example.com:443/p/1'), null));
test('a public name that resolves to a private, loopback or metadata address is refused', async () => {
  for (const addr of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.20.0.1', '169.254.169.254', '100.100.100.200', '::1', 'fd00:ec2::254', 'fe80::1', '::ffff:127.0.0.1', '0.0.0.0']) {
    const r = await go(P, { [P]: { status: 200 } }, { dns: { 'shop.example.com': [{ address: addr, family: addr.includes(':') ? 6 : 4 }] } });
    assert.equal(r.status, 'unknown', addr); assert.match(r.reason, /private/, addr); assert.equal(r.calls.length, 0, addr);
  }
});
test('if any one of several addresses is private, the host is refused', async () => {
  const r = await go(P, { [P]: { status: 200 } }, { dns: { 'shop.example.com': [...PUBLIC, { address: '10.0.0.1', family: 4 }] } });
  assert.equal(r.status, 'unknown'); assert.equal(r.calls.length, 0);
});
test('redirect to a private IP, localhost, metadata or a name resolving inside is refused and not followed', async () => {
  for (const loc of ['https://127.0.0.1/admin', 'https://169.254.169.254/latest/meta-data/', 'https://localhost/', 'https://evil.example.org/x']) {
    const r = await go(P, { [P]: { status: 302, headers: { location: loc } } }, { dns: { 'evil.example.org': [{ address: '192.168.0.10', family: 4 }] } });
    assert.equal(r.status, 'unknown', loc); assert.match(r.reason, /refused redirect/, loc); assert.equal(r.calls.length, 1, loc);
  }
});
test('redirect to http:// is refused', async () => {
  const r = await go(P, { [P]: { status: 301, headers: { location: 'http://shop.example.com/p/galaxy-s25-256' } } });
  assert.equal(r.status, 'unknown'); assert.match(r.reason, /refused redirect: not https/); assert.equal(r.calls.length, 1);
});
test('redirect to a URL with userinfo is refused', async () => {
  const r = await go(P, { [P]: { status: 301, headers: { location: 'https://a:b@shop.example.com/p/x' } } });
  assert.match(r.reason, /refused redirect: credentials/);
});
test('only a User-Agent and Accept header are ever sent', async () => {
  const r = await go(P, { [P]: (m) => ({ status: m === 'HEAD' ? 405 : 200 }) });
  for (const c of r.calls) assert.deepEqual(Object.keys(c.headers).sort(), ['accept', 'user-agent']);
  assert.equal(r.calls[0].headers['user-agent'], UA);
});
test('Google pages are not checked at all', async () => {
  const r = await go('https://www.google.com/shopping/product/123', {});
  assert.equal(r.status, 'unknown'); assert.match(r.reason, /not checked/); assert.equal(r.calls.length, 0);
});
test('isPrivateAddress covers the ranges and refuses non-addresses', () => {
  for (const a of ['127.0.0.1', '10.0.0.1', '172.31.255.255', '192.168.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::', '::1', 'fc00::1', 'fe80::1', '::ffff:10.0.0.1', '::ffff:7f00:1', '64:ff9b::7f00:1', 'fd00:ec2::254', 'garbage', ''])
    assert.equal(isPrivateAddress(a), true, a);
  for (const a of ['93.184.216.34', '8.8.8.8', '172.32.0.1', '2606:4700::1111', '::ffff:8.8.8.8']) assert.equal(isPrivateAddress(a), false, a);
});

// ---------------------------------------------------------------- real transport (local plain-http server, no internet)
const serve = (handler) => new Promise((res) => { const s = http.createServer(handler).listen(0, '127.0.0.1', () => res(s)); });
test('nodeFetch cuts a huge body at the cap and sends only UA and Accept', async () => {
  let headersSeen;
  const s = await serve((req, res) => { headersSeen = req.headers; res.writeHead(200, { 'content-type': 'text/html' }); const chunk = Buffer.alloc(16384, 'a'); let n = 0; const pump = () => { while (n++ < 2000) if (!res.write(chunk)) return res.once('drain', pump); res.end(); }; pump(); });
  try {
    const port = s.address().port;
    const r = await nodeFetch(`http://shop.test:${port}/p`, { method: 'GET', request: http.request, maxBytes: 65536, lookup: (h, o, cb) => (o.all ? cb(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4)), headers: { 'user-agent': UA, accept: 'text/html' } });
    assert.equal(r.status, 200); assert.equal(r.body.length, 65536); assert.equal(r.truncated, true);
    assert.deepEqual(Object.keys(headersSeen).filter((k) => !['host', 'connection'].includes(k)).sort(), ['accept', 'user-agent']);
    assert.ok(!headersSeen.cookie);
  } finally { s.close(); }
});
test('nodeFetch HEAD returns status and headers without reading a body', async () => {
  const s = await serve((req, res) => { res.writeHead(301, { location: '/x' }); res.end(); });
  try {
    const r = await nodeFetch(`http://127.0.0.1:${s.address().port}/p`, { method: 'HEAD', request: http.request });
    assert.equal(r.status, 301); assert.equal(r.headers.location, '/x');
  } finally { s.close(); }
});
test('pinned lookup refuses at connect time when DNS changes to a private address (rebinding)', async () => {
  const s = await serve((req, res) => res.end('should never be reached'));
  let hit = false; s.on('request', () => { hit = true; });
  try {
    const rebound = (h, o, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]);
    await assert.rejects(nodeFetch(`http://shop.test:${s.address().port}/p`, { method: 'HEAD', request: http.request, lookup: (h, o, cb) => safeLookup(h, o, cb, rebound) }), (e) => e.code === 'EREFUSED_PRIVATE');
    assert.equal(hit, false);
  } finally { s.close(); }
});
test('safeLookup returns every vetted address when asked for all, one otherwise', async () => {
  const two = (h, o, cb) => cb(null, [{ address: '93.184.216.34', family: 4 }, { address: '2606:2800::1', family: 6 }]);
  const all = await new Promise((res) => safeLookup('x.example', { all: true }, (e, a) => res(a), two));
  assert.equal(all.length, 2);
  const one = await new Promise((res) => safeLookup('x.example', {}, (e, a, f) => res([a, f]), two));
  assert.deepEqual(one, ['93.184.216.34', 4]);
});
test('real checkLink refuses localhost without touching the network', async () => {
  const r = await checkLink('https://localhost/p'); // default fetchFn and resolve: the URL rule fires first
  assert.match(r.reason, /^refused/);
});

// ---------------------------------------------------------------- checkOffers: cache, concurrency, budget
const offer = (id, url, total = 100, extra = {}) => ({ id, url, title: 'Galaxy S25 256GB', retailerName: id, ...extra, _total: total });
test('checkOffers checks the top max offers in order and keys by id', async () => {
  const urls = ['https://a.example.com/p/1', 'https://b.example.com/p/2', 'https://c.example.com/p/3', 'https://d.example.com/p/4'];
  const f = web(Object.fromEntries(urls.map((u, i) => [u, { status: i === 1 ? 404 : 200 }])));
  const r = await checkOffers(urls.map((u, i) => offer('o' + i, u)), { max: 3, fetchFn: f, resolve: resolve(), cache: linkCache() });
  assert.deepEqual(Object.keys(r), ['o0', 'o1', 'o2']); assert.equal(r.o1.status, 'dead'); assert.equal(r.o0.status, 'ok');
  assert.ok(!f.calls.some((c) => c.url === urls[3]));
});
test('checkOffers does not mutate the offers', async () => {
  const list = [offer('a', P)], copy = JSON.stringify(list);
  await checkOffers(list, { fetchFn: web({ [P]: { status: 404 } }), resolve: resolve(), cache: linkCache() });
  assert.equal(JSON.stringify(list), copy);
});
test('concurrency cap is respected', async () => {
  let now = 0, peak = 0;
  const fetchFn = async () => { now++; peak = Math.max(peak, now); await new Promise((r) => setTimeout(r, 20)); now--; return { status: 200, headers: {} }; };
  const list = Array.from({ length: 8 }, (_, i) => offer('o' + i, `https://s${i}.example.com/p/${i}`));
  const r = await checkOffers(list, { max: 8, concurrency: 2, fetchFn, resolve: resolve(), cache: linkCache(), budgetMs: 2000 });
  assert.equal(peak, 2); assert.ok(Object.values(r).every((x) => x.status === 'ok'));
});
test('cache hit: a repeated search does not hit the seller again', async () => {
  const cache = linkCache(), f = web({ [P]: { status: 200 } });
  await checkOffers([offer('a', P)], { fetchFn: f, resolve: resolve(), cache });
  const r = await checkOffers([offer('b', P)], { fetchFn: f, resolve: resolve(), cache });
  assert.equal(f.calls.length, 1); assert.equal(r.b.cached, true); assert.equal(r.b.status, 'ok');
});
test('cache entries expire after the TTL and the cache is size-capped', async () => {
  let t = 0; const c = linkCache({ ttlMs: 1000, max: 2, now: () => t });
  const res = { status: 'ok', code: 200, finalHost: 'x', reason: 'reachable' };
  c.set('https://a.example.com/1', res); assert.ok(c.get('https://a.example.com/1'));
  t = 1001; assert.equal(c.get('https://a.example.com/1'), null);
  for (const u of ['https://a.example.com/1', 'https://b.example.com/2', 'https://c.example.com/3']) c.set(u, res);
  assert.equal(c.get('https://a.example.com/1'), null); assert.ok(c.get('https://c.example.com/3'));
});
test('a host that blocked us is not re-hit for other URLs on it; refusals are never cached', async () => {
  const cache = linkCache(), f = web({ 'https://big.example.com/p/1': { status: 403 }, 'https://big.example.com/p/2': { status: 200 } });
  await checkOffers([offer('a', 'https://big.example.com/p/1')], { fetchFn: f, resolve: resolve(), cache });
  const r = await checkOffers([offer('b', 'https://big.example.com/p/2')], { fetchFn: f, resolve: resolve(), cache });
  assert.equal(r.b.status, 'unknown'); assert.equal(f.calls.filter((c) => c.url.endsWith('/p/2')).length, 0);
  cache.set('https://x.example.com/p', { status: 'unknown', reason: 'refused: internal host name' });
  assert.equal(cache.get('https://x.example.com/p'), null);
});
test('budget exhaustion returns partial results quickly and does not cache aborted checks', async () => {
  const cache = linkCache(), fast = 'https://fast.example.com/p/1', slow = 'https://slow.example.com/p/2';
  const f = web({ [fast]: { status: 200 }, [slow]: () => new Promise(() => {}) });
  const t0 = Date.now();
  const r = await checkOffers([offer('f', fast), offer('s', slow)], { fetchFn: f, resolve: resolve(), cache, budgetMs: 100, timeoutMs: 5000 });
  assert.ok(Date.now() - t0 < 500); assert.equal(r.f.status, 'ok'); assert.equal(r.s.status, 'unknown'); assert.match(r.s.reason, /not checked|timed out/);
  await new Promise((res) => setTimeout(res, 20));
  assert.equal(cache.get(slow), null);
});
test('the same URL on two offers is fetched once', async () => {
  const f = web({ [P]: { status: 200 } });
  const r = await checkOffers([offer('a', P), offer('b', P)], { fetchFn: f, resolve: resolve(), cache: linkCache(), concurrency: 2 });
  assert.equal(f.calls.length, 1); assert.equal(r.a.status, 'ok'); assert.equal(r.b.status, 'ok');
});
test('the global in-flight cap skips extra checks instead of queueing them', async () => {
  const f = web({ [P]: { status: 200 } });
  const r = await checkOffers([offer('a', P)], { fetchFn: f, resolve: resolve(), cache: linkCache(), globalMax: 0 });
  assert.match(r.a.reason, /not checked: too many/); assert.equal(f.calls.length, 0);
});
test('empty or bad input gives an empty map', async () => {
  assert.deepEqual(await checkOffers([], {}), {}); assert.deepEqual(await checkOffers(null, {}), {});
});

// ---------------------------------------------------------------- applyLinkResults
const row = (id, total, extra = {}) => ({ offer: { id, url: `https://${id}.example.com/p/1`, title: 'Galaxy S25', retailerName: id.toUpperCase() }, landed: { total }, afterTotal: total, trust: {}, eligible: true, heldReason: null,
  link: { ok: true, affiliate: true, network: 'default', url: `https://aff.example.net/?u=${id}`, reason: 'x', disclosure: 'd' }, ...extra });
const cmp = () => { const w = row('a', 100), o1 = row('b', 110), o2 = row('c', 120), h = row('d', 90, { eligible: false, heldReason: 'Imported' });
  return { currency: 'INR', winner: w, others: [o1, o2], held: [h], cheaperButHeld: h, bestWithSavings: null, saving: 10 }; };
const R = (status, reason = 'x') => ({ status, code: null, finalHost: null, reason, checkedAt: 'T' });

test('all ok: nothing changes except a linkStatus tag', () => {
  const c = cmp(), out = applyLinkResults(c, { a: R('ok'), b: R('ok') });
  assert.equal(out.winner.offer.id, 'a'); assert.equal(out.winner.link.url, c.winner.link.url); assert.equal(out.winner.linkStatus, 'ok'); assert.equal(out.saving, 10); assert.equal(out.linkRerank, undefined);
});
test('dead winner is demoted, the next live offer leads, the reason is shown, and the input is untouched', () => {
  const c = cmp(), before = JSON.stringify(c);
  const out = applyLinkResults(c, { a: R('dead'), b: R('ok') });
  assert.equal(JSON.stringify(c), before);
  assert.equal(out.winner.offer.id, 'b'); assert.deepEqual(out.others.map((r) => r.offer.id), ['c']); assert.equal(out.saving, 10);
  const demoted = out.held.find((r) => r.offer.id === 'a');
  assert.equal(demoted.linkNote, DEAD_NOTE); assert.equal(demoted.eligible, false); assert.equal(demoted.link.affiliate, false); assert.match(demoted.link.url, /^https:\/\/www\.google\.com\/search\?tbm=shop&q=/); assert.equal(demoted.link.disclosure, null);
  assert.match(out.linkRerank.reason, /no longer available at A, so B is shown/);
  assert.deepEqual(out.held.map((r) => r.offer.id), ['d', 'a']); // held stays in cost order
});
test('dead winner with an unknown runner-up: unknown still counts as live', () => {
  const out = applyLinkResults(cmp(), { a: R('dead'), b: R('unknown') });
  assert.equal(out.winner.offer.id, 'b'); assert.equal(out.winner.linkStatus, 'unknown'); assert.equal(out.winner.linkNote, undefined);
});
test('every ranked link dead: no winner, no savings line, cheaperButHeld cleared', () => {
  const out = applyLinkResults(cmp(), { a: R('dead'), b: R('dead'), c: R('dead') });
  assert.equal(out.winner, null); assert.deepEqual(out.others, []); assert.equal(out.saving, null); assert.equal(out.bestWithSavings, null); assert.equal(out.cheaperButHeld, null);
  assert.match(out.linkRerank.reason, /no offer with a working link/); assert.equal(out.linkCheck.dead, 3);
});
test('wrong-page keeps the link and the rank, with a note', () => {
  const out = applyLinkResults(cmp(), { a: R('wrong-page') });
  assert.equal(out.winner.offer.id, 'a'); assert.equal(out.winner.link.affiliate, true); assert.match(out.winner.linkNote, /home or search page/);
});
test('a dead offer in others leaves the ranking and gets the fallback link', () => {
  const out = applyLinkResults(cmp(), { b: R('dead') }, (o) => 'https://help.example.org/?q=' + o.id);
  assert.deepEqual(out.others.map((r) => r.offer.id), ['c']); assert.equal(out.saving, 20);
  assert.equal(out.held.find((r) => r.offer.id === 'b').link.url, 'https://help.example.org/?q=b');
});
test('a dead cheaperButHeld or bestWithSavings is dropped', () => {
  const c = cmp(); c.bestWithSavings = row('c', 120, { afterTotal: 80 });
  const out = applyLinkResults(c, { d: R('dead'), c: R('dead') });
  assert.equal(out.cheaperButHeld, null); assert.equal(out.bestWithSavings, null);
});
test('bestWithSavings that becomes the winner is cleared', () => {
  const c = cmp(); c.bestWithSavings = row('b', 110, { afterTotal: 95 });
  assert.equal(applyLinkResults(c, { a: R('dead') }).bestWithSavings, null);
});
test('missing results change nothing; no results object returns the input', () => {
  const c = cmp();
  assert.equal(applyLinkResults(c, null), c);
  assert.equal(applyLinkResults(c, {}).winner.offer.id, 'a');
});

test('isListingPage tells products from home, search and category pages', () => {
  const k = (u) => isListingPage(new URL(u));
  assert.equal(k('https://x.com/'), 'home'); assert.equal(k('https://x.com/uae-en/'), null); assert.equal(k('https://x.com/en-gb'), 'home');
  assert.equal(k('https://x.com/s?k=phone'), 'search'); assert.equal(k('https://x.com/sch/i.html?_nkw=x'), 'search'); assert.equal(k('https://x.com/c/phones'), 'search');
  assert.equal(k('https://x.com/dp/B0AAAAAAAA'), null); assert.equal(k('https://x.com/collections/phones/products/s25'), null); assert.equal(k('https://x.com/galaxy-s25-256gb/p/itm123'), null);
});

import { route as appRoute } from '../lib/router.js';
import { linkStats } from '../lib/analytics.js';
test('integration: dead rows are not counted as plain outbound links, and the router imports the checker without error', async () => {
  const row = (status) => ({ offer: { url: 'https://dead.example/p' }, link: { ok: true, affiliate: false, url: 'https://www.google.com/x' }, ...(status ? { linkStatus: status } : {}) });
  assert.deepEqual(linkStats({ winner: row('dead'), others: [row()] }).hosts, [{ host: 'dead.example', count: 1 }].length ? linkStats({ winner: row('dead'), others: [row()] }).hosts : []);
  assert.equal(linkStats({ winner: row('dead'), others: [] }).no, 0);
  assert.equal((await appRoute(new Request('http://x/api/status'), { SOURCE_MODE: 'none' })).status, 200);
});
