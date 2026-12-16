// Pure helpers for the results list: no DOM, so Node can test them. Never changes a price, rank or verdict from the server,
// it only decides what to show and in what order.
export const EXPANDED = 6; // the winner and the next 5 ranked offers show as full receipts
export const PAGE = 20; // "Show 20 more"
export const DEFAULT_VIEW = { sort: 'price', conds: [], countries: [], trustedOnly: false };

// One word for each kind of offer. The label for the page lives in app.js.
export function statusOf(row, trusted, dest) {
  if (trusted) return 'trusted';
  const o = row.offer || {};
  if (o.country && o.country !== dest && o.shipsToDest !== true) return 'noship'; // an import we cannot confirm will ship to the user
  const v = row.trust?.verdict;
  if (v === 'unverified') return 'unverified';
  if (v === 'caution') return 'caution';
  return 'held';
}

// Sections stay separate: refurbished and used stock is never ranked in with new units.
export function sectionsOf(j) {
  const mk = (cond, rows, trusted, first) => rows.filter(Boolean).map((row, i) => ({ row, cond, trusted, winner: !!first && i === 0, status: statusOf(row, trusted, j.dest) }));
  const out = [], main = [...mk('new', [j.winner], true, true), ...mk('new', j.others || [], true), ...mk('new', j.held || [], false)];
  if (main.length) out.push({ cond: 'new', items: main });
  for (const k of ['refurbished', 'used']) {
    const a = j.alt?.[k]; if (!a) continue;
    const list = [...mk(k, [a.winner], true, true), ...mk(k, a.others || [], true), ...mk(k, a.held || [], false)];
    if (list.length) out.push({ cond: k, items: list });
  }
  return out;
}

const total = (it) => it.row.landed.total;
const vr = (it) => ({ trusted: 0, caution: 1, unverified: 2 }[it.row.trust?.verdict] ?? 3); // a high score on a thin checklist must not outrank a trusted verdict
// price: trusted offers by landed price, then the rest by landed price (the honest default). all: every offer by landed price.
// trust: by verdict (trusted, caution, unverified, avoid), then score, then cheaper first.
export function sortItems(list, sort = 'price') {
  const by = { price: (a, b) => (b.trusted - a.trusted) || total(a) - total(b), all: (a, b) => total(a) - total(b), trust: (a, b) => vr(a) - vr(b) || (b.row.trust?.score ?? 0) - (a.row.trust?.score ?? 0) || total(a) - total(b) };
  return [...list].sort(by[sort] || by.price);
}

export const filterItems = (list, v = DEFAULT_VIEW) => list.filter((it) => (!v.trustedOnly || it.trusted) && (!v.countries.length || v.countries.includes(it.row.offer.country)));

export function viewSections(sections, v = DEFAULT_VIEW) {
  return sections.filter((s) => !v.conds.length || v.conds.includes(s.cond)).map((s) => ({ ...s, total: s.items.length, items: sortItems(filterItems(s.items, v), v.sort) }));
}

// Counts for the controls, over everything the server returned.
export function facets(sections) {
  const conds = {}, countries = {}, all = { trusted: 0, other: 0 };
  for (const s of sections) for (const it of s.items) { conds[s.cond] = (conds[s.cond] || 0) + 1; const c = it.row.offer.country; if (c) countries[c] = (countries[c] || 0) + 1; all[it.trusted ? 'trusted' : 'other']++; }
  return { conds, countries, ...all };
}

export const isDefaultView = (v) => v.sort === 'price' && !v.conds.length && !v.countries.length && !v.trustedOnly;
