import { signToken } from './plans.js';

const DAY = 86400000;
export const demoSignin = (env) => !env.GOOGLE_CLIENT_ID && env.ALLOW_DEMO_SIGNIN !== '0';
// Demo sign-in has a built-in secret on purpose: it proves nothing about identity, so it must never gate money.
export const authSecret = (env) => env.APP_SECRET || (demoSignin(env) ? 'landed-demo-insecure-secret' : null);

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
