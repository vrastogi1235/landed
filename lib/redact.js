// Nothing secret may reach a log, an error response or a browser. Applied to anything we print.
const PATTERNS = [
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [redacted]'],
  [/(api[_-]?key|apikey|access[_-]?token|secret|password|authorization)(["']?\s*[:=]\s*["']?)[^\s"'&,;)]{4,}/gi, '$1$2[redacted]'],
  [/\b(sk|rk|pk)_(live|test)_[A-Za-z0-9]{8,}/g, '[redacted-stripe-key]'],
  [/\bsb_(secret|publishable)_[A-Za-z0-9_-]{8,}/g, '[redacted-supabase-key]'],
  [/\b[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g, '[redacted-token]'],
  [/\b[0-9a-f]{40,}\b/gi, '[redacted-hex]'],
];

// The exact value of every secret the server holds is scrubbed too, in whatever format it turns up.
// Public values (the Supabase URL and publishable key, the Google client ID) are not secrets and are left alone.
const PUBLIC = new Set(['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'GOOGLE_CLIENT_ID', 'SITE_URL']);
let VALUES = [];
export function registerSecrets(env) {
  VALUES = Object.entries(env || {}).filter(([k, v]) => !PUBLIC.has(k) && /(KEY|SECRET|TOKEN|PASS)/i.test(k) && typeof v === 'string' && v.length >= 8).map(([, v]) => v);
}

export function redact(v) {
  let s = String(v ?? '');
  for (const val of VALUES) s = s.split(val).join('[redacted]');
  return PATTERNS.reduce((t, [re, to]) => t.replace(re, to), s);
}

// Log an unexpected error without ever printing its details raw: messages, stacks and causes are all scrubbed.
export function safeLog(label, err) {
  console.error(redact(`${label}: ${err?.name || 'Error'}: ${err?.message || err}\n${(err?.stack || '').split('\n').slice(1, 5).join('\n')}${err?.cause ? '\ncause: ' + (err.cause.message || err.cause) : ''}`));
}
