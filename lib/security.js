// One source of truth for browser security headers. vercel.json, netlify.toml and server.js must match it (a test checks).
export const CSP = [
  "default-src 'self'",
  "script-src 'self' https://accounts.google.com/gsi/client https://challenges.cloudflare.com",
  "style-src 'self' https://fonts.googleapis.com https://accounts.google.com/gsi/style",
  "style-src-attr 'unsafe-inline'", // inline custom properties on receipts; no script allowed this way
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self' https://accounts.google.com/gsi/ https://*.supabase.co",
  "frame-src https://accounts.google.com/gsi/ https://challenges.cloudflare.com",
  "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');

export const SECURITY_HEADERS = {
  'content-security-policy': CSP,
  'strict-transport-security': 'max-age=63072000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(self), microphone=(), geolocation=(), payment=()',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'x-permitted-cross-domain-policies': 'none',
};
