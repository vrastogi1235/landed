// DEV TOOL ONLY. A fake search API with MADE-UP fixture data so the page can be exercised locally. Never deployed, never real prices.
// node scripts/mock-serpapi.mjs  then run the app with SERPAPI_BASE=http://localhost:4100 SERPAPI_KEY=x SOURCE_MODE=live LIVE_ALLOW_MEMORY=1
// MOCK_DELAY=4000 makes every answer slow, to look at the loading state. Gulf market (ae) always fails, to look at the coverage note.
import { createServer } from 'node:http';
import { S25 } from '../test/fixtures/serp-listings.js'; // MOCK_SET=s25: noisy real-style titles, siblings and accessories (see test/matching-matrix.test.js)
const DELAY = Number(process.env.MOCK_DELAY) || 0;
// [title, price, shop]. Every price and shop below is a fixture, not a real listing.
const IN = [['Samsung Galaxy S25 5G (Navy, 12GB, 256GB Storage)', 72999, 'Amazon.in'], ['SAMSUNG Galaxy S25 256GB Navy', 74500, 'Croma'], ['Samsung Galaxy S25 Ultra 256GB', 119999, 'Amazon.in'], ['Samsung Galaxy S25 512GB Navy', 84999, 'Samsung'], ['Back Cover for Samsung Galaxy S25 256GB', 399, 'Amazon.in'], ['Samsung Galaxy S25 256GB Silver', 71999, 'Flipkart'], ['Samsung Galaxy S25 256GB', 52000, 'Cashify'], ['Samsung Galaxy S25 256GB Renewed', 55000, 'Amazon.in'], ['Samsung Galaxy S25 256GB pre-owned', 48000, 'Random Phones']];
const US = [['Samsung Galaxy S25 256GB Navy', 799.99, 'Best Buy'], ['Samsung Galaxy S25 256GB Navy', 779, 'Amazon.com'], ['Samsung Galaxy S25 128GB Navy', 699, 'Amazon.com']];
const GB = [['Samsung Galaxy S25 256GB Navy', 699, 'Currys']];
// Extra made-up shops so a result page has 50+ offers, a mix of new, refurbished and used.
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const SHOPS = { in: ['Vijay Sales', 'Reliance Digital', 'Tata Cliq', 'Poorvika', 'Sangeetha Mobiles', 'Aditya Mobiles (fixture)', 'Mobile Hub 24 (fixture)', 'Gadget Galaxy (fixture)', 'PhoneBazaar (fixture)', 'Deal Depot (fixture)', 'Shree Electronics (fixture)', 'QuickCell Store (fixture)'],
  us: ['Walmart', 'Target', 'B&H Photo', 'Newegg', 'Samsung', 'eBay', 'Mock Wireless (fixture)', 'Swift Phones (fixture)', 'CellDirect (fixture)', 'Phone Pit Stop (fixture)', 'Bargain Bytes (fixture)'],
  uk: ['Argos', 'Very', 'John Lewis', 'Amazon.co.uk', 'Carphone Mock (fixture)', 'Pocket Tech UK (fixture)', 'Handset Hut (fixture)', 'London Mobiles (fixture)'] };
const CONDS = ['', '', '', '', ' Renewed', ' pre-owned', ' Refurbished', ' (Open box)'];
const BASE = { in: [58000, 80000], us: [600, 860], uk: [540, 760] };
for (const m of ['in', 'us', 'uk']) for (const shop of SHOPS[m]) for (let k = 0; k < (m === 'in' ? 2 : 2); k++) {
  const [lo, hi] = BASE[m], c = CONDS[Math.floor(rnd() * CONDS.length)], price = Math.round(lo + rnd() * (hi - lo)) * (c ? 0.78 : 1);
  ({ in: IN, us: US, uk: GB })[m].push([`Samsung Galaxy S25 256GB ${['Navy', 'Silver', 'Icy Blue', 'Mint'][k + (shop.length % 2)]}${c}`, Math.round(price * 100) / 100, shop]);
}
const DATA = process.env.MOCK_SET === 's25' ? S25 : { in: IN, us: US, uk: GB, ae: null };
createServer((req, res) => {
  const gl = new URL(req.url, 'http://x').searchParams.get('gl');
  setTimeout(() => {
    if (DATA[gl] === null) { res.writeHead(429); return res.end('{}'); }
    const items = (DATA[gl] || []).map(([title, p, source]) => ({ title, extracted_price: p, price: String(p), source, link: `https://example.test/${encodeURIComponent(source)}/${encodeURIComponent(title)}` }));
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ shopping_results: items }));
  }, DELAY);
}).listen(4100, () => console.log('mock search API on :4100'));
