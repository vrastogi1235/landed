import { createHash } from 'node:crypto';

// Tiny key-value interface: incr(key, ttlSec) -> number, get(key) -> string|null, set(key, val, ttlSec).
// memory: fine for local dev, but each serverless instance has its own copy, so it is NOT a reliable limit in production.
// upstash: Upstash Redis REST (free tier exists). Shared by every instance, so limits and cache are real.
export function memoryStore(now = () => Date.now()) {
  const m = new Map();
  const live = (k) => { const e = m.get(k); if (e && e.exp > now()) return e; m.delete(k); return null; };
  return {
    durable: false, kind: 'memory',
    async incr(k, ttl) { const e = live(k); const v = (e ? e.v : 0) + 1; m.set(k, { v, exp: e ? e.exp : now() + ttl * 1000 }); return v; },
    async sadd(k, v, ttl) { const e = live(k); const set = e ? e.v : new Set(); set.add(v); m.set(k, { v: set, exp: e ? e.exp : now() + ttl * 1000 }); },
    async smembers(k) { const e = live(k); return e ? [...e.v] : []; },
    async incrby(k, n) { const e = live(k); const v = (e ? e.v : 0) + n; m.set(k, { v, exp: e ? e.exp : now() + 3.15e10 }); return v; },
    async get(k) { const e = live(k); return e ? String(e.v) : null; },
    async set(k, v, ttl) { m.set(k, { v, exp: now() + ttl * 1000 }); },
  };
}

export function upstashStore(url, token, fetchFn = fetch) {
  const cmd = async (...args) => {
    const r = await fetchFn(url, { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(args), signal: AbortSignal.timeout(3000) });
    const j = await r.json();
    if (!r.ok || j.error) throw new Error('Store error: ' + (j.error || r.status));
    return j.result;
  };
  return {
    durable: true, kind: 'upstash',
    async incr(k, ttl) { const v = await cmd('INCR', k); if (v === 1) await cmd('EXPIRE', k, ttl); return v; },
    incrby: (k, n) => cmd('INCRBY', k, n),
    async sadd(k, v, ttl) { await cmd('SADD', k, v); await cmd('EXPIRE', k, ttl); },
    async smembers(k) { return (await cmd('SMEMBERS', k)) || []; },
    get: (k) => cmd('GET', k),
    set: (k, v, ttl) => cmd('SET', k, String(v), 'EX', ttl),
  };
}

// supabase: a small kv table in the owner's Supabase project (docs/supabase-kv.sql), reached through PostgREST /rpc.
// SERVER ONLY: the service key bypasses row level security, so it is read from env here and never sent to a browser or logged
// (router.js registers every *KEY env value with redact.js). Every op is one SQL function call, so increments are atomic.
// incrby sends no TTL: the SQL keeps an existing row's expiry and gives a new row 400 days (like the analytics counters).
export function supabaseStore(baseUrl, key, fetchFn = fetch) {
  const root = String(baseUrl).replace(/\/+$/, '') + '/rest/v1/rpc/';
  const headers = { apikey: key, 'content-type': 'application/json' };
  if (/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) headers.authorization = 'Bearer ' + key; // legacy service_role JWT; new sb_secret_ keys go in apikey only
  const rpc = async (fn, args) => {
    const r = await fetchFn(root + fn, { method: 'POST', headers, body: JSON.stringify(args), signal: AbortSignal.timeout(3000) });
    if (!r.ok) throw new Error('Store error: supabase ' + fn + ' ' + r.status); // never the body: it could echo the request
    const t = await r.text();
    return t ? JSON.parse(t) : null;
  };
  return {
    durable: true, kind: 'supabase',
    incr: async (k, ttl) => Number(await rpc('kv_incr', { p_key: k, p_by: 1, p_ttl: ttl })),
    incrby: async (k, n) => Number(await rpc('kv_incr', { p_key: k, p_by: n, p_ttl: null })),
    async sadd(k, v, ttl) { await rpc('kv_sadd', { p_key: k, p_member: String(v), p_ttl: ttl }); },
    async smembers(k) { const v = await rpc('kv_get', { p_key: k }); try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch { return []; } },
    get: async (k) => { const v = await rpc('kv_get', { p_key: k }); return v == null ? null : String(v); },
    async set(k, v, ttl) { await rpc('kv_set', { p_key: k, p_value: String(v), p_ttl: ttl }); },
  };
}

let shared;
export function getStore(env) {
  // Order: Upstash, then the owner's Supabase project (needs the server-only service key), then this instance's memory.
  // Vercel's Upstash integration injects KV_REST_API_*; a hand-made database uses UPSTASH_REDIS_REST_*.
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL, token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  if (url && token) return upstashStore(url, token);
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY) return supabaseStore(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY);
  return (shared ||= memoryStore());
}

// Never store a raw IP. Salted hash only.
export const anonId = (ip, salt = '') => createHash('sha256').update(salt + '|' + ip).digest('hex').slice(0, 24);
