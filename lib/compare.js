import { landedCost } from './landed.js';
import { scoreTrust } from './trust.js';
import { buildAffiliateLink } from './affiliate.js';
import { applySavings } from './savings.js';

// Ranking uses landed cost and trust only. Affiliate status is attached afterwards and never sorts anything.
export function compareOffers(offers, dest, rates, { env = {}, fxFeePct = 0, savings = [] } = {}) {
  const rows = offers.map((o) => {
    const landed = landedCost(o, dest, rates, { fxFeePct });
    const trust = scoreTrust(o);
    const sv = applySavings(o, dest, rates, savings, { fxFeePct });
    return { offer: o, landed, trust, eligible: trust.verdict === 'trusted', savings: sv, afterTotal: sv ? sv.landed.total : landed.total };
  });
  const byCost = (a, b) => a.landed.total - b.landed.total;
  const eligible = rows.filter((r) => r.eligible).sort(byCost);
  const held = rows.filter((r) => !r.eligible).sort(byCost);
  const cheapest = [...rows].sort(byCost)[0] || null;
  const winner = eligible[0] || null;
  const bestS = [...eligible].sort((a, b) => a.afterTotal - b.afterTotal)[0];
  const attach = (r) => ({ ...r, link: buildAffiliateLink(r.offer.url, env) });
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
