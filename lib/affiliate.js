// Builds affiliate links from the owner's own IDs (env). Ranking never reads this module.
const AMAZON = { 'amazon.in': 'IN', 'amazon.com': 'US', 'amazon.co.uk': 'GB', 'amazon.de': 'DE', 'amazon.ae': 'AE' };
const ID_OK = /^[A-Za-z0-9_-]{3,40}$/;
const STRIP = ['tag', 'linkCode', 'ref', 'ref_', 'th', 'psc', 'creative', 'creativeASIN', 'ascsubtag'];
export const AMAZON_DISCLOSURE = 'As an Amazon Associate I earn from qualifying purchases.';
export const GENERIC_DISCLOSURE = 'We may earn a commission if you buy through this link. It costs you nothing extra and never changes the ranking.';

const host = (u) => u.hostname.replace(/^www\./, '').toLowerCase();

export function buildAffiliateLink(raw, env = {}) {
  let u;
  try { u = new URL(raw); } catch { return { ok: false, error: 'Not a valid URL' }; }
  if (!/^https?:$/.test(u.protocol)) return { ok: false, error: 'Only http and https links are supported' };
  const h = host(u);
  const plain = (reason, network = null) => ({ ok: true, affiliate: false, network, url: u.toString(), reason, disclosure: null });

  const cc = AMAZON[h];
  if (cc) {
    const tag = env['AMAZON_TAG_' + cc];
    if (!tag) return plain(`No Amazon Associates tag set for ${h} (AMAZON_TAG_${cc}). Each marketplace needs its own tag.`, 'amazon');
    if (!ID_OK.test(tag)) return plain(`AMAZON_TAG_${cc} has an invalid format`, 'amazon');
    const asin = u.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i)?.[1];
    const out = new URL(asin ? `https://www.${h}/dp/${asin.toUpperCase()}` : `https://www.${h}${u.pathname}`);
    if (!asin) u.searchParams.forEach((v, k) => { if (!STRIP.includes(k)) out.searchParams.set(k, v); });
    out.searchParams.set('tag', tag);
    return { ok: true, affiliate: true, network: 'amazon', url: out.toString(), reason: 'Amazon Associates tag added', disclosure: AMAZON_DISCLOSURE };
  }
  if ((h === 'flipkart.com' || h === 'dl.flipkart.com') && env.FLIPKART_AFFID) { // without its own ID, Flipkart falls through to the default network
    const id = env.FLIPKART_AFFID;
    if (!ID_OK.test(id)) return plain('FLIPKART_AFFID has an invalid format', 'flipkart');
    u.searchParams.set('affid', id); // confirm the param name against your Flipkart affiliate dashboard
    return { ok: true, affiliate: true, network: 'flipkart', url: u.toString(), reason: 'Flipkart affiliate ID added', disclosure: GENERIC_DISCLOSURE };
  }
  let templates = {};
  try { templates = JSON.parse(env.AFFILIATE_TEMPLATES || '{}'); } catch { /* bad JSON means no templates */ }
  const t = templates[h];
  if (typeof t === 'string' && t.startsWith('https://')) {
    return { ok: true, affiliate: true, network: 'custom', url: t.replaceAll('{encoded}', encodeURIComponent(u.toString())).replaceAll('{url}', u.toString()), reason: 'Custom template for ' + h, disclosure: GENERIC_DISCLOSURE };
  }
  // One catch-all network (for example a link-monetisation service you have joined) covers every other shop.
  // Never wrapped: Google's own pages (they are not a merchant), and anything that is not https.
  const def = env.AFFILIATE_DEFAULT_TEMPLATE;
  if (typeof def === 'string' && /^https:\/\//.test(def) && /\{(encoded|url)\}/.test(def) && !/(^|\.)google\./.test(h) && u.protocol === 'https:') {
    return { ok: true, affiliate: true, network: 'default', url: def.replaceAll('{encoded}', encodeURIComponent(u.toString())).replaceAll('{url}', u.toString()), reason: 'Default affiliate network', disclosure: GENERIC_DISCLOSURE };
  }
  return plain(`No affiliate programme configured for ${h}. Plain link, no commission.`);
}
