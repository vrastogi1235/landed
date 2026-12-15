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

let shared;
export function getStore(env) {
  // Vercel's Upstash integration injects KV_REST_API_*; a hand-made database uses UPSTASH_REDIS_REST_*.
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL, token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  if (url && token) return upstashStore(url, token);
  return (shared ||= memoryStore());
}

// Never store a raw IP. Salted hash only.
export const anonId = (ip, salt = '') => createHash('sha256').update(salt + '|' + ip).digest('hex').slice(0, 24);
