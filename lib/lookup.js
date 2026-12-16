// "Where to look" help for when Landed has no live price source. These are plain search links that open the OTHER site's own
// search page. Landed has not checked prices there, and says so. Nothing is scraped. Links to shops carry the owner's affiliate
// ID when one is configured (lib/affiliate.js); Google's own pages cannot.
import { parseProduct } from './product.js';
import { detectCategory, SPECIALISTS } from './specialists.js';
import { buildAffiliateLink } from './affiliate.js';

const enc = encodeURIComponent;
const GENERAL = {
  IN: [['Amazon India', (q) => `https://www.amazon.in/s?k=${enc(q)}`], ['Flipkart', (q) => `https://www.flipkart.com/search?q=${enc(q)}`]],
  US: [['Amazon US', (q) => `https://www.amazon.com/s?k=${enc(q)}`], ['eBay US', (q) => `https://www.ebay.com/sch/i.html?_nkw=${enc(q)}`]],
  GB: [['Amazon UK', (q) => `https://www.amazon.co.uk/s?k=${enc(q)}`], ['eBay UK', (q) => `https://www.ebay.co.uk/sch/i.html?_nkw=${enc(q)}`]],
  AE: [['Amazon UAE', (q) => `https://www.amazon.ae/s?k=${enc(q)}`], ['Noon', (q) => `https://www.noon.com/uae-en/search/?q=${enc(q)}`]],
  DE: [['Amazon Germany', (q) => `https://www.amazon.de/s?k=${enc(q)}`], ['eBay Germany', (q) => `https://www.ebay.de/sch/i.html?_nkw=${enc(q)}`]],
};
const COUNTRY = { IN: 'India', US: 'United States', GB: 'United Kingdom', AE: 'UAE', DE: 'Germany' };

export function buildHelp(query, dest, env = {}) {
  const q = String(query || '').trim().slice(0, 200);
  const p = parseProduct(q), category = detectCategory(q, p.category);
  const google = (extra = '') => `https://www.google.com/search?${new URLSearchParams({ q: `${q} ${extra}`.trim() })}`;
  const sections = [];
  sections.push({ title: 'Compare prices across shops', note: 'Google Shopping lists many stores at once.', links: [{ name: 'Google Shopping', url: `https://www.google.com/search?tbm=shop&q=${enc(q)}` }] });
  const markets = [dest, ...Object.keys(GENERAL).filter((m) => m !== dest)].filter((m) => GENERAL[m]);
  for (const m of markets) sections.push({ title: m === dest ? `Marketplaces in ${COUNTRY[m]} (your country)` : `Marketplaces in ${COUNTRY[m]} (you may pay import duty and shipping)`, links: GENERAL[m].map(([name, f]) => ({ name, url: f(q) })), abroad: m !== dest });
  const sp = SPECIALISTS.filter((s) => s.domain && s.categories.includes(category) && s.countries.some((c) => Object.keys(GENERAL).includes(c)));
  if (sp.length) sections.push({ title: `Specialist sellers for ${category}`, note: 'Each opens a Google search limited to that seller. Landed has not checked their prices, condition or authenticity.', links: sp.map((s) => ({ name: s.name, url: google(`site:${s.domain}`), kind: s.kind })) });
  for (const s of sections) s.links = s.links.map((l) => { const a = buildAffiliateLink(l.url, env); return a.ok ? { ...l, url: a.url, affiliate: a.affiliate, disclosure: a.disclosure } : l; });
  return { query: q, category, attrs: { display: p.display, brand: p.brand, storageGB: p.storageGB, colours: p.colours, variants: p.variants }, sections,
    note: 'These links open other sites. Landed has not checked prices on them. When you find one, add it below and Landed works out the full landed cost and the trust checklist.' };
}
