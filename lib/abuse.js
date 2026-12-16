import { createHmac } from 'node:crypto';
import { isIPv4, isIPv6 } from 'node:net';
import { domainToASCII } from 'node:url';
import { anonId } from './store.js';
import { safeLog } from './redact.js';
import { recordAbuse } from './analytics.js';
import { DISPOSABLE_DOMAINS } from './disposable-emails.js';

// Free-trial guard. See docs/ANTI-ABUSE.md for the design and what it cannot stop.
// The trial follows things that are costly to recreate (a verified account, a canonical email, a network), never anything
// the browser can reset (cookies, storage, incognito). No fingerprinting and no incognito detection, on purpose.

const DAY = 86400;
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
export function abuseConfig(env) {
  return {
    on: env.ABUSE_GUARD !== '0',
    retentionDays: num(env.ABUSE_RETENTION_DAYS, 90), // how long a canonical-email marker lives
    perNetwork: num(env.FREE_TRIALS_PER_NETWORK, 10), // new trials per IPv4 /24 or IPv6 prefix in 30 days: room for a household or small office
    netWindowDays: 30,
    v6bits: [48, 56, 64].includes(Number(env.ABUSE_IPV6_PREFIX)) ? Number(env.ABUSE_IPV6_PREFIX) : 64,
    turnstile: env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY ? { siteKey: env.TURNSTILE_SITE_KEY, secret: env.TURNSTILE_SECRET } : null,
  };
}

// ---------- canonical email ----------
const INVISIBLE = /[­͏᠎​-‏‪-‮⁠-⁤﻿]/g;
// Domains that are the same mailbox namespace. Kept short and conservative: a wrong merge would deny a real person.
const DOMAIN_ALIAS = { 'googlemail.com': 'gmail.com', 'protonmail.com': 'proton.me', 'protonmail.ch': 'proton.me', 'pm.me': 'proton.me', 'ya.ru': 'yandex.ru', 'yandex.com': 'yandex.ru' };
// Providers that document "+tag" subaddressing (the tag reaches the same inbox). Yahoo uses "-" for separate disposable
// addresses with their own settings, so it is not stripped. Outlook keeps dots; only Gmail ignores them.
const PLUS = new Set(['gmail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'icloud.com', 'proton.me', 'fastmail.com', 'fastmail.fm', 'yandex.ru', 'zoho.com', 'hey.com']);

export function canonicalEmail(raw) {
  if (typeof raw !== 'string' || raw.length > 320) return null;
  const s = raw.normalize('NFKC').replace(INVISIBLE, '').trim().toLowerCase();
  const at = s.lastIndexOf('@');
  if (at < 1) return null;
  let local = s.slice(0, at);
  let domain = domainToASCII(s.slice(at + 1).replace(/\.+$/, '')); // IDN to punycode; '' when not a valid name
  if (!domain || !domain.includes('.') || /[\s@]/.test(local)) return null;
  domain = DOMAIN_ALIAS[domain] || domain;
  if (PLUS.has(domain)) local = local.split('+')[0];
  if (domain === 'gmail.com') local = local.replace(/\./g, '');
  return local ? local + '@' + domain : null;
}

export function isDisposableEmail(email) {
  const c = canonicalEmail(email);
  if (!c) return false;
  const parts = c.slice(c.lastIndexOf('@') + 1).split('.');
  for (let i = 0; i < parts.length - 1; i++) if (DISPOSABLE_DOMAINS.has(parts.slice(i).join('.'))) return true;
  return false;
}

// ---------- coarse network key ----------
// Home and mobile users rotate addresses inside a block, so the trial counts per IPv4 /24 or an IPv6 prefix, not per address.
// IPv6 defaults to /64: a phone or home LAN gets one /64 and rotates inside it, while a /48 at a mobile carrier can hold
// tens of thousands of unrelated customers (too many false positives). ABUSE_IPV6_PREFIX=48 or 56 makes it coarser.
export function networkPrefix(ip, v6bits = 64) {
  let s = String(ip || '').trim().toLowerCase();
  if (s.startsWith('[')) s = s.slice(1, s.indexOf(']') >>> 0); // [v6]:port
  s = s.replace(/%.*$/, ''); // zone id
  const v4 = s.match(/^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/);
  if (v4 && isIPv4(v4[1])) { const p = v4[1].split('.'); return `${p[0]}.${p[1]}.${p[2]}.0/24`; }
  if (!isIPv6(s)) return null;
  const [head, tail] = s.includes('::') ? s.split('::') : [s, null];
  const groups = (x) => (x ? x.split(':').flatMap((g) => (g.includes('.') ? ['0', '0'] : [g])) : []); // an embedded IPv4 tail is two groups
  const h = groups(head), t = groups(tail);
  const all = tail === null ? h : [...h, ...Array(8 - h.length - t.length).fill('0'), ...t];
  const n = Math.ceil(v6bits / 16), keep = all.slice(0, n).map((g) => parseInt(g, 16));
  if (v6bits % 16) keep[n - 1] &= 0xffff << (16 - (v6bits % 16)) & 0xffff;
  return keep.map((g) => g.toString(16)).join(':') + '::/' + v6bits;
}

// Salted with the server secret (HMAC), so a hash of a /24 cannot be reversed by trying all 16 million prefixes.
export const hmacId = (kind, value, secret) => createHmac('sha256', secret).update(kind + '|' + value).digest('hex').slice(0, 24);

// ---------- optional Cloudflare Turnstile ----------
export async function verifyTurnstile(token, secret, fetchFn = fetch) {
  if (typeof token !== 'string' || !token || token.length > 2048) return { ok: false, reason: 'missing' };
  try {
    // remoteip is optional and not sent: Cloudflare does not need the visitor's address from us.
    const r = await fetchFn('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: token }).toString(), signal: AbortSignal.timeout(4000) });
    const j = await r.json();
    return j && j.success === true ? { ok: true } : { ok: false, reason: 'invalid' };
  } catch { return { ok: false, reason: 'unreachable' }; }
}

// ---------- the free-trial gate ----------
const ACCOUNT_TTL = 315360000; // the per-account count lasts the life of the account (10 years)
const err = (m, status, extra = {}) => Object.assign(new Error(m), { status, ...extra });

// Called only for a verified account with no pass, before the cache. Reserves one search on every key it counts against
// (pushed onto quota.keys only after a successful increment, so the router's refund never undoes a write that did not happen).
// Fails CLOSED: if the store errors, the free search is refused with a friendly message. Paid users and signed-out
// visitors never come through here.
export async function reserveFreeSearch(store, { account, ip, token, env, quota, limit, fetchFn = fetch }) {
  const cfg = abuseConfig(env), salt = env.APP_SECRET || '';
  const contact = env.CONTACT_EMAIL ? ` If you think this is a mistake, write to ${env.CONTACT_EMAIL}.` : ' If you think this is a mistake, contact us.';
  const deny = (reason, m, status = 402, extra = {}) => { quota.denied = reason; return err(m, status, { needsPlan: status === 402, ...extra }); };
  const used = () => deny('account', `You have used your ${limit} free searches. Buy a pass to keep searching.`);
  const accountKey = 'free:' + anonId(account.id, salt);
  try {
    if (cfg.on && isDisposableEmail(account.email)) throw deny('disposable', 'Free searches need a permanent email address, not a temporary inbox. Sign in with your usual email, Google or GitHub, or buy a pass to search now.' + contact);
    const usedAcct = Number(await store.get(accountKey)) || 0;
    if (usedAcct >= limit) throw used();
    // The hashed keys need the server secret; without APP_SECRET only the per-account limit applies.
    const guard = cfg.on && salt;
    const ce = guard ? canonicalEmail(account.email) : null;
    const emailKey = ce ? 'ab:em:' + hmacId('email', ce, salt) : null;
    const usedEmail = emailKey ? Number(await store.get(emailKey)) || 0 : 0;
    if (usedEmail >= limit) throw deny('email', `This email address (or a variation of it) has already used its ${limit} free searches on another account. Buy a pass to keep searching.` + contact);
    if (guard && usedAcct === 0 && usedEmail === 0) { // this search would start a new trial
      const net = networkPrefix(ip, cfg.v6bits), netKey = net ? 'ab:net:' + hmacId('net', net, salt) : null; // an unreadable address is skipped, never lumped together
      if (netKey && (Number(await store.get(netKey)) || 0) >= cfg.perNetwork) {
        throw deny('network', 'Many free trials have started from your network recently, so we cannot start another one here right now. Buy a pass to search now, or try again later.' + contact);
      }
      quota.netKey = netKey; // counted only when this search is kept (commitFreeSearch)
      if (cfg.turnstile) {
        const tsKey = 'ab:ts:' + hmacId('ts', account.id, salt);
        if (!(await store.get(tsKey))) {
          const v = await verifyTurnstile(token, cfg.turnstile.secret, fetchFn);
          if (!v.ok) throw deny('challenge', v.reason === 'unreachable' ? 'We could not run the quick human check just now. Try again in a moment.' : 'Please complete the quick check below to start your free searches.', 403, { extra: { needsChallenge: true } });
          await store.set(tsKey, '1', 3600); // one pass covers retries for an hour (the token itself is single use)
        }
      }
    }
    quota.used = await store.incr(accountKey, ACCOUNT_TTL); quota.keys.push(accountKey); quota.reserved = true;
    if (quota.used > limit) throw used(); // parallel requests: the atomic INCR is the real check
    if (emailKey) {
      const ue = await store.incr(emailKey, cfg.retentionDays * DAY); quota.keys.push(emailKey);
      if (ue > limit) throw deny('email', `This email address (or a variation of it) has already used its ${limit} free searches on another account. Buy a pass to keep searching.` + contact);
      quota.used = Math.max(quota.used, ue);
    }
  } catch (e) {
    if (!e.status) { quota.denied = 'store'; safeLog('landed: free-trial check failed closed', e); }
    if (quota.denied) await recordAbuse(store, quota.denied).catch(() => {});
    if (e.status) throw e;
    throw err('We could not check your free searches just now, so they are paused for a moment. Try again shortly, or buy a pass to search now.', 503, { needsPlan: true });
  }
}

// The search ended in results: count the new trial against the network (30-day window).
export async function commitFreeSearch(store, quota, env) {
  if (quota.netKey) await store.incr(quota.netKey, abuseConfig(env).netWindowDays * DAY).catch((e) => safeLog('landed: network count failed', e));
}
