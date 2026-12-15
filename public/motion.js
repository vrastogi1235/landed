// Page motion that is not part of the app logic. Opacity and transform only.
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

// 1. Scroll-linked words: each word lights up in turn as the paragraph travels up the screen.
const paras = [...document.querySelectorAll('[data-words]')].map((p) => {
  const words = p.textContent.trim().split(/\s+/);
  p.textContent = '';
  return { p, spans: words.map((w) => { const s = Object.assign(document.createElement('span'), { className: 'w', textContent: w + ' ' }); p.append(s); return s; }) };
});
let queued = false;
function paint() {
  queued = false;
  for (const { p, spans } of paras) {
    const r = p.getBoundingClientRect();
    const progress = clamp((innerHeight * 0.9 - r.top) / (r.height + innerHeight * 0.3), 0, 1);
    spans.forEach((s, i) => { s.style.opacity = reduce ? 1 : clamp(progress * spans.length * 1.2 - i, 0.16, 1); });
  }
}
const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
addEventListener('scroll', schedule, { passive: true }); addEventListener('resize', schedule); paint();

// 2. "Play with the numbers": the same arithmetic Landed uses for imports (duty on goods plus shipping, tax on goods plus shipping plus duty).
const $ = (id) => document.getElementById(id);
const ids = ['cPrice', 'cShip', 'cDuty', 'cTax'];
if (ids.every($)) {
  const fmt = (n) => n.toFixed(2);
  let last = 0;
  const calc = () => {
    const price = +$('cPrice').value, ship = +$('cShip').value, d = +$('cDuty').value, t = +$('cTax').value;
    const duty = (price + ship) * d / 100, tax = (price + ship + duty) * t / 100, total = price + ship + duty + tax;
    $('cPriceO').textContent = price; $('cShipO').textContent = ship; $('cDutyO').textContent = d + '%'; $('cTaxO').textContent = t + '%';
    $('oItem').textContent = fmt(price); $('oShip').textContent = fmt(ship); $('oDuty').textContent = fmt(duty); $('oTax').textContent = fmt(tax); $('oTotal').textContent = fmt(total);
    const more = ((total - price) / price) * 100;
    $('oMore').textContent = more < 0.05 ? 'Here the price you see is the price you pay.' : `That is ${more.toFixed(1)}% more than the sticker price.`;
    if (!reduce && Math.abs(total - last) > 0.5) { const el = $('oTotal'); el.classList.add('bump'); setTimeout(() => el.classList.remove('bump'), 160); }
    last = total;
  };
  ids.forEach((id) => $(id).addEventListener('input', calc)); calc();
}
