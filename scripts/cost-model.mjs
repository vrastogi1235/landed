// node scripts/cost-model.mjs  -> prints scenarios. Edit BASE to your real quotes.
import { monthly, photoCost, imageTokens } from '../lib/economics.js';
const usd = (n) => (n < 0 ? '-' : '') + '$' + Math.abs(n).toFixed(2);

console.log('PHOTO SEARCH (one 1024x768 image, ' + imageTokens(1024, 768) + ' image tokens)');
for (const m of ['claude-haiku-5-5', 'claude-sonnet-5-5']) console.log(`  ${m}: worst case $${photoCost(m).toFixed(4)}  ->  ${usd(photoCost(m) * 1000)} per 1,000 photos`);

// ILLUSTRATIVE assumptions. None of these are measured. Replace with your vendor quote and real traffic.
const BASE = { price: 5.99, payFeePct: 5, fixed: 45, dataCostPerSearch: 0.015, cacheHit: 0.5, photoShare: 0.1, photoCost: photoCost('claude-haiku-5-5'), freeSearches: 4, paidSearches: 120, affiliatePerSearch: 0 };
console.log('\nASSUMPTIONS', JSON.stringify({ ...BASE, photoCost: +BASE.photoCost.toFixed(5) }));
console.log('\nfree users | paid users | monthly cost | revenue | net      | paid users needed to break even');
for (const [freeUsers, paidUsers] of [[200, 5], [1000, 20], [1000, 50], [5000, 100], [5000, 400]]) {
  const r = monthly({ ...BASE, freeUsers, paidUsers });
  console.log(`${String(freeUsers).padStart(10)} | ${String(paidUsers).padStart(10)} | ${usd(r.cost).padStart(12)} | ${usd(r.revenue).padStart(7)} | ${usd(r.net).padStart(8)} | ${r.breakEvenPaidUsers}`);
}
console.log('\nUNLIMITED PAID USER who runs 600 searches a month, 25% cache hits:');
const heavy = monthly({ ...BASE, freeUsers: 0, paidUsers: 1, paidSearches: 600, cacheHit: 0.25, fixed: 0 });
console.log(`  cost ${usd(heavy.data + heavy.photos + heavy.fees)} vs ${usd(BASE.price)} paid -> margin ${usd(heavy.net)}`);

console.log('\nLIVE ENGINE: about 4 paid searches per fresh comparison (one per country), cached 15 minutes. Illustrative price per search, check your plan:');
for (const perCall of [0.015, 0.025]) {
  const per = 4 * perCall;
  console.log(`  at $${perCall.toFixed(3)} per search: ${usd(per)} per fresh comparison | Day pass (10) worst case ${usd(10 * per)} vs $1.99 | Weekly pass (70) worst case ${usd(70 * per)} vs $4.99, with half served from cache ${usd(35 * per)}`);
}
