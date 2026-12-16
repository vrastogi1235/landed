// Owner-run: list the price-watch emails that are due today. It does NOT send anything.
//   node scripts/watch-alerts.mjs            prints one JSON line per email (to, subject, text) for your email service
//   node scripts/watch-alerts.mjs --mark     same, and records them as sent so they are not repeated tomorrow
// Run it with the same env as the site (UPSTASH_* or SUPABASE_URL + SUPABASE_SERVICE_KEY, APP_SECRET, SITE_URL).
// Send only to the addresses printed: each one set the watch while signed in and ticked the consent box.
import { getStore } from '../lib/store.js';
import { dueAlerts, markSent } from '../lib/watch.js';

const env = process.env, mark = process.argv.includes('--mark');
if (!env.APP_SECRET) { console.error('APP_SECRET is not set: the stop links would not work. Nothing printed.'); process.exit(1); }
const store = getStore(env);
if (!store.durable) { console.error('The store is not durable (memory). There are no watches to read.'); process.exit(1); }
const due = await dueAlerts(store, { secret: env.APP_SECRET, baseUrl: (env.SITE_URL || 'https://landed-wheat.vercel.app').replace(/\/$/, '') });
for (const d of due) {
  console.log(JSON.stringify({ to: d.to, subject: d.subject, text: d.text }));
  if (mark) await markSent(store, d.id, d.alert);
}
console.error(`${due.length} alert${due.length === 1 ? '' : 's'} due${mark ? ', marked as sent' : ' (not marked; add --mark after sending)'}.`);
