// "Is this shop real?" Checks the things a careful buyer would check, and shows every reason.
// It never says a shop is safe: a clean result means "no red flags in what we can check", which is not proof.
// It does NOT fetch the shop's own page, so there is no request to an address the visitor chose (no SSRF surface).
// The only network call is RDAP (lib/rdap.js), to fixed registry servers.
import { readFileSync } from 'node:fs';
import { lookupDomain } from './rdap.js';
import { classifyRetailer } from './retailers.js';

const OFF = JSON.parse(readFileSync(new URL('../data/official-domains.json', import.meta.url), 'utf8'));
export const OFFICIAL_REVIEWED = OFF.reviewed;
const BY_DOMAIN = new Map();
for (const s of OFF.shops) for (const d of s.domains) BY_DOMAIN.set(d, s);
const SHORTENERS = new Set(OFF.shorteners);
export const PLATFORMS = new Set(OFF.platforms);
const OFFICIAL_LABELS = OFF.shops.flatMap((s) => s.domains.map((d) => [d.split('.')[0], s])).filter(([l]) => l.length >= 5);
// One wrong letter in a short name is often a different real word (croma, chroma), so typos count only on longer names.
const typoBudget = (n) => (n >= 9 ? 2 : n >= 6 ? 1 : 0);

// shortcut: a small list of two-level public suffixes instead of the full Public Suffix List; add entries if a country is missed.
const TWO_LEVEL = new Set(['co.in', 'net.in', 'org.in', 'firm.in', 'gen.in', 'ind.in', 'co.uk', 'org.uk', 'me.uk', 'ltd.uk', 'plc.uk', 'ac.uk', 'gov.uk',
  'com.au', 'net.au', 'org.au', 'co.ae', 'net.ae', 'com.sg', 'com.cn', 'com.hk', 'co.jp', 'co.nz', 'com.br', 'co.za', 'com.my']);
// Low-cost endings that turn up often in scam reports (Which? names .xyz and .shop). Real shops use them too, so this is only a caution.
export const CHEAP_TLDS = new Set(['xyz', 'shop', 'top', 'online', 'site', 'store', 'icu', 'buzz', 'cyou', 'sbs', 'cfd', 'bond', 'click', 'vip']);
const DEAL_WORDS = /(sale|offer|deal|discount|clearance|festival|diwali|bigbillion|loot|freebie|cheap|outlet|bumper)/;
export const REPLICA = /\b(replica|first[\s-]?copy|1st[\s-]?copy|master[\s-]?copy|mirror[\s-]?copy|7a[\s-]?quality|aaa[\s-]?quality|clone|dupe|inspired by|unbranded copy|high copy|original copy)\b/i;
const HOMO = { 0: 'o', 1: 'l', 3: 'e', 5: 's', 4: 'a', 7: 't' };

export function registrable(host) {
  const parts = host.split('.');
  if (parts.length <= 2) return host;
  const last2 = parts.slice(-2).join('.');
  return TWO_LEVEL.has(last2) ? parts.slice(-3).join('.') : last2;
}

function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

// Turn what the visitor typed into a host, or a shop name when it is not a web address.
export function parseShopInput(raw) {
  const s = String(raw ?? '').trim().slice(0, 500);
  if (!s) return { error: 'Paste a shop link or type the shop\'s web address.' };
  const looksLikeAddress = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^[^\s/]+\.[^\s/]{2,}(\/|$)/u.test(s);
  if (!looksLikeAddress) return { name: s.slice(0, 80) };
  let u;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : 'https://' + s); } catch { return { error: 'That does not look like a web address.' }; }
  if (!/^https?:$/.test(u.protocol)) return { error: 'Only http and https addresses can be checked.' };
  const rawHost = (s.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#:]/)[0] || '').toLowerCase();
  const host = u.hostname.replace(/^www\./, '').replace(/\.$/, '');
  const ip = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[');
  if (!ip && !/^[a-z0-9.-]+$/.test(host)) return { error: 'That does not look like a web address.' };
  const reg = ip ? host : registrable(host);
  return { host, registrable: reg, sub: host === reg ? '' : host.slice(0, -reg.length - 1), page: (u.pathname.split('/')[1] || '').toLowerCase().slice(0, 60), tld: ip ? null : host.slice(host.lastIndexOf('.') + 1), ip, https: u.protocol === 'https:', nonAscii: /[^\x00-\x7f]/.test(rawHost) || host.split('.').some((p) => p.startsWith('xn--')) };
}

const sig = (id, level, text) => ({ id, level, text });
const DAY = 86400000;

// Lookalikes of a name: the same name as a big shop, a typo or digit swap of it, or a brand word, with or without a sale word.
function brandChecks(out, label, shown) {
  const norm = label.replace(/[0134578]/g, (c) => HOMO[c] || c).replace(/rn/g, 'm').replace(/vv/g, 'w');
  let typo = null, word = null;
  for (const [l, s] of OFFICIAL_LABELS) if (l !== label && (norm === l || lev(label, l) <= typoBudget(l.length))) { typo = s; break; }
  if (!typo) for (const s of OFF.shops) for (const w of s.watch) for (const l of [label, norm]) { // norm catches amaz0n-deals
    const toks = l.split(/[-0-9]+/);
    if (!word && (toks.includes(w) || (w.length >= 5 && l.startsWith(w)) || (w.length >= 6 && l.includes(w)))) word = s;
  }
  const twin = OFF.shops.find((s) => s.domains.some((d) => d.split('.')[0] === label));
  const doms = (s, n = 2) => s.domains.slice(0, n).join(', ');
  if (twin) out.push(sig('other_ending', 'red', `${shown} uses the name ${twin.name}, but it is not one of ${twin.name}'s domains we know (${doms(twin, 3)}). Copies of big shops are often set up this way.`));
  else if (typo) out.push(sig('typo', 'red', `${shown} is one or two letters away from ${typo.name}'s real domain (${typo.domains[0]}). This is how fake copies of big shops are named.`));
  else if (word && DEAL_WORDS.test(label)) out.push(sig('brand_deal', 'red', `${shown} uses the name "${word.name}" plus a sale word, but it is not one of ${word.name}'s domains (${doms(word)}).`));
  else if (word) out.push(sig('brand_word', 'amber', `${shown} uses the name "${word.name}" but is not one of its domains (${doms(word)}). Some resellers do this honestly; fake stores do it a lot.`));
  else if (DEAL_WORDS.test(label)) out.push(sig('deal_word', 'amber', 'The name is built around a sale or discount word. Established shops rarely name their whole site after a sale.'));
}

// Everything except the network lookup, so it can be tested on its own.
export function assess(p, { registration = null, price = null, typicalPrice = null, product = '', now = Date.now() } = {}) {
  const out = [];
  let official = null;
  if (p.name) {
    const c = classifyRetailer(p.name);
    if (c.kind && c.kind !== 'aggregator') out.push(sig('name_known', 'info', `"${p.name}" matches a ${c.kind === 'cross_border' ? 'cross-border marketplace' : c.kind} we know by name. A name is easy to copy, so paste the web address to check the actual site.`));
    else if (c.lookalikeOf) out.push(sig('name_lookalike', 'red', `The name looks like "${c.lookalikeOf}" but is not it. Scam shops often borrow a famous name.`));
    else out.push(sig('name_unknown', 'info', 'We do not know this shop by name. Paste its web address for the full check.'));
    if (c.spoofSignals?.includes('trust-claim word')) out.push(sig('trust_word', 'amber', 'The name uses words like "official" or "genuine". Anyone can put those in a name.'));
  } else {
    const reg = p.registrable, label = reg.split('.')[0];
    official = BY_DOMAIN.get(reg) || null;
    if (p.ip) out.push(sig('ip_host', 'red', 'The address is a bare number (an IP address), not a shop name. Real shops do not send you to these.'));
    if (p.nonAscii) out.push(sig('homograph', 'red', 'The address uses non-English letters that can look identical to normal ones (a "homograph"). This is a common trick to imitate a real shop.'));
    if (SHORTENERS.has(reg)) out.push(sig('shortener', 'amber', 'This is a link shortener. It hides the real shop, and we do not follow links. Open it, then paste the address you land on.'));
    const platform = PLATFORMS.has(p.host) ? p.host : PLATFORMS.has(reg) ? reg : null;
    if (official) {
      out.push(sig('official', 'good', `${reg} is one of ${official.name}'s own domains (our list, reviewed ${OFFICIAL_REVIEWED}).`));
      if (official.domains.some((d) => /^(amzn|fkrt)\./.test(d)) && /^(amzn|fkrt)\./.test(reg)) out.push(sig('official_short', 'info', `This is ${official.name}'s own short-link domain. It can still point to any seller on ${official.name}.`));
    } else if (platform) {
      // A shop or page hosted on a platform: the platform's domain age says nothing about the seller, so judge the seller's own part.
      out.push(sig('platform', 'amber', `This page is on ${platform}, where anyone can open a store or page in minutes. The platform is real; that says nothing about this seller.`));
      const own = (p.sub && p.host !== platform ? p.host.slice(0, -platform.length - 1).split('.').pop() : p.page) || '';
      if (own) brandChecks(out, own.replace(/[^a-z0-9-]/g, ''), p.host + (p.page && own === p.page ? '/' + p.page : ''));
    } else if (!p.ip) {
      brandChecks(out, label, reg);
      if (p.sub) {
        const hit = OFF.shops.find((s) => s.domains.some((d) => p.sub.includes(d)) || s.watch.some((w) => p.sub.split(/[.\-0-9]+/).includes(w)));
        if (hit) out.push(sig('brand_in_subdomain', 'red', `The address starts with "${p.sub}" to look like ${hit.name}, but the site is really ${reg}. ${hit.name}'s own addresses end in ${hit.domains.slice(0, 2).join(' or ')}.`));
      }
      if (p.tld && CHEAP_TLDS.has(p.tld)) out.push(sig('cheap_tld', 'amber', `The address ends in .${p.tld}, a low-cost ending that turns up often in scam reports. Many genuine shops use it too, so this alone means little.`));
    }
    if (!p.https && !p.ip) out.push(sig('no_https', 'amber', 'The link starts with http://, not https://. Never type card details on a page that is not https.'));

    // Domain age from RDAP.
    const r = registration;
    if (r?.status === 'found' && r.created) {
      const days = Math.floor((now - Date.parse(r.created)) / DAY), when = r.created.slice(0, 10);
      const who = r.registrar ? ` through ${r.registrar}` : '';
      if (days < 90) out.push(sig('age_new', 'red', `${reg} was registered on ${when}${who}, only ${days} days ago. Fake shops are usually brand new and vanish within months.`));
      else if (days < 365) out.push(sig('age_young', 'amber', `${reg} was registered on ${when}${who}, less than a year ago.`));
      else out.push(sig('age_old', 'info', `${reg} was registered on ${when}${who} (${Math.floor(days / 365)} year${days >= 730 ? 's' : ''} ago). An old domain is a good sign but not proof: domains are bought and resold.`));
      if (r.redacted) out.push(sig('redacted', 'info', 'The owner\'s details are hidden by a privacy service. That is normal and says nothing either way.'));
    } else if (r?.status === 'found') out.push(sig('age_unknown', 'info', 'The registry answered but did not list a registration date.'));
    else if (r?.status === 'not_found') out.push(sig('age_missing', 'amber', `We found no registration record for ${reg}. Check that you pasted the exact address.`));
    else if (r?.status === 'unsupported') out.push(sig('age_unsupported', 'info', r.reason));
    else if (r?.status === 'error') out.push(sig('age_error', 'info', `We could not read the registration date right now (${r.reason}). Try again later.`));
  }

  // The price, if the visitor gave one with a usual price to compare against.
  const pr = Number(price), ty = Number(typicalPrice);
  if (pr > 0 && ty > 0) {
    const ratio = pr / ty, off = Math.round((1 - ratio) * 100);
    if (ratio <= 0.4) out.push(sig('price_implausible', 'red', `The price is ${off}% below the usual price you entered. Genuine sellers almost never go that low on new branded goods; scam shops do it all the time.`));
    else if (ratio <= 0.6) out.push(sig('price_low', 'amber', `The price is ${off}% below the usual price you entered. Possible in a big sale, but check the seller carefully.`));
  }
  if (REPLICA.test(String(product || ''))) out.push(sig('replica', 'red', 'The listing uses words like "first copy" or "replica". That is a copy, not the brand\'s product, and selling copies of a trademark is illegal.'));

  const has = (l) => out.some((s) => s.level === l);
  const verdict = has('red') ? 'red_flags' : has('amber') ? 'caution' : official ? 'official' : 'no_red_flags';
  return { verdict, headline: HEADLINES[verdict], signals: out, official: official ? { name: official.name, domains: official.domains } : null };
}

export const HEADLINES = {
  red_flags: 'Red flags found. Do not pay until you have checked the points below.',
  caution: 'Some warning signs. Check the points below before you pay.',
  official: 'This is the shop\'s own domain. Make sure you typed it yourself rather than following an ad or a message.',
  no_red_flags: 'No red flags in what we can check. That is not proof the shop is honest.',
};
export const CANNOT_PROVE = 'We cannot prove that any shop is honest. These checks catch common tricks; a careful fraudster can pass all of them. Pay with a method you can dispute, such as a credit card, and avoid paying a person by UPI or bank transfer for a shop order.';
// Read on the official pages on 2026-12-16 (see docs/PAIN-POINTS.md, pain 7).
export const HELP = [
  { label: 'Lost money to an online fraud: call 1930 or report at cybercrime.gov.in', href: 'https://cybercrime.gov.in/', source: 'https://sancharsaathi.gov.in/' },
  { label: 'National Consumer Helpline: 1915, or WhatsApp +91 8800001915', href: 'https://consumerhelpline.gov.in/public/', source: 'https://consumerhelpline.gov.in/public/' },
  { label: 'Phone from an unknown seller: check its IMEI by SMS "KYM <IMEI>" to 14422', href: 'https://sancharsaathi.gov.in/', source: 'https://sancharsaathi.gov.in/' },
];
export const HELP_READ = '2026-12-16';

export async function checkShop({ input, price, typicalPrice, product } = {}, { lookup = lookupDomain, now = Date.now() } = {}) {
  const p = parseShopInput(input);
  if (p.error) throw Object.assign(new Error(p.error), { status: 400 });
  // Look up age only for real domains that are not on the official list (their age is not the question).
  const needAge = !p.name && !p.ip && !BY_DOMAIN.has(p.registrable) && !SHORTENERS.has(p.registrable) && !PLATFORMS.has(p.registrable) && !PLATFORMS.has(p.host);
  const registration = needAge ? await lookup(p.registrable) : null;
  const a = assess(p, { registration, price, typicalPrice, product: String(product || '').slice(0, 300), now });
  return { input: p.name ? { name: p.name } : { domain: p.registrable, host: p.host }, ...a, registration: registration && { status: registration.status, created: registration.created || null, registrar: registration.registrar || null },
    cannotProve: CANNOT_PROVE, help: HELP, helpRead: HELP_READ, checkedAt: new Date(now).toISOString() };
}

// Factory for lib/router.js, like partnerHandlers. Costs nothing per use (one free RDAP call, cached a day), so it stays free.
export function shopHandlers({ json, bad, body, throttle, lookup }) {
  return {
    async shopcheck(req, env) {
      if (req.method !== 'POST') throw bad('Method not allowed', 405);
      await throttle(req, env, 'shopcheck', 40);
      const b = await body(req);
      return json(await checkShop({ input: b.input, price: b.price, typicalPrice: b.typicalPrice, product: b.product }, lookup ? { lookup } : {}));
    },
  };
}
