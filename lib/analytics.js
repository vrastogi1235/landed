import { timingSafeEqual } from 'node:crypto';

// First-party, aggregate-only analytics. We count; we never store IPs, emails, search text or full URLs.
// Every counter key is built from a fixed allow-list, so a caller cannot invent keys.
const EV = ['view', 'search', 'checkout_start', 'signup', 'error'];
const RES = ['ok', 'unavailable', 'nomatch', 'error'];
const SRC = [['google.', 'google'], ['bing.', 'bing'], ['duckduckgo.', 'duckduckgo'], ['facebook.', 'facebook'], ['instagram.', 'instagram'], ['t.co', 'x'], ['twitter.', 'x'], ['x.com', 'x'], ['linkedin.', 'linkedin'], ['lnkd.in', 'linkedin'], ['reddit.', 'reddit'], ['youtube.', 'youtube'], ['wa.me', 'whatsapp'], ['whatsapp.', 'whatsapp'], ['t.me', 'telegram'], ['telegram.', 'telegram']];
const LAT = [[500, 'under 0.5s'], [1000, '0.5 to 1s'], [2000, '1 to 2s'], [5000, '2 to 5s'], [Infinity, 'over 5s']];
const SCR = [[480, 'phone under 480px'], [768, 'small 480 to 768px'], [1100, 'tablet or laptop 768 to 1100px'], [Infinity, 'desktop over 1100px']];
const DAY = 86400000, KEEP = 400 * 86400;
export const DIMS = ['ev', 'dev', 'os', 'br', 'cc', 'src', 'scr', 'lat', 'load', 'res', 'plan', 'aff', 'plainhost'];

// Which outbound links earned and which did not, counted from OUR OWN responses (never from user input). The shops that went out
// plain are the owner's to-do list: join a programme that covers them. Hosts come from offer URLs we already validated.
export function linkStats(payload, max = 40) {
  const rows = [payload.winner, ...(payload.others || []), ...(payload.held || []), ...Object.values(payload.alt || {}).flatMap((a) => [a?.winner, ...(a?.others || []), ...(a?.held || [])])].filter(Boolean).slice(0, max);
  let yes = 0, no = 0; const hosts = {};
  for (const r of rows) {
    if (!r.link?.ok || r.linkStatus === 'dead') continue;
    if (r.link.affiliate) { yes++; continue; }
    no++;
    try { const h = new URL(r.offer.url).hostname.replace(/^www\./, ''); if (/^[a-z0-9.-]{3,60}$/.test(h)) hosts[h] = (hosts[h] || 0) + 1; } catch { /* skip */ }
  }
  return { yes, no, hosts: Object.entries(hosts).sort((a, b) => b[1] - a[1]).slice(0, 5) };
}

const pick = (ms, table) => (Number.isFinite(ms) && ms >= 0 ? table.find(([max]) => ms < max)[1] : null);
const day = (t) => new Date(t).toISOString().slice(0, 10);

export function deviceFromUA(ua = '') {
  const dev = /ipad|tablet/i.test(ua) ? 'tablet' : /mobi|iphone|android/i.test(ua) ? 'mobile' : 'desktop';
  const os = /iphone|ipad|ios/i.test(ua) ? 'iOS' : /android/i.test(ua) ? 'Android' : /windows/i.test(ua) ? 'Windows' : /mac os/i.test(ua) ? 'macOS' : /linux/i.test(ua) ? 'Linux' : 'other';
  const br = /edg\//i.test(ua) ? 'Edge' : /opr\/|opera/i.test(ua) ? 'Opera' : /chrome|crios/i.test(ua) ? 'Chrome' : /firefox|fxios/i.test(ua) ? 'Firefox' : /safari/i.test(ua) ? 'Safari' : 'other';
  return { dev, os, br };
}

export function sourceOf(refHost, utm, hasRefParam) {
  if (hasRefParam) return 'referral';
  const h = String(utm || refHost || '').toLowerCase().slice(0, 80);
  if (!h) return 'direct';
  return SRC.find(([k]) => h.includes(k))?.[1] || 'other';
}

export function cleanEvent(b, ua, country, plans) {
  if (!b || !EV.includes(b.t)) return null;
  const d = { ev: b.t, ...deviceFromUA(ua), src: sourceOf(b.rh, b.utm, b.ref === true), cc: /^[A-Z]{2}$/.test(country || '') ? country : 'unknown' };
  const scr = pick(Number(b.w), SCR); if (scr) d.scr = scr;
  const lat = b.t === 'search' ? pick(Number(b.ms), LAT) : null; if (lat) d.lat = lat;
  const load = b.t === 'view' ? pick(Number(b.load), LAT) : null; if (load) d.load = load;
  if (RES.includes(b.res)) d.res = b.res;
  if (b.plan === 'free' || plans.includes(b.plan)) d.plan = b.plan;
  const ms = b.t === 'search' && Number.isFinite(Number(b.ms)) && Number(b.ms) >= 0 && Number(b.ms) < 120000 ? Math.round(Number(b.ms)) : null;
  return { dims: d, ms };
}

export async function record(store, { dims, ms }, now = Date.now()) {
  const dk = day(now);
  for (const [k, v] of Object.entries(dims)) { await store.incr(`an:${dk}:${k}:${v}`, KEEP); await store.sadd(`an:idx:${dk}:${k}`, v, KEEP); }
  if (ms != null) { await store.incrby(`an:${dk}:waitsum`, ms); await store.incrby(`an:${dk}:waitn`, 1); }
}

export async function report(store, days = 7, now = Date.now()) {
  const out = { days, dims: {}, avgSearchWaitMs: null };
  let sum = 0, n = 0;
  for (let i = 0; i < days; i++) {
    const dk = day(now - i * DAY);
    for (const k of DIMS) for (const v of (await store.smembers(`an:idx:${dk}:${k}`)) || []) {
      const c = Number(await store.get(`an:${dk}:${k}:${v}`)) || 0;
      ((out.dims[k] ||= {})[v] = (out.dims[k][v] || 0) + c);
    }
    sum += Number(await store.get(`an:${dk}:waitsum`)) || 0; n += Number(await store.get(`an:${dk}:waitn`)) || 0;
  }
  if (n) out.avgSearchWaitMs = Math.round(sum / n);
  return out;
}

// Owner-only cost counters: paid calls per comparison. Numbers only, fixed key names, never in a user response.
export async function recordPaidCalls(store, { calls = 0, skipped = 0, retries = 0, breaker = null } = {}, now = Date.now()) {
  if (!(calls > 0)) return;
  const dk = day(now), n = String(Math.min(Math.floor(calls), 50));
  await Promise.all([store.incrby(`an:${dk}:paid:calls`, Math.floor(calls)), store.incrby(`an:${dk}:paid:comparisons`, 1),
    store.incr(`an:${dk}:paid:per:${n}`, KEEP), store.sadd(`an:idx:${dk}:paidper`, n, KEEP), // in parallel: a slow store must not hold the response
    retries && store.incrby(`an:${dk}:paid:retries`, Math.floor(retries)), skipped && store.incrby(`an:${dk}:paid:capped`, 1), breaker && store.incrby(`an:${dk}:paid:breaker`, 1)]);
}

export async function paidReport(store, days = 7, now = Date.now()) {
  const out = { calls: 0, comparisons: 0, retries: 0, budgetHit: 0, breakerTrips: 0, perComparison: {}, avgPerComparison: null };
  const n = async (k) => Number(await store.get(k)) || 0;
  for (let i = 0; i < days; i++) {
    const dk = day(now - i * DAY);
    out.calls += await n(`an:${dk}:paid:calls`); out.comparisons += await n(`an:${dk}:paid:comparisons`); out.retries += await n(`an:${dk}:paid:retries`);
    out.budgetHit += await n(`an:${dk}:paid:capped`); out.breakerTrips += await n(`an:${dk}:paid:breaker`);
    for (const v of (await store.smembers(`an:idx:${dk}:paidper`)) || []) if (/^\d{1,2}$/.test(v)) out.perComparison[v] = (out.perComparison[v] || 0) + await n(`an:${dk}:paid:per:${v}`);
  }
  if (out.comparisons) out.avgPerComparison = Math.round((out.calls / out.comparisons) * 100) / 100;
  return out;
}

export function adminOk(req, env) {
  const t = env.ADMIN_TOKEN || '', got = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  if (t.length < 16 || got.length !== t.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(t));
}

// Owner-only free-trial guard counters (lib/abuse.js): how many free searches were refused, by reason. Numbers only.
export const ABUSE_REASONS = ['disposable', 'email', 'account', 'network', 'challenge', 'store'];
export async function recordAbuse(store, reason, now = Date.now()) {
  if (ABUSE_REASONS.includes(reason)) await store.incrby(`an:${day(now)}:abuse:${reason}`, 1);
}
export async function abuseReport(store, days = 7, now = Date.now()) {
  const out = Object.fromEntries(ABUSE_REASONS.map((k) => [k, 0]));
  for (let i = 0; i < days; i++) for (const k of ABUSE_REASONS) out[k] += Number(await store.get(`an:${day(now - i * DAY)}:abuse:${k}`)) || 0;
  return out;
}

// Owner-only counters for the link check: how often a seller page was ok, dead, unknown or the wrong page.
const LINK = ['ok', 'dead', 'unknown', 'wrong-page', 'skipped'];
export async function recordLinkChecks(store, results, now = Date.now()) {
  const dk = day(now);
  for (const r of Object.values(results || {})) {
    const k = /^not checked/.test(r.reason || '') ? 'skipped' : r.status;
    if (LINK.includes(k)) await store.incrby(`an:${dk}:link:${k}`, 1);
  }
}
export async function linkReport(store, days = 7, now = Date.now()) {
  const out = Object.fromEntries(LINK.map((k) => [k, 0]));
  for (let i = 0; i < days; i++) for (const k of LINK) out[k] += Number(await store.get(`an:${day(now - i * DAY)}:link:${k}`)) || 0;
  return out;
}
