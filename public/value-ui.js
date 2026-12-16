// Small helpers shared by shop-check, decide and watch pages. Server text only ever goes in with textContent.
import { el, accountToken } from './common.js';

export async function postJSON(name, body, { method = 'POST' } = {}) {
  const h = { 'content-type': 'application/json' };
  const tok = await accountToken(); if (tok) h.authorization = 'Bearer ' + tok;
  const plan = localStorage.getItem('landed_plan'); if (plan) h['x-plan-token'] = plan;
  const r = await fetch('/api/' + name, { method, headers: h, body: method === 'GET' ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong. Try again.'), { status: r.status });
  return j;
}
export const safeHref = (u) => (/^https:\/\//i.test(String(u || '')) || /^\/[a-z0-9-]/i.test(String(u || '')) ? String(u) : null);
export function extLink(text, href) {
  const u = safeHref(href); if (!u) return el('span', null, text);
  const a = el('a', null, text); a.href = u;
  if (/^https:/.test(u)) { a.target = '_blank'; a.rel = 'noopener nofollow'; }
  return a;
}
export function focusOut(out, h) {
  out.hidden = false; h.tabIndex = -1; h.focus({ preventScroll: true });
  out.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
