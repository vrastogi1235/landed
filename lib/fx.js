// Dated FX rates. Live: ECB reference rates via frankfurter.dev (free, no key). AED is a fixed USD peg.
export const SAMPLE_RATES = { date: 'sample, not live', source: 'bundled sample rates', live: false, rates: { USD: 1, INR: 85, EUR: 0.92, GBP: 0.78, AED: 3.6725 } };

// Cached in memory: a good answer for an hour, a failure (sample rates) for a minute, and concurrent callers share one request.
// The label stays honest: `date` is the ECB publication date from the answer itself, `fetchedAt` is when we asked.
const GOOD_MS = 3600000, FAIL_MS = 60000;
let memo = null;
export const resetRatesCache = () => { memo = null; };
const valid = (j) => j && /^\d{4}-\d{2}-\d{2}$/.test(String(j.date)) && ['INR', 'EUR', 'GBP'].every((c) => Number.isFinite(j.rates?.[c]) && j.rates[c] > 0);

export function getRates(fetchFn = fetch, now = Date.now()) {
  if (memo && (memo.p || now - memo.at < memo.ttl)) return memo.p || Promise.resolve(memo.value);
  const p = (async () => {
    try {
      const r = await fetchFn('https://api.frankfurter.dev/v1/latest?base=USD&symbols=INR,EUR,GBP', { signal: AbortSignal.timeout(4000) });
      if (!r.ok) throw new Error('fx http ' + r.status);
      const j = await r.json();
      if (!valid(j)) throw new Error('fx answer not usable');
      return { date: j.date, source: 'ECB reference rates via frankfurter.dev', live: true, fetchedAt: new Date(now).toISOString(), rates: { USD: 1, INR: j.rates.INR, EUR: j.rates.EUR, GBP: j.rates.GBP, AED: 3.6725 } };
    } catch {
      return SAMPLE_RATES;
    }
  })().then((value) => { memo = { at: now, ttl: value.live ? GOOD_MS : FAIL_MS, value }; return value; });
  memo = { p };
  return p;
}

export function convert(amount, from, to, rates) {
  if (!(from in rates) || !(to in rates)) throw new Error(`No rate for ${from} to ${to}`);
  return (amount / rates[from]) * rates[to];
}
