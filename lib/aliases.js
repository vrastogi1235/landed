// Curated model aliases: a short or differently worded query ("S25", "galxy s 25", "iphone16", "ps 5") is rewritten to the name
// shops actually use ("samsung galaxy s25"), so the brand, the product kind and the search query are right. Data only, no network.
// Each rule is anchored at the start of the (normalised, lower-case) query; whatever follows (storage, colour, "ultra") is kept.
// Add a model family by adding one row. Keep rows specific: a loose pattern rewrites queries that meant something else.
export const LAST_REVIEWED = '2026-12-16';

// Misspellings and run-together words seen in shopping queries, fixed word by word before the rules run.
export const TYPOS = { galxy: 'galaxy', galaxi: 'galaxy', glaxy: 'galaxy', galaxyy: 'galaxy', samsumg: 'samsung', samsng: 'samsung', samsun: 'samsung', sumsung: 'samsung',
  iphne: 'iphone', iphon: 'iphone', ipone: 'iphone', iphones: 'iphone', pixle: 'pixel', pixl: 'pixel', airpod: 'airpods', airpodes: 'airpods', oneplues: 'oneplus',
  macbok: 'macbook', kindel: 'kindle', nintedo: 'nintendo', playstaion: 'playstation', redme: 'redmi' };

// [pattern, replacement]. $1, $2 are the captured groups. The replacement is the canonical head of the name.
export const MODEL_ALIASES = [
  [/^(?:samsung )?(?:galaxy )?z ?(fold|flip) ?(\d{1,2})(?= |$)/, 'samsung galaxy z $1 $2'],
  [/^(?:samsung )?(?:galaxy )?s ?(\d{2})(?= |$)/, 'samsung galaxy s$1'], // S25, "s 25". Two digits only
  [/^(?:samsung galaxy |samsung |galaxy )([amf]) ?(\d{2})(?= |$)/, 'samsung galaxy $1$2'], // A55, M35, F15 with a brand word
  [/^([amf])(\d{2})(?= |$)/, 'samsung galaxy $1$2'], // "A55" alone; "a 55 inch tv" (with a space) is left alone
  [/^samsung (buds|watch|tab)(?= |\d|$)/, 'samsung galaxy $1'],
  [/^(?:apple )?i ?phone ?(\d{1,2})(e)?(?= |[a-z]|$)/, 'apple iphone $1$2 '], // "iphone16pro" -> "apple iphone 16 pro", "iphone 16e" kept
  [/^(?:apple )?air ?pods ?/, 'apple airpods '],
  [/^(?:apple )?mac ?book ?/, 'apple macbook '],
  [/^(?:google )?pixel ?(\d{1,2})(a)?(?= |[a-z]|$)/, 'google pixel $1$2 '],
  [/^(?:one ?plus|1 ?plus) ?(nord|\d{1,2})/, 'oneplus $1'],
  [/^(?:xiaomi )?redmi ?note ?(\d{1,2})/, 'redmi note $1'],
  [/^(?:sony )?(?:ps|play ?station) ?([45])(?= |$)/, 'sony ps$1'],
  [/^(?:sony )?wh ?1000 ?xm ?(\d)/, 'sony wh 1000xm$1'],
  [/^(?:sony )?wf ?1000 ?xm ?(\d)/, 'sony wf 1000xm$1'],
  [/^(?:amazon )?kindle(?= |$)/, 'amazon kindle'],
  [/^(?:nintendo )?switch(?= |$)/, 'nintendo switch'],
];

// Words that name a different model in the same family, not a storage or colour option. A listing that has one the query lacks
// (or lacks one the query has) is a sibling: shown in its own labelled group, never ranked as the exact model.
export const SIBLING_WORDS = ['paperwhite', 'oasis', 'scribe', 'colorsoft', 'xl', 'fold', 'flip'];

const lower = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Returns the rewritten query, or the input unchanged when no rule applies (so fully worded names keep their exact behaviour).
export function canonicalQuery(text) {
  const raw = String(text || '');
  const words = lower(raw).replace(/(\w)\+/g, '$1 plus ').replace(/[^a-z0-9.]+/g, ' ').trim().split(' ').filter(Boolean);
  const fixed = words.map((w) => TYPOS[w] || w).join(' ');
  for (const [re, to] of MODEL_ALIASES) if (re.test(fixed)) return fixed.replace(re, to).replace(/\s+/g, ' ').trim();
  return fixed === words.join(' ') ? raw : fixed;
}
