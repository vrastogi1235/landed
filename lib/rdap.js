// Domain registration date and registrar from public RDAP (the successor to WHOIS). Server-side only, free, no key.
// Only the fixed servers in data/rdap-bootstrap.json are called, so a crafted domain cannot steer the request anywhere else.
// Results are cached in memory for a day. Anything we cannot read is reported as not available, never guessed.
import { readFileSync } from 'node:fs';

const BOOT = JSON.parse(readFileSync(new URL('../data/rdap-bootstrap.json', import.meta.url), 'utf8'));
export const RDAP_SERVERS = BOOT.servers;
export const RDAP_READ = BOOT.read;
const DOMAIN_RE = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/; // ASCII or punycode only

const TTL_MS = 24 * 3600 * 1000, MAX = 2000;
export function rdapCache({ now = Date.now } = {}) {
  const m = new Map();
  return {
    get(k) { const e = m.get(k); if (!e) return null; if (e.exp < now()) { m.delete(k); return null; } return e.v; },
    set(k, v) { if (m.size >= MAX) m.delete(m.keys().next().value); m.set(k, { v, exp: now() + TTL_MS }); },
  };
}
const shared = rdapCache();

const fnOf = (ent) => (ent?.vcardArray?.[1] || []).find((x) => x[0] === 'fn')?.[3] || null;
const REDACTED = /redact|privacy|withheld|not disclosed|data protected/i;

// Pull what we need from an RDAP domain object. Exported for tests.
export function parseRdap(j) {
  const ev = Array.isArray(j?.events) ? j.events : [];
  const date = (a) => { const e = ev.find((x) => x?.eventAction === a); const t = e && Date.parse(e.eventDate); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
  const reg = (j?.entities || []).find((e) => (e?.roles || []).includes('registrar'));
  const registrar = fnOf(reg) || null;
  const text = JSON.stringify(j?.remarks || []) + JSON.stringify(j?.entities || []);
  return { created: date('registration'), expires: date('expiration'), registrar: registrar ? String(registrar).slice(0, 120) : null, redacted: REDACTED.test(text) };
}

// lookupDomain('example.com') -> { status: 'found' | 'not_found' | 'unsupported' | 'error', created, registrar, ... }
export async function lookupDomain(domain, { fetchFn = fetch, timeoutMs = 3000, cache = shared } = {}) {
  const d = String(domain || '').toLowerCase();
  if (!DOMAIN_RE.test(d)) return { status: 'error', reason: 'not a domain name' };
  const tld = d.slice(d.lastIndexOf('.') + 1), base = RDAP_SERVERS[tld];
  if (!base) return { status: 'unsupported', tld, reason: `Registration dates for .${tld} are not published through RDAP, so we cannot show this domain's age.` };
  const hit = cache.get(d); if (hit) return { ...hit, cached: true };
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), timeoutMs);
  let out;
  try {
    const r = await fetchFn(base + 'domain/' + encodeURIComponent(d), { headers: { accept: 'application/rdap+json' }, signal: ac.signal, redirect: 'error' });
    if (r.status === 404) out = { status: 'not_found', tld };
    else if (!r.ok) out = { status: 'error', tld, reason: `registry answered ${r.status}` };
    else out = { status: 'found', tld, ...parseRdap(await r.json()), source: base };
  } catch (e) {
    out = { status: 'error', tld, reason: e?.name === 'AbortError' ? 'registry did not answer in time' : 'registry could not be reached' };
  } finally { clearTimeout(t); }
  if (out.status !== 'error') cache.set(d, out); // do not cache failures: the next try may work
  return out;
}
