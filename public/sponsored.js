// Renders paid Sponsored cards. Use it ONLY in a box of its own, outside the ranked results list: it never touches
// rank, winner or price labels. Every card shows the word Sponsored and links with rel="sponsored nofollow noopener".
// DOM built with createElement and textContent only, so no field can inject HTML. `doc` is passed in so Node can test it.
export const LABEL = 'Sponsored';
export const REL = 'sponsored nofollow noopener';

export function renderSponsored(doc, items) {
  const list = (Array.isArray(items) ? items : []).filter((s) => s && typeof s.url === 'string' && /^https:\/\//.test(s.url));
  if (!list.length) return null;
  const box = doc.createElement('aside');
  box.className = 'sponsored-box';
  box.setAttribute('aria-label', LABEL);
  const head = doc.createElement('p');
  head.className = 'note';
  head.textContent = 'Sponsored. Paid placement, shown apart from our ranking. It is not a recommendation and not a price comparison.';
  box.append(head);
  for (const s of list) {
    const card = doc.createElement('div');
    card.className = 'sponsored-card';
    const tag = doc.createElement('b');
    tag.textContent = LABEL; // fixed here, never read from the data
    const a = doc.createElement('a');
    a.setAttribute('href', s.url);
    a.setAttribute('rel', REL);
    a.setAttribute('target', '_blank');
    a.textContent = String(s.title || '');
    const by = doc.createElement('span');
    by.className = 'mute';
    by.textContent = `Paid for by ${String(s.advertiser || '')}.${s.blurb ? ' ' + String(s.blurb) : ''}`;
    card.append(tag, ' ', a, ' ', by);
    box.append(card);
  }
  return box;
}
