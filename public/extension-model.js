// Pure rules for the extension install page (tested in Node).
// Set these two once the Chrome Web Store listing is live. Until then they stay EMPTY, and the page offers the developer zip.
export const STORE_URL = ''; // e.g. https://chromewebstore.google.com/detail/<name>/<id>
export const EXTENSION_ID = ''; // the 32-letter ID the store assigns

const ID = /^[a-p]{32}$/;

// Never a fake store link: only a real chromewebstore.google.com address turns the button into "Add to Chrome".
export function installButton(storeUrl = STORE_URL) {
  return /^https:\/\/chromewebstore\.google\.com\/detail\/[\w-]+\/[a-p]{32}$/.test(storeUrl)
    ? { kind: 'store', label: 'Add to Chrome', href: storeUrl }
    : { kind: 'zip', label: 'Download for developers (zip)', href: '/downloads/landed-extension.zip', note: 'Chrome Web Store listing coming soon' };
}

// Which extension may receive the token. The published ID (or one listed by the server in EXT_ORIGINS) always wins.
// With neither, a developer build passes its own ID in the page address, and the page warns before connecting.
export function pickExtensionId({ configured = EXTENSION_ID, fromHash = '', allowed = [] } = {}) {
  const ok = [configured, ...allowed].filter((x) => ID.test(x));
  if (ok.length) return ok.includes(fromHash) ? { id: fromHash, dev: false } : { id: ok[0], dev: false };
  return ID.test(fromHash) ? { id: fromHash, dev: true } : { id: null, dev: true };
}
