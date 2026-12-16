// Fair-use limits on FRESH searches (cache hits are free and never count). Windows are UTC days and months.
export const limitsFor = (env) => ({
  anon: Number(env.FREE_DAILY_SEARCHES) || 2,
  freeAccount: Number(env.FREE_ACCOUNT_SEARCHES) || 2, // lifetime, per verified account
  freeAccountIpDaily: Number(env.FREE_ACCOUNT_IP_DAILY) || 6, // brake on mass sign-ups from one network
  account: Number(env.ACCOUNT_DAILY_SEARCHES) || 100,
  monthly: Number(env.MAX_FRESH_PER_MONTH) || 2000, // hard ceiling on what the data source can bill you
  photosDaily: Number(env.PHOTOS_DAILY) || 30,
});
const day = (t) => new Date(t).toISOString().slice(0, 10);

export async function meter(store, { id, signedIn, limits, now = Date.now(), kind = 'search' }) {
  const per = kind === 'photo' ? limits.photosDaily : signedIn ? limits.account : limits.anon;
  const used = await store.incr(`q:${kind}:${id}:${day(now)}`, 172800);
  if (used > per) return { ok: false, used, limit: per, reason: 'daily' };
  const month = await store.incr(`q:${kind}:all:${day(now).slice(0, 7)}`, 3000000);
  if (month > limits.monthly) return { ok: false, used, limit: per, reason: 'monthly' };
  return { ok: true, used, limit: per };
}

export async function cached(store, key, ttlSec, fn, { fresh = false, keep = () => true } = {}) {
  const hit = fresh ? null : await store.get(key).catch(() => null);
  if (hit) return { value: JSON.parse(hit), hit: true };
  const value = await fn();
  if (keep(value)) await store.set(key, JSON.stringify(value), ttlSec).catch(() => {});
  return { value, hit: false };
}
