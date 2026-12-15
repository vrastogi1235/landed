// node scripts/matrix-real.mjs   (needs SERPAPI_KEY in the environment; uses about 2 paid searches per query)
// Runs a spread of real products through the real engine and prints health metrics, so gaps show up on real data,
// not only on fixtures. Prints no secrets. Counts only; read the output for anything that looks wrong.
import { route } from '../lib/router.js';
import { signToken } from '../lib/plans.js';

if (!process.env.SERPAPI_KEY) { console.error('Set SERPAPI_KEY first.'); process.exit(1); }
const env = { ...process.env, SOURCE_MODE: 'live', LIVE_ALLOW_MEMORY: '1', LIVE_MARKETS: process.env.LIVE_MARKETS || 'IN,US' };
const tok = signToken({ kind: 'acct', email: 'matrix@local.test', real: false, exp: Date.now() + 1e9 }, 'landed-demo-insecure-secret');
const QUERIES = (process.argv.slice(2).length ? process.argv.slice(2) : [
  'Samsung Galaxy S25 256GB', 'iPhone 16 Pro 256GB', 'Sony WH-1000XM5', 'Apple MacBook Air M3 13', 'Nike Air Force 1 07 white', 'Lego Technic 42143',
  'Dyson V15 Detect', 'Canon EOS R50', 'PlayStation 5 Slim', 'Kindle Paperwhite', 'Levi 501 original jeans', 'Instant Pot Duo 6 quart',
]);
let n = 0;
for (const q of QUERIES) {
  for (const dest of (process.env.DESTS || 'IN').split(',')) {
    n++;
    const t0 = Date.now();
    const r = await route(new Request('http://x/api/compare', { method: 'POST', headers: { authorization: 'Bearer ' + tok, 'x-forwarded-for': '10.0.0.' + n }, body: JSON.stringify({ query: q, dest }) }), env);
    const j = await r.json(); const ms = Date.now() - t0;
    if (j.error) { console.log(`${dest} | ${q} | ERROR ${r.status}: ${j.error}`); continue; }
    if (j.needsVariant) { console.log(`${dest} | ${q} | asks ${j.variantKind} (${j.options.length} options: ${j.options.slice(0, 4).map((o) => o.label).join(', ')}...) | ${ms}ms`); continue; }
    if (j.noMatch) { console.log(`${dest} | ${q} | NO EXACT MATCH | variants ${(j.groups?.variants || []).length} | ${ms}ms`); continue; }
    const w = j.winner;
    console.log(`${dest} | ${q} | new ${j.newCount} | winner ${w ? `${w.offer.retailerName} ${w.landed.currency} ${w.landed.total} ${w.trust.verdict} ${w.offer.directLink ? 'direct' : 'google-page'}` : 'none'} | others ${j.others.length} held ${j.held.length} | alt ${Object.keys(j.alt || {}).join('+') || '-'} | ${ms}ms`);
  }
}
console.log('\nQueries run:', n);
