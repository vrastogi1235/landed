// Price watches: "tell me when this drops to my price", and "tell me if it falls while I can still return it".
// Cost design: a watch NEVER triggers a paid price search. Prices come from lib/pricehist.js, which records the lowest
// landed total each day that anyone searched the product. One product watched by 1,000 people costs the same as by one.
// The site stores watches; it does not send email. scripts/watch-alerts.mjs (owner-run) prints the alerts to send.
// Inert until the store is durable: on the memory store every call refuses with a clear message.
import { createHmac, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { parseProduct } from './product.js';
import { readHistory } from './pricehist.js';

export const LIMITS = { free: 3, pass: 25 };
const TTL = 400 * 86400, DAY = 86400000;
const EMAIL = /^[^\s@<>"']{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/i;
const ID = /^[a-f0-9]{24}$/;
export const userKey = (email) => createHash('sha256').update(String(email).trim().toLowerCase()).digest('hex').slice(0, 32);
// shortcut: the key comes from the typed name, so a brand-less name may not match the key a search recorded; return liveKey from /api/compare to fix.
export const productKeyOf = (name) => parseProduct(String(name || '')).key;
export const RETURN_NOTE = 'No Indian retailer we checked promises a refund when the price drops after you buy (Zoutons read five retailers\' terms on 15 Nov 2026). The only firm remedy is the retailer\'s own return policy, if your item is eligible for a return. Some retailers give a goodwill credit if you ask support; that is their choice, not your right.';

const need = (store) => { if (!store?.durable) throw Object.assign(new Error('Price watches need the shared database, which is not switched on yet. Nothing was saved.'), { status: 503 }); };
const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const read = async (store, k) => { try { return JSON.parse((await store.get(k)) || 'null'); } catch { return null; } };

export function unsubToken(id, secret) { return createHmac('sha256', String(secret)).update('unsub:' + id).digest('hex').slice(0, 32); }
export function tokenOk(id, token, secret) {
  if (!secret || !ID.test(String(id)) || typeof token !== 'string' || token.length !== 32) return false;
  return timingSafeEqual(Buffer.from(unsubToken(id, secret)), Buffer.from(token));
}

export function cleanWatch(b, now = Date.now()) {
  const name = String(b?.name ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 140);
  if (name.length < 3) throw bad('Type the product, with brand and model, for example "Samsung Galaxy S25 256GB".');
  const dest = String(b?.dest || 'IN').toUpperCase();
  if (!/^(IN|US|GB|AE|DE)$/.test(dest)) throw bad('Unsupported country');
  const num = (v, label) => { if (v == null || v === '') return null; const n = Number(v); if (!(n > 0 && n < 1e9)) throw bad(`${label} must be a number above 0`); return Math.round(n * 100) / 100; };
  const target = num(b?.target, 'Target price'), paid = num(b?.paid, 'The price you paid');
  if (!target && !paid) throw bad('Set a target price, or the price you paid.');
  let returnUntil = null;
  if (b?.returnUntil) {
    const t = Date.parse(b.returnUntil);
    if (!Number.isFinite(t) || t < now - DAY || t > now + 120 * DAY) throw bad('The last return date must be a date in the next 120 days');
    returnUntil = new Date(t).toISOString().slice(0, 10);
  }
  if (paid && !returnUntil) throw bad('Add the last day you can return it. We only alert while a return is still possible.');
  if (b?.consent !== true) throw bad('Tick the box to agree to price emails for this watch.');
  return { name, dest, target, paid, returnUntil, key: productKeyOf(name) };
}

export async function addWatch(store, { email, plan = 'free', secret }, b, now = Date.now()) {
  need(store);
  if (!EMAIL.test(String(email || ''))) throw bad('Sign in with a confirmed email to set a watch.', 401);
  const w = cleanWatch(b, now), u = userKey(email);
  const mine = (await read(store, 'wu:' + u)) || [];
  const live = [];
  for (const id of mine) { const x = await read(store, 'w:' + id); if (x && x.on) live.push(x); }
  const max = LIMITS[plan] ?? LIMITS.free;
  if (live.length >= max) throw bad(`You have ${live.length} active watches, the limit for your plan is ${max}. Stop one to add another.`, 429);
  if (live.some((x) => x.key === w.key && x.dest === w.dest && x.target === w.target && x.paid === w.paid)) throw bad('You already watch this.', 409);
  const id = randomBytes(12).toString('hex');
  const rec = { id, on: true, email: String(email).trim().toLowerCase(), u, ...w, consentAt: new Date(now).toISOString(), createdAt: new Date(now).toISOString(), lastAlertDay: null };
  await store.set('w:' + id, JSON.stringify(rec), TTL);
  await store.set('wu:' + u, JSON.stringify([...mine.filter((x) => live.some((l) => l.id === x)), id]), TTL);
  await store.sadd('wprod', `${w.key}\u0001${w.dest}`, TTL);
  await store.sadd(`wp:${w.key}:${w.dest}`, id, TTL);
  return { id, unsubscribe: secret ? `/api/watchoff?id=${id}&t=${unsubToken(id, secret)}` : null, watch: publicWatch(rec) };
}

export const publicWatch = (r) => ({ id: r.id, name: r.name, dest: r.dest, target: r.target, paid: r.paid, returnUntil: r.returnUntil, on: r.on, createdAt: r.createdAt });

export async function listWatches(store, email) {
  need(store);
  const out = [];
  for (const id of (await read(store, 'wu:' + userKey(email))) || []) { const r = await read(store, 'w:' + id); if (r && r.on) out.push(publicWatch(r)); }
  return out;
}

// One-click unsubscribe from the email link (no sign-in needed: the signed token is the proof).
export async function stopWatch(store, id, token, secret) {
  need(store);
  if (!tokenOk(id, token, secret)) throw bad('This stop link is not valid.', 403);
  const r = await read(store, 'w:' + id);
  if (r && r.on) await store.set('w:' + id, JSON.stringify({ ...r, on: false, email: null, stoppedAt: new Date().toISOString() }) /* a stopped watch keeps no email */, TTL);
  return { stopped: true };
}

// Pure: should this watch alert today, given the product's recorded prices? Returns null or the alert.
export function evaluate(w, points, now = Date.now()) {
  if (!w?.on || !Array.isArray(points) || !points.length) return null;
  const today = new Date(now).toISOString().slice(0, 10), last = points[points.length - 1];
  if (w.lastAlertDay === today) return null;
  if (now - Date.parse(last.d) > 2 * DAY) return null; // only fresh prices: a week-old low is not news
  if (w.lastAlertPrice != null && last.p >= w.lastAlertPrice) return null; // no repeat for the same or a higher price
  if (w.paid && w.returnUntil) {
    if (today > w.returnUntil) return null;
    if (last.p <= w.paid * 0.97 && w.paid - last.p >= 1) return { kind: 'return_window', price: last.p, currency: last.c, shop: last.s, day: last.d, drop: Math.round((w.paid - last.p) * 100) / 100, returnUntil: w.returnUntil, note: RETURN_NOTE };
    return null;
  }
  if (w.target && last.p <= w.target) return { kind: 'target', price: last.p, currency: last.c, shop: last.s, day: last.d, target: w.target };
  return null;
}

export function alertText(w, a, unsubscribeUrl) {
  const money = `${a.currency} ${a.price.toLocaleString('en-IN')}`;
  const lines = a.kind === 'target'
    ? [`${w.name} was seen at ${money} landed (delivered, with duty where it applies) at ${a.shop} on ${a.day}. Your target was ${a.currency} ${w.target.toLocaleString('en-IN')}.`, 'Prices change fast. Check the shop before you buy.']
    : [`${w.name} was seen at ${money} at ${a.shop} on ${a.day}, ${a.currency} ${a.drop.toLocaleString('en-IN')} below what you paid. Your return window ends on ${a.returnUntil}.`, a.note];
  return { subject: a.kind === 'target' ? `Price watch: ${w.name} reached your price` : `Price fell while you can still return: ${w.name}`, text: [...lines, '', 'This price is the lowest Landed saw when someone searched for it. It is not a promise from the shop.', `Stop this watch: ${unsubscribeUrl}`].join('\n') };
}

// Used by the owner-run script. Reads every watched product's history once, however many people watch it.
export async function dueAlerts(store, { secret, baseUrl = 'https://landed-wheat.vercel.app', now = Date.now() } = {}) {
  need(store);
  const out = [];
  for (const pk of await store.smembers('wprod')) {
    const [key, dest] = String(pk).split('\u0001');
    const points = await readHistory(store, key, dest).catch(() => null);
    if (!points?.length) continue;
    for (const id of await store.smembers(`wp:${key}:${dest}`)) {
      const w = await read(store, 'w:' + id); const a = evaluate(w, points, now);
      if (!a) continue;
      const url = `${baseUrl}/api/watchoff?id=${id}&t=${unsubToken(id, secret)}`;
      out.push({ id, to: w.email, ...alertText(w, a, url), alert: a });
    }
  }
  return out;
}

export async function markSent(store, id, alert, now = Date.now()) {
  const r = await read(store, 'w:' + id); if (!r) return;
  await store.set('w:' + id, JSON.stringify({ ...r, lastAlertDay: new Date(now).toISOString().slice(0, 10), lastAlertPrice: alert.price }), TTL);
}

// Factory for lib/router.js. Watches need a real signed-in account (the email is the account's, so nobody can subscribe someone else).
export function watchHandlers({ json, bad: mkBad, body, throttle, acct, getStore, paid }) {
  return {
    async watch(req, env) {
      await throttle(req, env, 'watch', 30);
      const a = acct(req), st = getStore(env);
      if (req.method === 'GET') { if (!a?.real) throw mkBad('Sign in to see your watches.', 401); return json({ watches: await listWatches(st, a.email), limits: LIMITS }); }
      if (req.method !== 'POST') throw mkBad('Method not allowed', 405);
      if (!a?.real) throw mkBad('Sign in with a confirmed email to set a price watch.', 401);
      const plan = paid && paid(req, env) ? 'pass' : 'free';
      return json(await addWatch(st, { email: a.email, plan, secret: env.APP_SECRET }, await body(req)));
    },
    async watchoff(req, env, u) {
      await throttle(req, env, 'watchoff', 60);
      const r = await stopWatch(getStore(env), u.searchParams.get('id'), u.searchParams.get('t'), env.APP_SECRET);
      return json({ ...r, message: 'This price watch is stopped. You will not get more emails about it.' });
    },
  };
}
