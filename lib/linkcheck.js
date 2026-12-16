// Link reliability: is the seller page a result points to still there? A liveness check of a URL the search API already
// returned (one HEAD, sometimes one small GET). It never reads prices or product data. See docs/LINK-CHECKING.md.
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import { stockFromHtml } from './listing-quality.js';

export const UA = 'LandedLinkCheck/1.0';
const HEADERS = Object.freeze({ 'user-agent': UA, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8' });
const MAX_HOPS = 5, MAX_BYTES = 65536, TTL_MS = 30 * 60000, CACHE_MAX = 500, GLOBAL_MAX = 8;

// ---------------------------------------------------------------- SSRF policy
const BLOCK = new net.BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) BLOCK.addSubnet(a, p, 'ipv4');
for (const [a, p] of [['::', 128], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 32], ['2001:db8::', 32], ['2002::', 16],
  ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8]]) BLOCK.addSubnet(a, p, 'ipv6');

// True for any loopback, private, link-local (cloud metadata 169.254.169.254), CGNAT, documentation, multicast or reserved address.
export function isPrivateAddress(addr) {
  const a = String(addr || '').replace(/^\[|\]$/g, '').split('%')[0];
  const v = net.isIP(a);
  if (v === 4) return BLOCK.check(a, 'ipv4');
  if (v !== 6) return true; // not an address at all: refuse
  const mapped = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i); // IPv4-mapped: judge the IPv4 part
  if (mapped) return BLOCK.check(mapped[1], 'ipv4');
  return BLOCK.check(a, 'ipv6');
}

// Checks a URL's shape before any network use. Returns null when allowed, or a short refusal reason.
export function urlRefusal(raw) {
  let u; try { u = new URL(raw); } catch { return 'not a valid URL'; }
  if (u.protocol !== 'https:') return 'not https';
  if (u.port && u.port !== '443') return 'non-standard port';
  if (u.username || u.password) return 'credentials in URL';
  const h = u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (net.isIP(h)) return 'IP address instead of a name'; // new URL() already turns 2130706433 and 0x7f.1 into dotted form
  if (!h.includes('.') || /(^|\.)(localhost|local|internal|localdomain|home\.arpa|lan|intranet|corp)$/.test(h)) return 'internal host name';
  if (/(^|\.)serpapi\.com$/.test(h) || u.searchParams.has('api_key')) return 'search API URL'; // never touch anything that could carry the key
  return null;
}

const defaultResolve = (host) => dns.promises.lookup(host, { all: true, verbatim: true });
async function hostRefusal(host, resolve) {
  let addrs;
  try { addrs = await resolve(host); } catch { return 'name did not resolve'; }
  if (!Array.isArray(addrs) || !addrs.length) return 'name did not resolve';
  return addrs.some((x) => isPrivateAddress(x.address)) ? 'name points to a private address' : null; // every address, not just the first
}

// Pinned lookup for the real transport: the socket connects only to addresses vetted in this same lookup, so a DNS answer cannot
// change between the check and the connect (rebinding). Honours opts.all, which Node's happy-eyeballs connect uses.
export function safeLookup(host, opts, cb, lookup = dns.lookup) {
  if (typeof opts === 'function') { cb = opts; opts = {}; }
  lookup(host, { all: true, verbatim: true, family: opts?.family || 0 }, (err, addrs) => {
    if (err) return cb(err);
    if (!addrs.length || addrs.some((x) => isPrivateAddress(x.address))) return cb(Object.assign(new Error('refused: private address'), { code: 'EREFUSED_PRIVATE' }));
    return opts?.all ? cb(null, addrs) : cb(null, addrs[0].address, addrs[0].family);
  });
}

// Real transport: node:https, no agent (no pooled sockets, no cookies), only the headers given, body cut at maxBytes.
// Returns { status, headers, body }. `request` is injectable so tests can run it against a local plain-http server.
export function nodeFetch(url, { method = 'HEAD', headers = HEADERS, signal, maxBytes = MAX_BYTES, lookup = safeLookup, request = https.request } = {}) {
  return new Promise((resolve, reject) => {
    const req = request(url, { method, headers, signal, agent: false, lookup }, (res) => {
      const out = { status: res.statusCode, headers: res.headers };
      if (method === 'HEAD') { res.resume(); return resolve(out); }
      const chunks = []; let n = 0, done = false;
      const finish = () => { if (done) return; done = true; resolve({ ...out, body: Buffer.concat(chunks).subarray(0, maxBytes).toString('utf8'), truncated: n >= maxBytes }); }; // utf8: stock phrases in Hindi, Arabic and German must match
      res.on('data', (c) => { chunks.push(c); n += c.length; if (n >= maxBytes) { finish(); res.destroy(); } });
      res.on('end', finish); res.on('error', finish); res.on('close', finish);
    });
    req.on('error', reject);
    req.end();
  });
}

// ---------------------------------------------------------------- classification
const REDIRECT = new Set([301, 302, 303, 307, 308]);
const HEAD_REFUSED = new Set([400, 403, 405, 501]); // servers that dislike HEAD: retry once with a small GET
const SEARCH_PATH = /^(\/[a-z]{2}([-_][a-z]{2})?)?\/(s|search|sch|find|results|catalogsearch|searchpage)(\/|\.[a-z]+$|$)/i; // first segment, after an optional locale
const CATEGORY_PATH = /(^|\/)(category|categories|c|browse|collections|department)(\/|$)/i;
const PRODUCTY = /(^|\/)(dp|gp\/product|p|product|products|item|itm|ip|buy)(\/|$)|\d{5,}|\.html?$/i;
const BLOCKED = /(^|\/)(blocked|captcha|challenge|robot|bot-?check|px-captcha|distil_r_captcha)(\/|\.|$)/i; // Walmart sends bots to /blocked with a 200
const LOGIN = /(^|\/)(login|signin|sign-in|ap\/signin|account\/login|auth)(\/|$)/i;
const SEARCH_Q = ['q', 'k', 'query', 'search', 'searchterm', 'text', '_nkw', 'keyword', 'keywords'];
const SOFT404 = /<title[^>]*>[^<]*(page not found|not found|error 404|404 error|404 page|no longer available|item unavailable|product unavailable|does not exist)[^<]*<\/title>/i;
const CHALLENGE = /<title[^>]*>[^<]*(just a moment|attention required|robot check|are you a (human|robot)|access denied|pardon our interruption|captcha|security check|verify you are human)[^<]*<\/title>/i;
const BOT_HEADERS = ['cf-mitigated', 'x-datadome', 'x-amzn-waf-action'];

// shortcut: rough registrable domain (handles co.uk, com.au style); swap for a public-suffix list if a shop is misjudged.
const regDomain = (h) => { const p = h.split('.'); return p.slice(/^(co|com|net|org|ac|gov)$/.test(p[p.length - 2]) && p[p.length - 1].length === 2 ? -3 : -2).join('.'); };
// Home, search or category page (not a single product).
export function isListingPage(u) {
  const path = u.pathname.replace(/\/+$/, '') || '/';
  if (path === '/' || /^\/[a-z]{2}([-_][a-z]{2})?$/i.test(path)) return 'home';
  if (SEARCH_PATH.test(path)) return 'search';
  if (PRODUCTY.test(path)) return null; // before the query check: product links often carry ?keywords=
  if (SEARCH_Q.some((k) => [...u.searchParams.keys()].some((x) => x.toLowerCase() === k))) return 'search';
  return CATEGORY_PATH.test(path) ? 'search' : null;
}

const result = (status, code, finalHost, reason, now) => ({ status, code: code ?? null, finalHost: finalHost ?? null, reason, checkedAt: new Date(now()).toISOString() });
const hostOf = (u) => u.hostname.replace(/^www\./, '').toLowerCase();

// Races a promise against the remaining time; the abort tells a real fetch to stop, the race covers fetchFns that ignore it.
async function within(p, ms, ac) {
  let t;
  try { return await Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => { ac.abort(); rej(Object.assign(new Error('timeout'), { name: 'TimeoutError' })); }, Math.max(1, ms)); })]); } finally { clearTimeout(t); }
}

// checkLink(url) -> { status: 'ok'|'dead'|'unknown'|'wrong-page', code, finalHost, reason, checkedAt, stock }.
// 'dead' only for 404/410 (confirmed by GET) or a not-found page title. Anything doubtful is 'unknown', never 'dead'.
// readStock: the one request is a capped GET instead of a HEAD, so the same page also gives availability (still one request).
// stock: 'in' | 'out' | 'preorder' | 'unknown', read from the page only (lib/listing-quality.js stockFromHtml). No body: 'unknown'.
export async function checkLink(url, { fetchFn = nodeFetch, resolve = defaultResolve, timeoutMs = 2500, now = Date.now, signal, readStock = false } = {}) {
  const refused = urlRefusal(url);
  if (refused) return result('unknown', null, null, 'refused: ' + refused, now);
  const start = new URL(url);
  if (/(^|\.)google\./i.test(start.hostname)) return result('unknown', null, hostOf(start), 'not checked: Google page', now);
  const deadline = Date.now() + timeoutMs, seen = new Set();
  const origListing = isListingPage(start);
  let cur = start, code = null;
  const timed = async (fn) => {
    const ac = new AbortController(), stop = () => ac.abort();
    if (signal?.aborted || Date.now() >= deadline) throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
    signal?.addEventListener('abort', stop, { once: true });
    try { return await within(Promise.resolve().then(() => fn(ac.signal)), deadline - Date.now(), ac); } finally { signal?.removeEventListener('abort', stop); }
  };
  const call = (method) => timed((sig) => fetchFn(cur.toString(), { method, headers: { ...HEADERS }, signal: sig, maxBytes: MAX_BYTES }));
  try {
    for (let hop = 0; ; hop++) {
      if (hop > 0) { const r = urlRefusal(cur.toString()); if (r) return result('unknown', code, hostOf(cur), 'refused redirect: ' + r, now); }
      if (seen.has(cur.toString())) return result('unknown', code, hostOf(cur), 'redirect loop (often a cookie check that browsers pass)', now);
      seen.add(cur.toString());
      const hr = await timed(() => hostRefusal(cur.hostname.replace(/\.$/, ''), resolve));
      if (hr) return result('unknown', code, hostOf(cur), (hop ? 'refused redirect: ' : 'refused: ') + hr, now);
      let r = await call(readStock ? 'GET' : 'HEAD');
      // HEAD refused, or HEAD says gone: confirm with a small GET before believing it (some servers answer HEAD wrongly).
      if (!readStock && (HEAD_REFUSED.has(r.status) || r.status === 404 || r.status === 410)) r = await call('GET');
      code = r.status;
      const h = Object.fromEntries(Object.entries(r.headers || {}).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v[0] : v]));
      if (REDIRECT.has(code)) {
        if (!h.location) return result('unknown', code, hostOf(cur), 'redirect without a location', now);
        if (hop + 1 > MAX_HOPS) return result('unknown', code, hostOf(cur), 'too many redirects', now);
        let next; try { next = new URL(h.location, cur); } catch { return result('unknown', code, hostOf(cur), 'bad redirect location', now); }
        cur = next; continue;
      }
      const fh = hostOf(cur), body = typeof r.body === 'string' ? r.body : '';
      if (code === 404 || code === 410) return result('dead', code, fh, `the page returned ${code}`, now);
      if (BOT_HEADERS.some((k) => h[k]) || CHALLENGE.test(body)) return result('unknown', code, fh, 'bot check page', now);
      if (code === 429) return result('unknown', code, fh, 'rate limited', now);
      if (code >= 200 && code < 300) {
        if (SOFT404.test(body)) return result('dead', code, fh, 'the page title says not found', now);
        if (cur !== start) {
          if (BLOCKED.test(cur.pathname)) return result('unknown', code, fh, 'bot check page', now);
          if (LOGIN.test(cur.pathname)) return result('unknown', code, fh, 'redirected to a sign-in page', now);
          // Only within the same shop: a jump to another domain or country site is more often geo-routing than a dead product.
          const kind = !origListing && regDomain(fh) === regDomain(hostOf(start)) && isListingPage(cur);
          if (kind) return result('wrong-page', code, fh, `redirected to the ${kind === 'home' ? 'home' : 'search or category'} page`, now);
        }
        return { ...result('ok', code, fh, cur === start ? 'reachable' : 'reachable after redirect', now), stock: stockFromHtml(body) };
      }
      return result('unknown', code, fh, code >= 500 ? 'the shop server had an error' : `the shop answered ${code}`, now);
    }
  } catch (e) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError' || signal?.aborted) return result('unknown', code, hostOf(cur), 'timed out', now);
    if (e?.code === 'EREFUSED_PRIVATE') return result('unknown', code, hostOf(cur), 'refused: name points to a private address', now);
    return result('unknown', code, hostOf(cur), 'could not connect', now); // never echo the error: it can carry the URL
  }
}

// ---------------------------------------------------------------- many offers, cache, budget
// shortcut: in-memory per instance, so each serverless instance has its own cache; move to the shared store if hit rates matter.
export function linkCache({ ttlMs = TTL_MS, max = CACHE_MAX, now = Date.now } = {}) {
  const urls = new Map(), hosts = new Map();
  const get = (m, k) => { const e = m.get(k); if (!e) return null; if (e.until <= now()) { m.delete(k); return null; } return e.v; };
  const put = (m, k, v) => { m.delete(k); m.set(k, { v, until: now() + ttlMs }); if (m.size > max) m.delete(m.keys().next().value); };
  return {
    get(url) { const hit = get(urls, url); if (hit) return hit; let h; try { h = hostOf(new URL(url)); } catch { return null; } return get(hosts, h); },
    set(url, r) {
      if (/^not checked|^refused/.test(r.reason)) return; // a skip or a policy refusal is not a fact about the seller
      put(urls, url, r);
      let h; try { h = hostOf(new URL(url)); } catch { return; }
      if (r.status === 'unknown' && [403, 429, 503].includes(r.code)) put(hosts, h, { ...r, reason: r.reason + ' (host recently blocked checks)' });
    },
    size: () => urls.size + hosts.size,
  };
}
export const sharedCache = linkCache();
let inFlight = 0; // across all comparisons on this instance

export const linkKey = (offer) => String(offer?.id || offer?.url || '');

// Checks up to `max` offers (pass them winner first) with at most `concurrency` at once, inside `budgetMs` overall.
// Returns { [offer id or url]: result }. Never mutates the offers. Offers it could not afford are 'unknown', 'not checked'.
export async function checkOffers(offers, { max = 3, concurrency = 3, budgetMs = 2000, timeoutMs = 1500, cache = sharedCache, fetchFn, resolve, now = Date.now, globalMax = GLOBAL_MAX, readStock = false } = {}) {
  const out = {}, deadline = Date.now() + budgetMs, ac = new AbortController();
  const list = (offers || []).filter((o) => o && typeof o.url === 'string').slice(0, max);
  const skip = (reason) => result('unknown', null, null, 'not checked: ' + reason, now);
  for (const o of list) out[linkKey(o)] = skip('time budget used');
  const byUrl = new Map(); // the same URL is checked once
  let i = 0;
  const worker = async () => {
    while (i < list.length && Date.now() < deadline) {
      const o = list[i++], k = linkKey(o);
      const hit = cache?.get(o.url);
      if (hit) { out[k] = { ...hit, cached: true }; continue; }
      if (!byUrl.has(o.url)) {
        if (inFlight >= globalMax) { out[k] = skip('too many checks running'); continue; }
        inFlight++;
        const t = Math.min(timeoutMs, deadline - Date.now()), clipped = t < timeoutMs; // a timeout caused by our budget says nothing about the seller
        byUrl.set(o.url, checkLink(o.url, { fetchFn, resolve, now, signal: ac.signal, timeoutMs: t, readStock })
          .then((r) => { if (!ac.signal.aborted && !(clipped && r.reason === 'timed out')) cache?.set(o.url, r); return r; })
          .finally(() => { inFlight--; }));
      }
      const r = await byUrl.get(o.url);
      if (!ac.signal.aborted) out[k] = r;
    }
  };
  let t;
  await Promise.race([Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, list.length)) }, worker)), new Promise((res) => { t = setTimeout(res, Math.max(0, budgetMs)); })]);
  clearTimeout(t); ac.abort();
  return { ...out }; // a snapshot: late answers after the budget cannot change what the caller got
}

// ---------------------------------------------------------------- what the UI shows
export const DEAD_NOTE = 'The seller page is no longer available';
const WRONG_NOTE = 'This link opens the seller\'s home or search page, not the product. Search their site for the product name.';
export const googleShoppingFallback = (offer) => `https://www.google.com/search?tbm=shop&q=${encodeURIComponent(String(offer?.title || offer?.retailerName || '').slice(0, 200))}`;

// Pure: takes the compareOffers() result, returns a new one. ok: unchanged. dead: link replaced by the fallback, moved out of the
// ranking into `held`, never the winner. wrong-page: kept with a note. unknown: kept, no claim. Adds fields only.
export function applyLinkResults(cmp, results, helpFallback = googleShoppingFallback) {
  if (!cmp || !results) return cmp;
  const statusOf = (row) => results[linkKey(row?.offer)]?.status || null;
  const mark = (row) => {
    if (!row) return row;
    const s = statusOf(row);
    if (!s) return row;
    if (s === 'dead') {
      const url = helpFallback(row.offer);
      return { ...row, linkStatus: s, linkNote: DEAD_NOTE, eligible: false, heldReason: row.heldReason || DEAD_NOTE + '. The link now opens a search instead.',
        link: { ok: true, affiliate: false, network: null, url, reason: DEAD_NOTE + '. This opens a search instead.', disclosure: null } };
    }
    if (s === 'wrong-page') return { ...row, linkStatus: s, linkNote: WRONG_NOTE };
    return { ...row, linkStatus: s };
  };
  const dead = (row) => row?.linkStatus === 'dead';
  // The seller's own page says out of stock: removed from every list (counted in quality.outOfStock). Pre-order: held, never the winner.
  const stockOf = (row) => results[linkKey(row?.offer)]?.stock || null;
  const oos = (row) => !!row && stockOf(row) === 'out';
  const pre = (row) => ({ ...row, stock: 'preorder', eligible: false, heldReason: row.heldReason || 'Pre-order or back-order on the seller\'s page: not in stock to ship now.' });
  const withStock = (row) => { const s = stockOf(row); return s && s !== 'unknown' ? { ...row, stock: s } : row; };
  const cost = (a, b) => a.landed.total - b.landed.total;
  const ranked = [cmp.winner, ...(cmp.others || [])].filter(Boolean).filter((r) => !oos(r)).map(mark).map(withStock);
  const live = ranked.filter((r) => !dead(r) && r.stock !== 'preorder'), gone = ranked.filter((r) => dead(r) || r.stock === 'preorder').map((r) => (r.stock === 'preorder' ? pre(r) : r));
  const winner = live[0] || null, others = live.slice(1);
  const held = [...(cmp.held || []).filter((r) => !oos(r)).map(mark).map(withStock), ...gone].sort(cost);
  const out = { ...cmp, winner, others, held };
  const cbh = mark(cmp.cheaperButHeld), bws = mark(cmp.bestWithSavings);
  out.cheaperButHeld = cbh && !dead(cbh) && !oos(cbh) && winner && cbh.landed.total < winner.landed.total ? cbh : null;
  out.bestWithSavings = bws && !dead(bws) && !oos(bws) && stockOf(bws) !== 'preorder' && winner && linkKey(bws.offer) !== linkKey(winner.offer) && bws.afterTotal < winner.afterTotal ? bws : null;
  out.saving = winner && others[0] ? Math.round((others[0].landed.total - winner.landed.total) * 100) / 100 : null;
  const removed = [cmp.winner, ...(cmp.others || []), ...(cmp.held || [])].filter(oos).length;
  if (cmp.quality) out.quality = { ...cmp.quality, outOfStock: (cmp.quality.outOfStock || 0) + removed };
  const w0 = cmp.winner && mark(cmp.winner), stockGone = oos(cmp.winner) || (cmp.winner && stockOf(cmp.winner) === 'preorder');
  if (cmp.winner && (dead(w0) || stockGone)) {
    const why = dead(w0) ? DEAD_NOTE : oos(cmp.winner) ? 'The seller\'s page says it is out of stock' : 'The seller\'s page says it is a pre-order';
    out.linkRerank = { from: cmp.winner.offer.retailerName, to: winner?.offer.retailerName || null,
      reason: `${why} at ${cmp.winner.offer.retailerName}, so ${winner ? `${winner.offer.retailerName} is shown as the best offer instead` : 'no offer with a working link is left to recommend'}.` };
  }
  out.linkCheck = { checked: Object.values(results).filter((r) => !/^not checked/.test(r.reason)).length, dead: held.filter(dead).length, outOfStock: removed };
  return out;
}
