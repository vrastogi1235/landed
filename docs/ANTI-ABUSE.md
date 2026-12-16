# Free-trial anti-abuse

What stops people from getting the free product searches again and again, what it cannot stop, and what you need to set up.

## The rules

- **Signed out:** a free link or name check with the single cheapest trusted result, metered per hashed IP per day. The guard below does not touch this.
- **Verified account, no pass:** 2 free product searches for the life of the account (`FREE_ACCOUNT_SEARCHES`). This is the "free trial".
- **Pass holders:** never go through the guard. A disposable email or a busy network never blocks someone who paid.

## Design: follow what is costly to recreate

Incognito mode, clearing cookies, a new browser or a new device all reset the browser. So the free trial **does not depend on anything in the browser**. It follows:

1. **The verified account** (Supabase email link, Google, GitHub). Already counted server side per account ID. Legacy demo tokens never count as verified.
2. **A canonical email.** Accounts whose emails collapse to the same mailbox share one trial: `a.sha+x@googlemail.com` and `asha@gmail.com` count as one. The rules (`lib/abuse.js`, `canonicalEmail`):
   - Unicode NFKC normalization (full-width letters fold to ASCII), invisible characters removed, trimmed, lower case, trailing dot on the domain removed, internationalised domains turned into punycode.
   - Gmail: dots removed, `googlemail.com` becomes `gmail.com`.
   - `+tag` is removed only for providers that document it as the same inbox: Gmail, Outlook, Hotmail, Live, MSN, iCloud, Proton, Fastmail, Yandex, Zoho, HEY.
   - Proton (`protonmail.com`, `protonmail.ch`, `pm.me`, `proton.me`) and Yandex (`ya.ru`, `yandex.com`, `yandex.ru`) aliases merge.
   - Deliberately **not** done: Yahoo `-` addresses (separate mailboxes), Outlook dots (significant), `+` on unknown domains, Cyrillic look-alike letters. A wrong merge denies a real person, so the list stays conservative.
3. **Disposable inboxes are refused** for the free trial (`lib/disposable-emails.js`, about 150 domains plus their subdomains). Sign-in still works and they can still buy a pass.
4. **Network velocity.** At most `FREE_TRIALS_PER_NETWORK` (default 10) **new** trials per network per 30 days. A network is an IPv4 /24, or an IPv6 /64 by default (a phone or home LAN gets one /64 and rotates privacy addresses inside it. A /48 at a mobile carrier can hold tens of thousands of strangers, so it is opt-in via `ABUSE_IPV6_PREFIX=48`). Only searches that return results count, so "which size?" questions and no-match searches do not use up the network. IP is never the only signal and never a block on its own. It limits how fast new trials can start in one place.
5. **Optional human check** (Cloudflare Turnstile) on the first free search of a trial only. One pass is remembered for an hour so a retry does not ask again.

Not built, on purpose: incognito detection and canvas, audio or font fingerprinting. They are unreliable, easy to spoof with an anti-detect browser, privacy-hostile, and would need a consent banner in many countries.

### What is stored (all salted, never raw)

| Key | What | Lives |
|---|---|---|
| `free:<hash of account id>` | free searches used by the account | 10 years (existing) |
| `ab:em:<HMAC of canonical email>` | free searches used by that mailbox | `ABUSE_RETENTION_DAYS` (90) |
| `ab:net:<HMAC of /24 or /64>` | new trials from that network | 30 days |
| `ab:ts:<HMAC of account id>` | passed the human check | 1 hour |
| `an:<day>:abuse:<reason>` | owner counters, numbers only | 400 days |

The HMAC uses `APP_SECRET`. Without `APP_SECRET` the email and network keys are skipped (a /24 hash without a secret could be reversed by trying every prefix), and only the per-account limit applies. A test scans every stored key and value for the raw IP, email and local part.

### Denials (each says why and what to do next)

| Reason (owner stats) | HTTP | Next step offered |
|---|---|---|
| `disposable` | 402 | use a permanent email, or buy a pass, or contact you |
| `account` | 402 | buy a pass |
| `email` | 402 | buy a pass, or contact you |
| `network` | 402 | buy a pass, try later, or contact you |
| `challenge` | 403 | complete the check (the widget appears), try again |
| `store` | 503 | try again shortly, or buy a pass |

Set `CONTACT_EMAIL` so the messages name a real address. Most `account` denials are simply the normal end of a trial, not abuse. See the counts at `/api/stats` (owner token): `freeTrialDenials` by reason and `abuseGuard` on or off.

### Fail closed

If the shared store errors while checking a free account, the free search is **refused** with the friendly `store` message. It is never granted unchecked. Paid users and the signed-out check do not go through this code, so they behave exactly as before.

## Durable store: the real constraint

Without a shared store every limit lives in one server instance's memory, and Vercel starts new instances all the time. **None of these limits are reliable until a durable store is connected.** The selection order is Upstash, then Supabase, then memory, and `/api/status` reports which one is active (`store`).

### Supabase (uses the project you already have)

1. In Supabase, open **SQL Editor** and run `docs/supabase-kv.sql`. It creates a `kv` table with row level security on and **no policies**, plus small functions (`kv_incr`, `kv_get`, `kv_set`, `kv_sadd`, `kv_purge`) that only the service role may run. Increments are one SQL statement, so parallel requests cannot over-count. Expired rows are deleted as the table is used, so the retention periods above are real.
2. In **Project Settings, API Keys**, copy the **secret** key (or the legacy `service_role` key).
3. In Vercel (or Netlify) add it as the environment variable `SUPABASE_SERVICE_KEY`, for Production only, and redeploy. `SUPABASE_URL` is already set.
4. Check `/api/status` shows `"store":"supabase"`, then run the smoke test at the bottom of the SQL file. The SQL was checked against a fake in the tests but has not been run on a real Postgres yet, so do this once.

The service key bypasses row level security. It is read only on the server, never sent to a browser, and scrubbed from every log and error by `lib/redact.js`. Never put it in a file in this repo, a `NEXT_PUBLIC_`-style variable or the page.

## Optional: Cloudflare Turnstile

Off by default, never required.

1. Cloudflare dashboard, **Turnstile**, **Add widget**. Add your site's hostname, choose **Managed** mode.
2. Copy the **site key** (public) into `TURNSTILE_SITE_KEY` and the **secret key** into `TURNSTILE_SECRET`. Both must be set or neither.
3. Redeploy. The widget appears only when a verified account starts its free trial. Everyone else never sees it.

The CSP already allows `https://challenges.cloudflare.com` for scripts and frames (`lib/security.js`, `vercel.json`, `netlify.toml`). The browser never calls siteverify; the server does, with the secret, and does not send the visitor's IP.

Also turn on Supabase's own protection, because **account creation goes straight from the browser to Supabase and never reaches this server**: Supabase dashboard, **Authentication, Attack Protection**, enable CAPTCHA (Turnstile is supported, use the same widget or a second one) and keep the sign-up and email rate limits on.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `SUPABASE_SERVICE_KEY` | none | server-only secret key; turns on the Supabase store |
| `ABUSE_GUARD` | on | `0` turns off the disposable, email, network and human checks (the per-account limit stays) |
| `FREE_TRIALS_PER_NETWORK` | 10 | new free trials per network per 30 days |
| `ABUSE_IPV6_PREFIX` | 64 | 48, 56 or 64 |
| `ABUSE_RETENTION_DAYS` | 90 | how long the canonical-email marker lives |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | none | optional human check |
| `CONTACT_EMAIL` | none | shown in denial messages |
| `FREE_ACCOUNT_IP_DAILY` | 6 | existing: free-account searches per IP per day |

## Threat model: what still gets through

Honest estimate, once a durable store is connected: this stops the casual and lazy abuse that makes up most of it (incognito, clearing cookies, Gmail dot and plus tricks, temporary inboxes, a script making accounts from one machine). Guess: **80 to 90 percent of repeat-trial attempts** by ordinary users. It does **not** stop a determined person:

- **Many real inboxes.** Someone with ten genuine Gmail or Outlook accounts gets ten trials, 2 searches each. The cost to them is real (phone verification at Google, time), and the cost to you is 20 searches. Accept it.
- **Residential proxies and mobile data.** Rotating to new /24 networks gets around the network limit. Turnstile raises the cost for scripts; it does not stop a human.
- **Pass resale or sharing, and token sharing.** A signed pass token works for whoever holds it until it expires or its search cap is reached. The per-pass cap limits the damage. Binding a pass to one account is the next step if this shows up.
- **Shared sign-in sessions.** Several people using one account share its 2 searches, which is fine.
- **Look-alike Unicode emails.** These are real, separate mailboxes. Providers like Gmail do not allow them anyway.
- **Waiting out the retention.** After `ABUSE_RETENTION_DAYS` (90) the email marker is deleted, so the same mailbox can start one new trial on a NEW account (the old account keeps its own lifetime count). That is the price of not keeping data longer. If you change the number, change the "90 days" in public/privacy.html too.
- **Spoofed client IP headers.** The IP comes from the first `x-forwarded-for` entry. Vercel sets that header itself. On other hosts check that the platform overwrites it, or the network limit and the signed-out meter can be dodged.
- **Without a durable store** every one of these limits is per instance and leaks.

## False positives (real users wrongly refused)

- **Mobile carriers and CGNAT** (Jio, Airtel and others put many customers behind shared IPv4 addresses), **offices, campuses, cafes and hostels**: many people on one /24. If `network` denials climb in the owner stats while sales do not, raise `FREE_TRIALS_PER_NETWORK`, or set it very high and rely on Turnstile and the email rules.
- **People who changed email** but had used a variant before: rare, the message says to contact you.
- **New disposable-looking domains** that are actually real: remove them from the list.

Every refusal names the reason and offers a pass or contact, so a false positive costs a sale or an email, not a silent failure.

## Maintaining the disposable list

Edit `lib/disposable-emails.js`: add lowercase domains, update `LAST_REVIEWED`, run `npm test`. A test fails on purpose about 400 days after `LAST_REVIEWED` and turns `npm test` red, so the list does not rot silently. Review the list and bump the date to fix it. Review against the community `disposable-email-domains` list on GitHub. Never add a mainstream provider. There is no runtime download on purpose.

## Recommended next steps

1. Run the SQL and set `SUPABASE_SERVICE_KEY` (nothing above is reliable until then).
2. Turn on Supabase Auth CAPTCHA and keep its rate limits.
3. Set `CONTACT_EMAIL`.
4. Watch `freeTrialDenials` for two weeks, then tune `FREE_TRIALS_PER_NETWORK`.
5. If pass sharing appears, bind passes to the buying account.
