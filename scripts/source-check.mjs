// node scripts/source-check.mjs "Samsung Galaxy S25 256GB" [IN]
// Runs ONE real live search with your key and prints what came back, grouped the way the site groups it.
// Use it the first time you add SERPAPI_KEY: it is the only way the adapter gets verified against the real API.
import { parseProduct, groupListings, summariseVariants } from '../lib/product.js';
import { searchSerp, buildQuery, marketsFor } from '../lib/live.js';
try { process.loadEnvFile('.env'); } catch { /* use real environment */ }
if (!process.env.SERPAPI_KEY) { console.error('Set SERPAPI_KEY first (see docs/DATA-SOURCES.md).'); process.exit(1); }
const q = process.argv[2] || 'Samsung Galaxy S25 256GB', dest = (process.argv[3] || 'IN').toUpperCase();
const p = parseProduct(q), markets = marketsFor(process.env);
console.log(`Product: ${JSON.stringify({ brand: p.brand, core: p.core, variants: p.variants, storageGB: p.storageGB, colours: p.colours })}`);
console.log(`Query sent: "${buildQuery(p)}" to ${markets.length} markets (${markets.length} paid searches)\n`);
const r = await searchSerp(buildQuery(p), markets, process.env, fetch, () => new Date().toISOString(), p.brand);
for (const c of r.coverage) console.log(`  ${c.name}: ${c.ok ? c.count + ' listings' : 'FAILED, ' + c.error}`);
const g = groupListings(p, r.listings);
console.log(`\nExact: ${g.exact.length} | other versions: ${g.variant.length} | other colours: ${g.colour.length} | used: ${g.used.length} | ignored: ${g.rejected + g.suspicious}`);
for (const l of g.exact.slice(0, 8)) console.log(`  ${l.country} ${l.price} ${l.currency}  ${l.retailerName}  [${l.sellerType || 'seller unknown'}]  ${l.directLink ? 'direct link' : 'via Google Shopping'}  ${l.title.slice(0, 60)}`);
console.log('\nOther versions:', summariseVariants(g.variant).map((v) => `${v.label} (${v.count})`).join(', ') || 'none');
console.log('\nIf anything above looks wrong (missing prices, wrong shops, no links), the response shape differs from what lib/live.js expects: send me this output.');
