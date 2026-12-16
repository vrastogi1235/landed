// Trust is a checklist, not a vibe. Every criterion is visible. Unknown stays unknown and is never scored as good.
const CRITERIA = [
  { id: 'seller', label: 'Seller type', weight: 30 },
  { id: 'returns', label: 'Return policy', weight: 20 },
  { id: 'warranty', label: 'Warranty valid in your country', weight: 20 },
  { id: 'protection', label: 'Marketplace buyer protection', weight: 15 },
  { id: 'rating', label: 'Seller rating (as supplied by the source)', weight: 10 },
  { id: 'https', label: 'Secure (https) page', weight: 5 },
];
const SELLER = {
  brand_official: [1, 'Sold by the brand itself'],
  factory_outlet: [0.9, 'Brand factory outlet'],
  authorised_retailer: [1, 'Authorised retailer'],
  marketplace_first_party: [0.9, 'Marketplace operator sells it directly'],
  resale_platform: [0.7, 'Resale or refurbished platform. Its grading and authenticity claims are its own'],
  marketplace_unverified: [0.75, 'Major marketplace listing. The seller behind it is not verified'],
  marketplace_third_party: [0.5, 'Third-party seller on a marketplace'],
  gray_market: [0, 'Gray market or unauthorised reseller'],
};

export function scoreTrust(offer, ctx = {}) {
  const out = {};
  const sel = SELLER[offer.sellerType];
  out.seller = sel ? [sel[0], sel[0] >= 0.9 ? 'pass' : sel[0] >= 0.5 ? 'warn' : 'fail', sel[1] + (offer.sellerInferred ? ' (inferred from the shop name)' : '')] : [null, 'unknown', 'Seller type not stated. We cannot verify who is selling.'];
  const d = offer.returnDays;
  out.returns = d == null ? [null, 'unknown', 'Return policy not stated']
    : d >= 30 ? [1, 'pass', `${d}-day returns`] : d >= 14 ? [0.7, 'warn', `${d}-day returns`] : d > 0 ? [0.4, 'warn', `Only ${d}-day returns`] : [0, 'fail', 'No returns'];
  const w = offer.warrantyValidInDest;
  out.warranty = w == null ? [null, 'unknown', ctx.imported ? 'Warranty is not confirmed for your country. Imported phones and electronics are often not covered locally.' : 'Warranty region not stated. Check the brand before buying.']
    : w ? [1, 'pass', 'Warranty is valid in your country' + (offer.warrantyInferred ? ' (inferred: bought locally)' : '')] : [0, 'fail', 'Warranty is not valid in your country'];
  const p = offer.buyerProtection;
  out.protection = p == null ? [null, 'unknown', 'Buyer protection not stated'] : p ? [1, 'pass', 'Buyer protection applies' + (offer.protectionInferred ? ' (inferred from the marketplace, check its current terms)' : '')] : [0.3, 'warn', 'No marketplace buyer protection'];
  const r = offer.rating;
  out.rating = !r ? [null, 'unknown', 'No rating supplied']
    : r.value >= 4.3 && r.count >= 50 ? [1, 'pass', `${r.value}/5 from ${r.count} ratings (per source)`]
    : r.value >= 4 && r.count >= 20 ? [0.6, 'warn', `${r.value}/5 from ${r.count} ratings (per source)`]
    : [0.2, 'warn', `${r.value}/5 from ${r.count} ratings: thin or low`];
  const https = /^https:\/\//i.test(offer.url);
  out.https = [https ? 1 : 0, https ? 'pass' : 'fail', https ? 'Page uses https' : 'Page is not https'];

  let known = 0, got = 0;
  const reasons = CRITERIA.map((c) => {
    const [s, status, detail] = out[c.id];
    if (s != null) { known += c.weight; got += c.weight * s; }
    return { id: c.id, label: c.label, weight: c.weight, status, detail };
  });
  const total = CRITERIA.reduce((s, c) => s + c.weight, 0);
  const score = known ? Math.round((got / known) * 100) : 0;
  const coverage = Math.round((known / total) * 100);
  const hardFail = offer.sellerType === 'gray_market' || !https;
  let verdict = hardFail ? 'avoid' : coverage < 50 ? 'unverified' : score >= 75 ? 'trusted' : score >= 55 ? 'caution' : 'avoid';
  // An import whose warranty we cannot confirm is never called trusted, however good the seller looks.
  const capped = ctx.imported && offer.warrantyValidInDest == null && verdict === 'trusted';
  if (capped) verdict = 'caution';
  return { score, coverage, verdict, reasons, capped };
}
