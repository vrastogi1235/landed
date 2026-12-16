// Test helper: run one /api/compare request through the real router with a mocked search API. No network: anything that is
// not serpapi.com fails, so FX falls back to the bundled sample rates. All keys below are fake.
import { route } from '../../lib/router.js';
import { signToken } from '../../lib/plans.js';

export const ENV = { SOURCE_MODE: 'live', LINK_CHECK: '0', SERPAPI_KEY: 'fake-serp-key-for-tests-only', LIVE_ALLOW_MEMORY: '1', APP_SECRET: 'fake-app-secret-for-tests-only',
  FREE_TRIALS_PER_NETWORK: '100000', FREE_ACCOUNT_SEARCHES: '100000', FREE_ACCOUNT_IP_DAILY: '100000', FREE_DAILY_SEARCHES: '100000', ACCOUNT_DAILY_SEARCHES: '100000', MAX_FRESH_PER_MONTH: '100000' };
let seq = 0, link = 0;
export const toSerp = (rows = []) => ({ shopping_results: rows.map(([title, p, source]) => ({ title, source, ...(typeof p === 'number' ? { extracted_price: p } : { price: p }), link: `https://${source.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.example/p/${++link}` })) });

// gl: { in: rows, us: rows, ... }. Returns the parsed JSON body.
export async function compareLive(query, gl, { dest = 'IN', signedIn = true, env = {} } = {}) {
  const n = ++seq, real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    if (u.hostname !== 'serpapi.com') return { ok: false, status: 503, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => toSerp(gl[u.searchParams.get('gl')]) };
  };
  const h = { 'x-forwarded-for': `198.19.${n >> 8}.${n & 255}` };
  if (signedIn) h.authorization = 'Bearer ' + signToken({ kind: 'acct', email: `mm${n}@example.test`, real: true, exp: Date.now() + 1e9 }, ENV.APP_SECRET);
  try {
    const r = await route(new Request('http://localhost/api/compare', { method: 'POST', headers: h, body: JSON.stringify({ query, dest, fresh: true }) }), { ...ENV, ...env });
    return await r.json();
  } finally { globalThis.fetch = real; }
}
