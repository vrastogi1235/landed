// Reads the product out of the URL text only. We never fetch the retailer page.
export function parseProductLink(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.replace(/^www\./, '');
  const segs = u.pathname.split('/').filter(Boolean);
  const asin = u.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i)?.[1];
  const slugOf = (s) => decodeURIComponent(s).replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim();
  let guess = '';
  if (asin) { const first = segs[0]; guess = first && first !== 'dp' && first !== 'gp' ? slugOf(first) : ''; }
  else if (/flipkart\.com$/.test(host)) guess = slugOf(segs[0] || '');
  else guess = slugOf(segs.filter((s) => !/^\d+$/.test(s) && !/^(p|dp|product|products|item|itm\w*)$/i.test(s)).pop() || '').replace(/\.\w{2,5}$/, '');
  return { host, retailerId: asin?.toUpperCase() || u.searchParams.get('pid') || null, nameGuess: guess, note: 'Guessed from the URL text only. We did not open the page. Check the name.' };
}
