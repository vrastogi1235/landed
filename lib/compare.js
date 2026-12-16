import { landedCost } from './landed.js';
import { scoreTrust } from './trust.js';
import { buildAffiliateLink } from './affiliate.js';
import { applySavings } from './savings.js';
import { finalizeForDest } from './live.js';
import { buildHelp } from './lookup.js';

// Ranking uses landed cost and trust only. Affiliate status is attached afterwards and never sorts anything.
export function compareOffers(offers, dest, rates, { env = {}, fxFeePct = 0, savings = [] } = {}) {
  const rows = offers.map((o) => {
    const landed = landedCost(o, dest, rates, { fxFeePct });
    const imported = o.country !== dest;
    const trust = scoreTrust(o, { imported });
    const ships = !imported || o.shipsToDest === true; // a cheaper offer that cannot be shipped to you is not a candidate
    const sv = applySavings(o, dest, rates, savings, { fxFeePct });
    return { offer: o, landed, trust, eligible: trust.verdict === 'trusted' && ships, heldReason: !ships ? 'We could not confirm this seller ships to your country. You may need a forwarder or to buy in person.' : trust.capped ? 'Imported: warranty is not confirmed for your country.' : null, savings: sv, afterTotal: sv ? sv.landed.total : landed.total };
  });
  const byCost = (a, b) => a.landed.total - b.landed.total;
  // A price far below what the other sellers charge is more likely a different item, used stock or a scam than a bargain.
  // Established sellers keep their sale prices; marketplace, resale and unknown sellers cannot be crowned on a price that low.
  const totals = rows.map((r) => r.landed.total).sort((a, b) => a - b), med = totals.length >= 5 ? (totals.length % 2 ? totals[totals.length >> 1] : (totals[totals.length / 2 - 1] + totals[totals.length / 2]) / 2) : null;
  const SAFE = new Set(['brand_official', 'authorised_retailer', 'factory_outlet']);
  for (const r of rows) if (med && r.landed.total < 0.6 * med && !SAFE.has(r.offer.sellerType)) { r.eligible = false; r.heldReason = r.heldReason || 'Far below the typical price. It may be a different item, used stock or a scam: check it carefully before you buy.'; }
  const eligible = rows.filter((r) => r.eligible).sort(byCost);
  const held = rows.filter((r) => !r.eligible).sort(byCost);
  const minBy = (list, f) => list.reduce((m, r) => (m && f(m) <= f(r) ? m : r), null); // one pass, no extra sort (300+ offers stay fast)
  const cheapest = minBy(rows, (r) => r.landed.total);
  const winner = eligible[0] || null;
  const bestS = minBy(eligible, (r) => r.afterTotal);
  // Prices that come from a search API must not sit next to an Amazon Associates tag until the Product Advertising API is connected.
  const noAmazonTags = Object.fromEntries(Object.entries(env).filter(([k]) => !/^AMAZON_TAG_/.test(k)));
  const attach = (r) => {
    const live = r.offer.source === 'live';
    const tagLive = env.AMAZON_TAG_ON_LIVE === '1'; // the owner's informed choice: see docs/AFFILIATE-SETUP.md
    const link = buildAffiliateLink(r.offer.url, live && !tagLive ? noAmazonTags : env);
    if (live && !tagLive && link.network === 'amazon') link.reason = 'Amazon prices from a search API are shown without an Associates tag until the Product Advertising API is connected.';
    return { ...r, link };
  };
  return {
    currency: rows[0]?.landed.currency || null,
    winner: winner && attach(winner),
    others: eligible.slice(1).map(attach),
    held: held.map(attach),
    cheaperButHeld: winner && cheapest && !cheapest.eligible && cheapest.landed.total < winner.landed.total ? attach(cheapest) : null,
    // Ranking above ignores coupons (uncertain). This only reports where they would change the answer.
    bestWithSavings: bestS && bestS !== winner && bestS.afterTotal < winner.afterTotal ? attach(bestS) : null,
    saving: winner && eligible[1] ? Math.round((eligible[1].landed.total - winner.landed.total) * 100) / 100 : null,
  };
}

// Signed-out visitors get the single cheapest trusted result. The rest is withheld on the server, not hidden by CSS.
export function limitForAnon(r) {
  return { ...r, others: [], held: [], cheaperButHeld: null, saving: null, bestWithSavings: null, gated: true,
    locked: { others: r.others.length, held: r.held.length, cheaperHeld: !!r.cheaperButHeld } };
}

// When no listing is the exact product, the page must still say what was found. Step 2: the closest models (other storage,
// siblings like S25 Ultra), ranked by landed cost but labelled and never crowned. Step 3: how many listings came back and why
// none matched, with where-to-look links. `found` is the same list `coverage` counts, so the numbers on the page agree.
export function fallbackLadder({ g, parsed, query, offers, wholesale = 0, dest, rates, env = {}, fxFeePct = 0, signedIn = false }) {
  const found = offers.length, name = parsed.display || query, near = [...g.variant, ...g.colour];
  if (near.length) {
    const c = compareOffers(near.map((o, i) => finalizeForDest(o, dest, i)), dest, rates, { env, fxFeePct });
    const rows = [c.winner, ...c.others, ...c.held].filter(Boolean).slice(0, 20);
    const labels = [...new Set(near.map((o) => o.variantLabel).filter(Boolean))].slice(0, 4);
    return { closest: { label: 'Closest match, check the model name', count: near.length, found, currency: c.currency,
      note: `No listing matched "${query}" exactly. The ${near.length} listing${near.length > 1 ? 's' : ''} below are the nearest we found${labels.length ? ` (${labels.join(', ')})` : ''}. They may be a different model, size or version, so none of them is our pick.`,
      rows: signedIn ? rows : rows.slice(0, 1), locked: signedIn ? 0 : Math.max(0, rows.length - 1) } }; // signed-out visitors get one row, as with the main ranking
  }
  const why = g.why || {}, reasons = { accessory: why['accessory or part'] || 0, otherModel: why['different model'] || 0, implausiblyCheap: g.suspicious || 0, wholesale };
  const parts = [[reasons.accessory, 'accessories or parts'], [reasons.otherModel, 'other models'], [reasons.implausiblyCheap, 'priced implausibly low'], [wholesale, 'wholesale offers that need a minimum order']].filter(([n]) => n).map(([n, w]) => `${n} ${w}`);
  const message = found ? `We found ${found} listing${found > 1 ? 's' : ''} for "${query}", but none could be confirmed as ${name}${parts.length ? `: ${parts.join(', ')}` : ''}. Check the model name, or look in the shops below.`
    : `No shop listings came back for "${query}". Check the spelling or the model name, or look in the shops below.`;
  return { unmatched: { found, reasons, message }, help: buildHelp(query, dest, env) };
}
