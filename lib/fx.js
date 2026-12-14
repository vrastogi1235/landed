// Dated FX rates. Live: ECB reference rates via frankfurter.dev (free, no key). AED is a fixed USD peg.
export const SAMPLE_RATES = { date: 'sample, not live', source: 'bundled sample rates', live: false, rates: { USD: 1, INR: 85, EUR: 0.92, GBP: 0.78, AED: 3.6725 } };

export async function getRates(fetchFn = fetch) {
  try {
    const r = await fetchFn('https://api.frankfurter.dev/v1/latest?base=USD&symbols=INR,EUR,GBP', { signal: AbortSignal.timeout(4000) });
    if (!r.ok) throw new Error('fx http ' + r.status);
    const j = await r.json();
    return { date: j.date, source: 'ECB reference rates via frankfurter.dev', live: true, rates: { USD: 1, ...j.rates, AED: 3.6725 } };
  } catch {
    return SAMPLE_RATES;
  }
}

export function convert(amount, from, to, rates) {
  if (!(from in rates) || !(to in rates)) throw new Error(`No rate for ${from} to ${to}`);
  return (amount / rates[from]) * rates[to];
}
