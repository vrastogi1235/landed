import { landedCost } from './landed.js';
import { scoreTrust } from './trust.js';
import { buildAffiliateLink } from './affiliate.js';
import { applySavings } from './savings.js';
import { finalizeForDest } from './live.js';
import { buildHelp } from './lookup.js';
import { shipCoverage, forwarderNote } from './shipping-coverage.js';
import { assessListing, median, HOLD_BELOW, HIDE_BELOW } from './listing-quality.js';

// Ranking uses landed cost and trust only. Affiliate status is attached afterwards and never sorts anything.
// Before ranking, every listing passes three gates (docs/LISTING-QUALITY.md). Each removed listing is counted in `quality`:
//  1. hidden: look-alike or suspicious link, replica or wrong-item title, implausible price (live listings only).
//  2. out of stock (from the search source's own text): removed.
//  3. delivery: an import from a shop whose verified policy is that it does not deliver to `dest` goes to `forwarderOnly`.
// So winner, others, held and every "cheapest" line below only ever use shown, deliverable, in-stock-or-unknown offers.
export function compareOffers(offers, dest, rates, { env = {}, fxFeePct = 0, savings = [], brand = '' } = {}) {
  const all = offers.map((o) => {
    const landed = landedCost(o, dest, rates, { fxFeePct });
    const imported = o.country !== dest;
    const delivery = imported ? shipCoverage(o, dest) : null;
    const trust = scoreTrust(o, { imported });
    const sv = applySavings(o, dest, rates, savings, { fxFeePct });
    return { offer: o, landed, trust, imported, delivery, quality: assessListing(o, { brand }), savings: sv, afterTotal: sv ? sv.landed.total : landed.total };
  });
  const SAFE = new Set(['brand_official', 'authorised_retailer', 'factory_outlet']);
  const hidden = [], forwarder = [], rows = [];
  let outOfStock = 0;
  for (const r of all) if (r.quality.hide) hidden.push({ ...r, hiddenReason: r.quality.reason, hiddenDetail: r.quality.detail });
  // A price far below what the other sellers charge is more likely a different item, used stock or a scam than a bargain.
  // The median is taken over every listing that passed the shop and title checks, before stock or delivery filters.
  const med = median(all.filter((r) => !r.quality.hide).map((r) => r.landed.total));
  for (const r of all) {
    if (r.quality.hide) continue;
    const o = r.offer, low = med && !SAFE.has(o.sellerType) ? r.landed.total / med : 1;
    if (o.source === 'live' && low < HIDE_BELOW) { hidden.push({ ...r, hiddenReason: 'implausible-price', hiddenDetail: `Priced at ${Math.round(low * 100)}% of the typical price for this model` }); continue; }
    if (o.stock === 'out') { outOfStock++; continue; }
    if (r.imported && r.delivery.value === 'no') { forwarder.push(r); continue; }
    const ships = !r.imported || o.shipsToDest === true || r.delivery.value === 'yes'; // a cheaper offer that cannot be shipped to you is not a candidate
    const pre = o.stock === 'preorder';
    const heldReason = !ships ? `Delivery to you not confirmed: we could not confirm this seller ships to your country.${r.delivery.value === 'partial' ? ' It ships abroad only for some items or sellers.' : ''} You may need a forwarder or to buy in person.`
      : pre ? 'Pre-order or back-order: not in stock to ship now.'
      : low < HOLD_BELOW ? 'Far below the typical price. It may be a different item, used stock or a scam: check it carefully before you buy.'
      : r.quality.unverified ? 'This shop is not in our verified list. Nothing about it looks fake, but check it before you pay (the shop checker shows its age and red flags).'
      : r.trust.capped ? 'Imported: warranty is not confirmed for your country.' : null;
    const unverifiedShop = !!r.quality.unverified; // missing from our table: held and labelled, never the winner or in others
    rows.push({ ...r, eligible: r.trust.verdict === 'trusted' && ships && !pre && !(low < HOLD_BELOW) && !unverifiedShop, deliveryConfirmed: ships, stock: o.stock || 'unknown', heldReason, ...(unverifiedShop ? { unverifiedShop } : {}) });
  }
  const byCost = (a, b) => a.landed.total - b.landed.total;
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
    const { quality, imported, ...rest } = r;
    return { ...rest, link };
  };
  // "Needs a forwarder" lane: never ranked, never a landed total (forwarder and shipping fees are not published numbers we hold).
  // Shown only when it could matter: its price before those fees beats the best direct option, or the owner sets FORWARDER_LANE=1.
  const lane = forwarder.filter((r) => env.FORWARDER_LANE === '1' || !winner || r.landed.total < winner.landed.total).sort(byCost).slice(0, 10)
    .map((r) => ({ offer: r.offer, price: r.offer.price, currency: r.offer.currency, lane: 'forwarder', forwarderUrl: '/ship-to-me.html',
      note: forwarderNote(r.delivery, dest), feesNote: 'Shipping, forwarder fees, import duty and tax are extra and not shown here.',
      delivery: { value: 'no', source: r.delivery.source, checked: r.delivery.checked, policy: r.delivery.note },
      link: buildAffiliateLink(r.offer.url, {}) })); // a plain link: not a buyable option, so never an affiliate link
  const reasons = {};
  for (const h of hidden) reasons[h.hiddenReason] = (reasons[h.hiddenReason] || 0) + 1;
  return {
    currency: rows[0]?.landed.currency || all[0]?.landed.currency || null,
    winner: winner && attach(winner),
    others: eligible.slice(1).map(attach),
    held: held.map(attach),
    cheaperButHeld: winner && cheapest && !cheapest.eligible && cheapest.landed.total < winner.landed.total ? attach(cheapest) : null,
    // Ranking above ignores coupons (uncertain). This only reports where they would change the answer.
    bestWithSavings: bestS && bestS !== winner && bestS.afterTotal < winner.afterTotal ? attach(bestS) : null,
    saving: winner && eligible[1] ? Math.round((eligible[1].landed.total - winner.landed.total) * 100) / 100 : null,
    forwarderOnly: lane,
    hidden: hidden.sort(byCost).map((h) => ({ offer: h.offer, price: h.offer.price, currency: h.offer.currency, hiddenReason: h.hiddenReason, hiddenDetail: h.hiddenDetail, signals: h.quality.signals })),
    quality: { hidden: hidden.length, hiddenReasons: reasons, outOfStock, forwarderOnly: forwarder.length, forwarderShown: lane.length,
      unconfirmedDelivery: rows.filter((r) => !r.deliveryConfirmed).length, unverifiedShops: rows.filter((r) => r.unverifiedShop).length, preorder: rows.filter((r) => r.stock === 'preorder').length },
  };
}

// Signed-out visitors get the single cheapest trusted result. The rest is withheld on the server, not hidden by CSS.
export function limitForAnon(r) {
  return { ...r, others: [], held: [], cheaperButHeld: null, saving: null, bestWithSavings: null, forwarderOnly: [], hidden: [], gated: true,
    locked: { others: r.others.length, held: r.held.length, cheaperHeld: !!r.cheaperButHeld, forwarderOnly: (r.forwarderOnly || []).length } };
}

// When no listing is the exact product, the page must still say what was found. Step 2: the closest models (other storage,
// siblings like S25 Ultra), ranked by landed cost but labelled and never crowned. Step 3: how many listings came back and why
// none matched, with where-to-look links. `found` is the same list `coverage` counts, so the numbers on the page agree.
export function fallbackLadder({ g, parsed, query, offers, wholesale = 0, dest, rates, env = {}, fxFeePct = 0, signedIn = false }) {
  const found = offers.length, name = parsed.display || query, near = [...g.variant, ...g.colour];
  if (near.length) {
    const c = compareOffers(near.map((o, i) => finalizeForDest(o, dest, i)), dest, rates, { env, fxFeePct, brand: parsed.brand });
    const rows = [c.winner, ...c.others, ...c.held].filter(Boolean).slice(0, 20);
    if (rows.length) {
      const labels = [...new Set(near.map((o) => o.variantLabel).filter(Boolean))].slice(0, 4);
      return { closest: { label: 'Closest match, check the model name', count: near.length, found, currency: c.currency, quality: c.quality,
        note: `No listing matched "${query}" exactly. The ${near.length} listing${near.length > 1 ? 's' : ''} below are the nearest we found${labels.length ? ` (${labels.join(', ')})` : ''}. They may be a different model, size or version, so none of them is our pick.`,
        rows: signedIn ? rows : rows.slice(0, 1), locked: signedIn ? 0 : Math.max(0, rows.length - 1) } }; // signed-out visitors get one row, as with the main ranking
    }
  }
  const why = g.why || {}, reasons = { accessory: why['accessory or part'] || 0, otherModel: why['different model'] || 0, implausiblyCheap: g.suspicious || 0, wholesale };
  const parts = [[reasons.accessory, 'accessories or parts'], [reasons.otherModel, 'other models'], [reasons.implausiblyCheap, 'priced implausibly low'], [wholesale, 'wholesale offers that need a minimum order']].filter(([n]) => n).map(([n, w]) => `${n} ${w}`);
  const message = found ? `We found ${found} listing${found > 1 ? 's' : ''} for "${query}", but none could be confirmed as ${name}${parts.length ? `: ${parts.join(', ')}` : ''}. Check the model name, or look in the shops below.`
    : `No shop listings came back for "${query}". Check the spelling or the model name, or look in the shops below.`;
  return { unmatched: { found, reasons, message }, help: buildHelp(query, dest, env) };
}
