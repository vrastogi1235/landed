// DEV TOOL ONLY. A fake search API with made-up fixture data so the page can be exercised locally. Never deployed, never real prices.
// node scripts/mock-serpapi.mjs  then run the app with SERPAPI_BASE=http://localhost:4100 SERPAPI_KEY=x SOURCE_MODE=live LIVE_ALLOW_MEMORY=1
import { createServer } from 'node:http';
const IN = [['Samsung Galaxy S25 5G (Navy, 12GB, 256GB Storage)', 72999, 'Amazon.in'], ['SAMSUNG Galaxy S25 256GB Navy', 74500, 'Croma'], ['Samsung Galaxy S25 Ultra 256GB', 119999, 'Amazon.in'], ['Samsung Galaxy S25 512GB Navy', 84999, 'Samsung'], ['Back Cover for Samsung Galaxy S25 256GB', 399, 'Amazon.in'], ['Samsung Galaxy S25 256GB Silver', 71999, 'Flipkart'], ['Samsung Galaxy S25 256GB', 52000, 'Cashify'], ['Samsung Galaxy S25 256GB Renewed', 55000, 'Amazon.in'], ['Samsung Galaxy S25 256GB pre-owned', 48000, 'Random Phones']];
const US = [['Samsung Galaxy S25 256GB Navy', 799.99, 'Best Buy'], ['Samsung Galaxy S25 256GB Navy', 779, 'Amazon.com'], ['Samsung Galaxy S25 128GB Navy', 699, 'Amazon.com']];
const GB = [['Samsung Galaxy S25 256GB Navy', 699, 'Currys']];
const DATA = { in: IN, us: US, uk: GB, ae: null };
createServer((req, res) => {
  const gl = new URL(req.url, 'http://x').searchParams.get('gl');
  if (DATA[gl] === null) { res.writeHead(429); return res.end('{}'); }
  const items = (DATA[gl] || []).map(([title, p, source]) => ({ title, extracted_price: p, price: String(p), source, link: `https://example.test/${encodeURIComponent(source)}/${encodeURIComponent(title)}` }));
  res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ shopping_results: items }));
}).listen(4100, () => console.log('mock search API on :4100'));
