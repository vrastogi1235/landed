# Your email list: collect it, keep it, and use it lawfully

## How people get on the list
At sign-in there is a box that is **unticked by default**: "Also email me occasional deals and updates." If they tick it, Supabase stores on their account:
`marketing_opt_in = true`, the time they agreed (`marketing_opt_in_at`) and where (`marketing_source`).
Signed-in people can switch it off or on later with the box in the footer. Nobody is added without ticking it. Do not change that: emailing people who never agreed breaks anti-spam and privacy laws (India's DPDP Act, the EU/UK GDPR, the US CAN-SPAM Act) and gets sending accounts suspended.

People who sign in with Google, GitHub or Apple (once those are on) are not on the list until they tick the footer box.

## Where the list lives
In your own Supabase project, not with me and not in this repository. To export it:
1. Open your Supabase project, then **SQL Editor**, then **New query**.
2. Run:

```sql
select
  email,
  raw_user_meta_data->>'marketing_opt_in_at' as agreed_at,
  raw_user_meta_data->>'marketing_source' as agreed_where,
  created_at
from auth.users
where raw_user_meta_data->>'marketing_opt_in' = 'true'
  and email_confirmed_at is not null
order by created_at desc;
```

3. Press **Download CSV** in the results panel. Keep the file somewhere private and delete old copies.

Only emails that were confirmed (they clicked the sign-in link) are included, so typos and fake addresses are filtered out.

## Sending campaigns
This site does not send marketing email. You need an email service account (Brevo, Mailchimp, Resend, Loops or similar). Before you send:
- Import only the exported opt-in list.
- Every email needs a working **unsubscribe link** and your business name and postal address (CAN-SPAM requires it).
- When someone unsubscribes in that service, also untick their box in Supabase, or ask them to untick the footer box, so the two stay in step. Re-export before every campaign.
- Do not email people who only signed in and did not tick the box, even once.
- Supabase's own email sender is only for sign-in links. Do not use it for marketing.
- Tell people what to expect. Keep the frequency low and the content useful.

## Keeping it safe
The export contains personal data. Do not paste it into chats, share it by messaging apps, or commit it to GitHub. Protect your Supabase account with two-factor authentication.
