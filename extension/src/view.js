// Turns an /api/extcheck answer into what the panel shows. Pure, so the wording and the disclosure rules are tested in Node.
// The content script renders this with textContent only; no server string is ever parsed as HTML.
(function () {
  const X = (globalThis.LandedExt = globalThis.LandedExt || {});
  X.money = function (n, cur) {
    try { return new Intl.NumberFormat('en', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(n); } catch { return `${cur} ${Math.round(n)}`; }
  };
  const safeUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:' ? x.toString() : null; } catch { return null; } };

  const HEAD = {
    cheaper: 'Cheaper elsewhere, delivered to you', no_cheaper: 'No cheaper trusted option found', unidentified: 'Could not identify this product',
    no_trusted: 'No trusted seller found', needs_variant: 'Which version is this?', unavailable: 'Live prices are not connected yet',
    limit: 'Daily check limit reached', needs_plan: 'Free checks used up', paused: 'Checks are paused for a few minutes',
    auto_needs_pass: 'Auto-check needs a pass', update_required: 'Please update the extension', disabled: 'Checks are switched off for now', error: 'Something went wrong',
  };

  X.describe = function (r) {
    if (!r || typeof r !== 'object') r = { state: 'error' };
    const state = HEAD[r.state] ? r.state : 'error';
    const lines = [];
    if (r.message) lines.push(String(r.message));
    if (state === 'cheaper' && r.best && r.page) {
      lines.unshift(`${r.best.shop} (${r.best.country}): ${X.money(r.best.total, r.currency)} landed, about ${X.money(r.savings, r.currency)} less than this page (${X.money(r.page.total, r.currency)}).`);
    } else if (state === 'no_cheaper' && r.page) {
      lines.unshift(`This page comes to about ${X.money(r.page.total, r.currency)} landed${r.best ? `. The cheapest trusted offer we found is ${X.money(r.best.total, r.currency)} at ${r.best.shop}` : ''}.`);
    }
    if (r.page && r.page.note) lines.push(r.page.note);
    if (r.estimateNote) lines.push(r.estimateNote);
    if (r.demo) lines.unshift('DEMO DATA: fictional prices for testing, not real offers.');
    const alts = (Array.isArray(r.alternatives) ? r.alternatives : []).slice(0, 3).map((a) => ({
      label: `${a.shop} (${a.country}) ${X.money(a.total, r.currency)}`, url: safeUrl(a.url), affiliate: a.affiliate === true,
    })).filter((a) => a.url);
    // The disclosure travels with any affiliate link, and is shown before the user can click one.
    const disclosure = alts.some((a) => a.affiliate) ? String(r.disclosure || 'Landed may earn a commission if you buy through these links. It never changes the ranking.') : null;
    return { state, title: HEAD[state], lines, alternatives: alts, disclosure, more: safeUrl(r.siteUrl), checked: r.checkedAt || null };
  };
})();
