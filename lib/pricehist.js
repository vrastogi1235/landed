// Price history is OUR OWN record, built from what Landed actually saw when people searched. It is never back-filled.
// One point per product, destination and day (the lowest landed total seen that day). Needs a durable store.
const KEEP = 400, TTL = 400 * 86400;
const key = (productKey, dest) => `ph:${productKey}:${dest}`;
const day = (t) => new Date(t).toISOString().slice(0, 10);

export async function recordPoint(store, productKey, dest, { price, currency, shop }, now = Date.now()) {
  if (!store.durable || !productKey || !(price > 0)) return;
  let list = []; try { list = JSON.parse((await store.get(key(productKey, dest))) || '[]'); } catch { /* start fresh */ }
  const d = day(now), last = list[list.length - 1];
  if (last && last.d === d) { if (price < last.p) list[list.length - 1] = { d, p: price, c: currency, s: shop }; }
  else list.push({ d, p: price, c: currency, s: shop });
  await store.set(key(productKey, dest), JSON.stringify(list.slice(-KEEP)), TTL);
}

export async function readHistory(store, productKey, dest) {
  if (!store.durable) return null;
  try { return JSON.parse((await store.get(key(productKey, dest))) || '[]'); } catch { return []; }
}

// Needs at least 2 days to draw a line, and 5 days before it says anything about whether the price is good.
export function summarise(points, current) {
  if (!points || points.length < 2) return null;
  const same = points.filter((p) => p.c === points[points.length - 1].c);
  const prices = same.map((p) => p.p), sorted = [...prices].sort((a, b) => a - b);
  const median = sorted.length % 2 ? sorted[sorted.length >> 1] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  const out = { points: same, since: same[0].d, days: same.length, low: sorted[0], high: sorted[sorted.length - 1], median, currency: same[0].c, verdict: null };
  if (same.length >= 5 && current > 0) out.verdict = current <= median * 0.95 ? 'below' : current >= median * 1.05 ? 'above' : 'typical';
  return out;
}
