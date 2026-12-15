# Security

## Where secrets live
API keys and tokens (Stripe, SerpApi, Anthropic, `APP_SECRET`, `ADMIN_TOKEN`) exist **only** as server environment variables on the host (Vercel, marked sensitive). They are never in the repository, never in the page or its scripts, and never in an API response. The only values the browser receives are public by design: the Supabase project address and publishable key, and the Google client ID.

Enforced by tests that run on every push: a scan of every tracked file for secret-shaped strings, a test that plants fake secrets in every server error path and fails if any appears in a response, header or log, and a check that internal lookup addresses never leave the server.

## User data
- Sign-in is handled by Supabase. We never see or store a password.
- Analytics are daily counts. No IP, email, search text or full referrer URL is stored.
- Referral, rating, free-search and history records use a salted hash of the account id, not the email.
- Saved searches can be erased by the user. Marketing email consent is opt-in, timestamped and reversible.
- The owner-only stats page needs `ADMIN_TOKEN`, compared in constant time, and returns 404 otherwise.

## Server rules
Strict Content-Security-Policy with no inline or eval scripts, HSTS, nosniff, frame-ancestors none, `no-store` on API responses, a 5 MB body cap, 200-character search queries, throttles on sign-in and checkout, generic 500 errors, signed expiring tokens compared in constant time, the search API key sent only to the search API's own host, and logs scrubbed of every known secret value.

## Not done
No third-party penetration test and no automated scanner run (OWASP ZAP needs Docker, which is not installed on the build machine). Tokens for the signed-in session are held in the browser's storage, so a script-injection bug would expose them: the strict CSP is the guard against that, and moving to HTTP-only cookies is the next step.

## Reporting a problem
Open a private security advisory on the GitHub repository, or contact the owner. Please do not post details publicly.
