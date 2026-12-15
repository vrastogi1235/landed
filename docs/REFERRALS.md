# Referrals: how they work and how you pay them

**Link:** every verified account gets a personal link, `https://your-site/?ref=CODE`. The code is derived from the account, so it is the same every time and needs no database.

**When a credit is earned:** only when someone arrives through the link, signs in with a verified email, and then pays for a pass. One credit per referred buyer (their first order). You cannot refer yourself. The credit is a percentage (`REFERRAL_PERCENT`, default 20) of that order.

**The ledger is Stripe.** Each checkout stores the referrer's code and a hashed buyer ID in its metadata. The site adds up paid sessions per code and shows the referrer their totals. Nothing else has to be stored for that to work.

**Paying people (manual):**
1. In Stripe, open Payments and the checkout sessions that have a `ref` in their metadata. Add up credits per code.
2. To find who owns a code, open Supabase, then SQL Editor, and run:

```sql
select email, raw_user_meta_data->>'referral_code' as code
from auth.users
where raw_user_meta_data->>'referral_code' is not null;
```

(The site writes `referral_code` onto the account the first time its owner opens their link.)
3. Pay them yourself, and keep a record. You are responsible for any tax and for the programme's terms, which are on the Terms page.

**Limits right now:** "joined" counts need the shared database (Upstash). Order and credit totals work without it. Amounts from test-mode payments are not real money.
