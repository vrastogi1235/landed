import { signToken } from './plans.js';

const DAY = 86400000;
// Demo sign-in exists only for local trials. Real login (Supabase or Google) switches it off for good.
export const demoSignin = (env) => !env.GOOGLE_CLIENT_ID && !env.SUPABASE_URL && env.ALLOW_DEMO_SIGNIN !== '0';
// Demo sign-in has a built-in secret on purpose: it proves nothing about identity, so it must never gate money.
export const authSecret = (env) => env.APP_SECRET || (demoSignin(env) && !env.VERCEL ? 'landed-demo-insecure-secret' : null); // never the public constant on a real host

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

// Real accounts: Google Sign-In. Google verifies the ID token; we check audience and that the email is verified.
export async function verifyGoogle(credential, clientId, fetchFn = fetch) {
  const r = await fetchFn('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential), { signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw Object.assign(new Error('Google rejected the sign-in'), { status: 401 });
  const j = await r.json();
  if (j.aud !== clientId || !['accounts.google.com', 'https://accounts.google.com'].includes(j.iss) || String(j.email_verified) !== 'true' || !j.email) throw Object.assign(new Error('Google sign-in could not be verified'), { status: 401 });
  return { email: j.email, name: j.name || j.email.split('@')[0], real: true };
}

export async function signIn(body, env, fetchFn = fetch) {
  let user;
  if (env.GOOGLE_CLIENT_ID) {
    if (!body.credential) throw Object.assign(new Error('Sign in with Google'), { status: 400 });
    user = await verifyGoogle(String(body.credential), env.GOOGLE_CLIENT_ID, fetchFn);
  } else if (demoSignin(env)) {
    const email = String(body.email || '').trim().toLowerCase();
    if (!EMAIL.test(email)) throw Object.assign(new Error('Enter a valid email'), { status: 400 });
    user = { email, name: email.split('@')[0], real: false };
  } else throw Object.assign(new Error('Sign-in is not configured'), { status: 503 });
  const secret = authSecret(env);
  if (!secret) throw Object.assign(new Error('APP_SECRET is not set'), { status: 503 });
  const token = signToken({ kind: 'acct', email: user.email, name: user.name, real: user.real, exp: Date.now() + 30 * DAY }, secret);
  return { token, user: { email: user.email, name: user.name }, verified: user.real };
}

// Managed login (Supabase Auth): email link, Google, GitHub, Apple. We never see a password.
// The browser holds a Supabase access token. We ask Supabase who it belongs to, so revoked or forged tokens fail.
// SUPABASE_URL and SUPABASE_ANON_KEY are public values by design (they ship in the page).
const cache = new Map();
export async function supabaseUser(token, env, fetchFn = fetch, now = Date.now()) {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token || '')) return null;
  const hit = cache.get(token);
  if (hit && hit.exp > now) return hit.user;
  const r = await fetchFn(env.SUPABASE_URL.replace(/\/$/, '') + '/auth/v1/user', { headers: { apikey: env.SUPABASE_ANON_KEY, authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(4000) }).catch(() => null);
  let user = null;
  if (r && r.ok) {
    const j = await r.json().catch(() => null);
    if (j && typeof j.id === 'string') {
      const email = typeof j.email === 'string' ? j.email.toLowerCase() : null;
      user = { id: j.id, email, name: String(j.user_metadata?.full_name || j.user_metadata?.name || (email || '').split('@')[0] || 'Member').slice(0, 60),
        real: !!(j.email_confirmed_at || j.confirmed_at), provider: String(j.app_metadata?.provider || 'email') };
    }
  }
  if (cache.size > 500) cache.clear();
  cache.set(token, { user, exp: now + (user ? 60000 : 10000) });
  return user;
}
