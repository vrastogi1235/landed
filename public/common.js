// Shared by the account pages. Server strings are only ever put into the page with textContent.
export const $ = (s, r = document) => r.querySelector(s);
export const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
let statusP = null;
export const getStatus = () => (statusP ||= fetch('/api/status').then((r) => r.json()).catch(() => null));

export async function accountToken() {
  const status = await getStatus(), s = read('landed_sb'), sb = status?.auth?.supabase;
  if (!s || !sb) return null;
  if (s.exp - 60000 > Date.now()) return s.access;
  const r = await fetch(sb.url + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: sb.anonKey, 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token: s.refresh }) }).catch(() => null);
  if (!r?.ok) return null;
  const j = await r.json();
  localStorage.setItem('landed_sb', JSON.stringify({ access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 }));
  return j.access_token;
}
export async function api(path, { method = 'GET', body } = {}) {
  const h = { 'content-type': 'application/json' }, tok = await accountToken(), plan = localStorage.getItem('landed_plan');
  if (tok) h.authorization = 'Bearer ' + tok; if (plan) h['x-plan-token'] = plan;
  const r = await fetch('/api/' + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong'), { status: r.status });
  return j;
}
export async function needSignIn(root) {
  if (await accountToken()) return false;
  root.replaceChildren(el('h2', null, 'Sign in to continue'), el('p', 'mute', 'This page is private to your account. Sign in with your email on the home page, then come back.'));
  const a = el('a', 'go', 'Go to sign in'); a.href = '/'; root.append(a); return true;
}
export const fmtMoney = (n, cur) => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || 'USD', maximumFractionDigits: 2 }).format(n); } catch { return `${cur || ''} ${n}`; } };
export const fmtDate = (s) => new Date(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
export const NAV = '<a href="/how-it-works.html">How it works</a><a href="/shop-check.html">Shop check</a><a href="/decide.html">Buy or import?</a><a href="/import.html">Import to India</a><a href="/pricing.html">Plans</a><a href="/faq.html">FAQ</a><a href="/orders.html">Orders</a><a href="/billing.html">Billing</a><a href="/extension.html">Extension</a>';
