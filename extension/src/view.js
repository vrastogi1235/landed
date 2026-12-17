// Turns an /api/extcheck answer into what the popup and the in-page panel show, and draws it. describe() and sparkPath()
// are pure, so the wording, the disclosure rules and the chart maths are tested in Node. render() builds DOM with
// createElement and textContent only; no server string is ever parsed as HTML.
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
    not_product: 'This does not look like a product page',
  };

  X.describe = function (r) {
    if (!r || typeof r !== 'object') r = { state: 'error' };
    const state = HEAD[r.state] ? r.state : 'error';
    const priceUnknown = state === 'no_cheaper' && r.reason === 'page_price_unknown';
    const lines = [];
    if (r.message || r.error) lines.push(String(r.message || r.error)); // a 400 carries its reason in error
    if (state === 'cheaper' && r.best && r.page) {
      lines.unshift(`${r.best.shop} (${r.best.country}): ${X.money(r.best.total, r.currency)} landed, about ${X.money(r.savings, r.currency)} less than this page (${X.money(r.page.total, r.currency)}).`);
    } else if (priceUnknown && r.best) {
      lines.unshift(`Best trusted delivered price we found: ${X.money(r.best.total, r.currency)} at ${r.best.shop} (${r.best.country}).`);
    } else if (state === 'no_cheaper' && r.page) {
      lines.unshift(`This page comes to about ${X.money(r.page.total, r.currency)} landed${r.best ? `. The cheapest trusted offer we found is ${X.money(r.best.total, r.currency)} at ${r.best.shop}` : ''}.`);
    }
    if (state === 'needs_variant' && Array.isArray(r.options) && r.options.length) lines.push('Versions: ' + r.options.slice(0, 4).map(String).join(', ') + '.');
    if (r.page && r.page.note) lines.push(r.page.note);
    if (r.estimateNote) lines.push(r.estimateNote);
    if (r.demo) lines.unshift('DEMO DATA: fictional prices for testing, not real offers.');
    const alts = (Array.isArray(r.alternatives) ? r.alternatives : []).slice(0, 3).map((a) => ({
      label: `${a.shop} (${a.country}) ${X.money(a.total, r.currency)}`, url: safeUrl(a.url), affiliate: a.affiliate === true,
    })).filter((a) => a.url);
    // The disclosure travels with any affiliate link, and is shown before the user can click one.
    const disclosure = alts.some((a) => a.affiliate) ? String(r.disclosure || 'Landed may earn a commission if you buy through these links. It never changes the ranking.') : null;
    return { state, title: priceUnknown ? 'Price on this page not read' : HEAD[state], lines, alternatives: alts, disclosure, more: safeUrl(r.siteUrl), checked: r.checkedAt || null,
      history: r.history && typeof r.history === 'object' ? r.history : null };
  };

  // Sparkline maths. points: [[dayISO, price, currency], ...] oldest first. Only the latest currency is drawn (a change
  // of currency starts a new series; the two are never mixed). Returns null when there is nothing to draw.
  X.sparkPath = function (points, w = 200, h = 40, pad = 3) {
    const all = (Array.isArray(points) ? points : []).filter((p) => Array.isArray(p) && Number.isFinite(p[1]) && p[1] > 0);
    if (!all.length) return null;
    const cur = all[all.length - 1][2];
    const pts = all.filter((p) => p[2] === cur);
    const prices = pts.map((p) => p[1]), min = Math.min(...prices), max = Math.max(...prices);
    const x = (i) => (pts.length === 1 ? w / 2 : pad + (i * (w - 2 * pad)) / (pts.length - 1));
    const y = (v) => (max === min ? h / 2 : pad + ((max - v) * (h - 2 * pad)) / (max - min));
    const r1 = (n) => Math.round(n * 10) / 10;
    const xy = pts.map((p, i) => [r1(x(i)), r1(y(p[1]))]);
    return { d: xy.length > 1 ? 'M' + xy.map((q) => q.join(' ')).join(' L') : null, dot: xy[xy.length - 1], min, max, first: pts[0], last: pts[pts.length - 1],
      currency: cur, count: pts.length, mixed: pts.length !== all.length };
  };

  const SVG_NS = 'http://www.w3.org/2000/svg'; // an XML namespace name, never fetched
  function spark(doc, points, label) {
    const s = X.sparkPath(points);
    if (!s) return null;
    const wrap = doc.createElement('div');
    wrap.className = 'hist';
    if (s.count >= 2) {
      const svg = doc.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('viewBox', '0 0 200 40'); svg.setAttribute('width', '200'); svg.setAttribute('height', '40'); svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', `${label}: from ${X.money(s.min, s.currency)} to ${X.money(s.max, s.currency)}`);
      const path = doc.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', s.d); path.setAttribute('fill', 'none'); path.setAttribute('stroke', '#141414'); path.setAttribute('stroke-width', '1.5');
      const dot = doc.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('cx', String(s.dot[0])); dot.setAttribute('cy', String(s.dot[1])); dot.setAttribute('r', '2.5'); dot.setAttribute('fill', '#141414');
      svg.append(path, dot);
      wrap.append(svg);
    }
    const m = doc.createElement('p');
    m.className = 'm';
    m.textContent = s.count >= 2
      ? `Low ${X.money(s.min, s.currency)}, high ${X.money(s.max, s.currency)}, latest ${X.money(s.last[1], s.currency)}. ${s.first[0]} to ${s.last[0]}.`
      : `${X.money(s.last[1], s.currency)} on ${s.last[0]}.`;
    wrap.append(m);
    return wrap;
  }

  // Draws a describe() view into box. own: { pts } of the user's own checks of this page (chrome.storage.local), or null.
  X.render = function (box, v, own) {
    const doc = box.ownerDocument;
    const el = (tag, cls, t) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (t != null) e.textContent = t; return e; };
    const link = (href, t, sponsored) => { const a = el('a', null, t); a.href = href; a.target = '_blank'; a.rel = sponsored ? 'sponsored noopener noreferrer nofollow' : 'noopener noreferrer nofollow'; return a; };
    const out = [el('h2', null, v.title)];
    for (const l of v.lines || []) out.push(el('p', null, l));
    if (v.disclosure) out.push(el('p', 'm', v.disclosure)); // above the links, before anything can be clicked
    if (v.alternatives && v.alternatives.length) { const ul = el('ul'); for (const a of v.alternatives) { const li = el('li'); li.append(link(a.url, a.label, a.affiliate)); ul.append(li); } out.push(ul); }
    if (v.more) { const m = el('p'); m.append(link(v.more, 'See full comparison on Landed', false)); out.push(m); }
    const h = v.history;
    if (h && h.landed && h.landed.sentence) {
      out.push(el('h3', null, 'Price history on Landed'), el('p', 'm', h.landed.sentence));
      const s = spark(doc, h.landed.points, 'Landed price history'); if (s && h.landed.points.length >= 2) out.push(s);
    }
    if (h && h.page && Array.isArray(h.page.points) && h.page.points.length >= 2) {
      out.push(el('p', 'm', h.page.sentence));
      const s = spark(doc, h.page.points, h.page.sentence); if (s) out.push(s);
    }
    if (own && Array.isArray(own.pts) && own.pts.length) {
      out.push(el('h3', null, 'Your own checks of this page'));
      const s = spark(doc, own.pts, 'Your own checks of this page'); if (s) out.push(s);
    }
    if (v.checked) out.push(el('p', 'm', 'Prices checked ' + new Date(v.checked).toLocaleString()));
    box.replaceChildren(...out);
  };
})();
