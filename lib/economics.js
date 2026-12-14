// Unit-economics helpers. Every input is an assumption you replace with your own numbers.
// Model prices: Anthropic price table, USD per 1M tokens (checked 2026-12-14, claude-haiku-5-5 is for prompts up to 100K tokens).
export const PRICES = { 'claude-haiku-5-5': { in: 0.1, out: 0.5 }, 'claude-sonnet-5-5': { in: 2, out: 10 } };
export const imageTokens = (w, h) => Math.ceil((w * h) / 750); // standard image formula; large images are downscaled first

// Worst case counts the full output cap as spent, because thinking tokens bill as output.
export function photoCost(model, { w = 1024, h = 768, promptTokens = 80, outTokens = 1024 } = {}) {
  const p = PRICES[model];
  if (!p) throw new Error('Unknown model ' + model);
  return ((imageTokens(w, h) + promptTokens) * p.in + outTokens * p.out) / 1e6;
}

export function monthly(a) {
  const fresh = (searches) => searches * (1 - a.cacheHit); // cached results cost no data-API call
  const dataFor = (users, searches) => users * fresh(searches) * a.dataCostPerSearch;
  const photos = a.paidUsers * a.paidSearches * a.photoShare * a.photoCost;
  const data = dataFor(a.freeUsers, a.freeSearches) + dataFor(a.paidUsers, a.paidSearches);
  const revenueSub = a.paidUsers * a.price;
  const fees = revenueSub * a.payFeePct / 100;
  const affiliate = (a.freeUsers * a.freeSearches + a.paidUsers * a.paidSearches) * (a.affiliatePerSearch || 0);
  const cost = a.fixed + data + photos + fees;
  const perPaidMargin = a.price * (1 - a.payFeePct / 100) - dataFor(1, a.paidSearches) - a.paidSearches * a.photoShare * a.photoCost;
  const freeBill = a.fixed + dataFor(a.freeUsers, a.freeSearches);
  return { data, photos, fees, fixed: a.fixed, cost, revenue: revenueSub + affiliate, net: revenueSub + affiliate - cost,
    breakEvenPaidUsers: perPaidMargin > 0 ? Math.ceil((freeBill - affiliate) / perPaidMargin) : Infinity, perPaidMargin };
}
