// Reads the product out of the URL text only. We never fetch the retailer page (and never follow short links).
const SHORT = /^(amzn\.(to|in|eu|asia)|a\.co|fkrt\.it|dl\.flipkart\.com|bit\.ly|tinyurl\.com|ebay\.us|s\.click\.aliexpress\.com|a\.aliexpress\.com|myntr\.it|ajiio\.in|t\.co)$/i;
const STOP = /^(dp|gp|d|aw|product|products|prod|item|items|itm\w*|p|pd|prd|ip|site|buy|shop|store|all|collections?|catalog|category|c|t|s|dl|index|search|details?|ref=.*|-)$/i;
const LOCALE = /^([a-z]{2}[-_][a-z]{2}|en|in|us|uk|gb|ae|de|fr|es|it|au|ca|sg|jp|nl|ie)$/i;
const SEARCH_PARAMS = ['k', 'q', 'query', 'search_query', '_nkw', 'searchTerm', 'text', 'keyword'];
const NO_NAME = 'Cannot tell the product from this link: it has no product name in it, only an item number. We do not open pages, so type the product name instead.';

const dec = (x) => { try { return decodeURIComponent(x.replace(/\+/g, ' ')); } catch { return x; } };
// "sony-wh1000xm5-wireless-headphones-black-10237385.html" -> "sony wh1000xm5 wireless headphones black"
const clean = (seg) => dec(seg).normalize('NFKC').replace(/\.(html?|aspx|php|p)$/i, '').replace(/[-_]\d{5,}$/, '').replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim();
// A slug names a product when it has at least two parts, one of them a word, and does not start with a long id.
const slugLike = (s) => { const w = s.split(' '); return w.length >= 2 && w.some((x) => /^\p{L}{2,}$/u.test(x)) && !/^\d{5,}/.test(w[0]); };

export function parseProductLink(raw) {
  let s = String(raw || '').trim(), u;
  if (/^[\w-]+(\.[\w-]+)+\//.test(s)) s = 'https://' + s; // pasted without "https://"
  try { u = new URL(s); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.replace(/^(www|m)\./, '').toLowerCase();
  const url = u.origin + u.pathname; // tracking parameters (utm_*, ref, tag, affid ...) are dropped
  const segs = u.pathname.split('/').filter(Boolean);
  const out = (nameGuess, retailerId, note) => ({ host, retailerId: retailerId || null, nameGuess, url, note: note || (nameGuess ? 'Guessed from the URL text only. We did not open the page. Check the name.' : NO_NAME) });
  if (SHORT.test(host)) return out('', null, 'This is a short link. We do not open links, so we cannot see which product it points to. Paste the full product link or type the name.');

  let id = u.searchParams.get('pid') || u.searchParams.get('skuId') || null, slug = '';
  if (/(^|\.)amazon\./.test(host)) {
    id = u.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d|exec\/obidos\/asin|d)\/([A-Z0-9]{10})(?:[/?]|$)/i)?.[1]?.toUpperCase() || id;
    const at = segs.findIndex((x) => /^(dp|gp|d)$/i.test(x));
    slug = at > 0 ? clean(segs[at - 1]) : '';
  } else if (/flipkart\.com$/.test(host)) {
    id ||= segs.find((x) => /^itm/i.test(x)) || null;
    slug = segs[1] && /^p$/i.test(segs[1]) ? clean(segs[0]) : '';
  } else if (/aliexpress\./.test(host)) {
    id = u.pathname.match(/\/item\/(\d+)\.html/)?.[1] || id; // AliExpress item links carry only a number
  } else {
    id ||= u.pathname.match(/\/itm\/(?:[^/]+\/)?(\d{6,})/)?.[1] // eBay
      || segs.map((x) => x.match(/^(\d{5,})(?:\.p|_\w+)?$/)?.[1] || x.match(/[-_](\d{6,})(?:\.html?)?$/)?.[1]).filter(Boolean).pop() || null;
    const cands = segs.filter((x, i) => !STOP.test(x) && !(i < 2 && LOCALE.test(x))).map(clean).filter(slugLike);
    slug = cands.pop() || '';
    // apple.com/.../iphone-16-pro/6.3-inch-display-256gb: a last segment of specs only belongs to the model segment before it
    if (/^\d/.test(slug) && cands.length) slug = cands.pop() + ' ' + slug;
  }
  if (slug && slugLike(slug)) return out(slug, id);
  // A search-results link: the search words are the best name we have.
  for (const k of SEARCH_PARAMS) { const q = u.searchParams.get(k); if (q && q.trim().length >= 3) return out(q.trim().replace(/\s+/g, ' '), id, 'Read from the search words in the link, not a product page. Check the name.'); }
  return out('', id);
}
