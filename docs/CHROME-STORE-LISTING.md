# Chrome Web Store listing: everything to paste

Written 2026-12-16 for extension version 0.1.0. Rules and sources: [EXTENSION.md](EXTENSION.md). Paste these texts as they are, or edit them, but keep them true: no "cheapest guaranteed", no "best price", no invented user counts or savings, no keyword lists.

## Store listing tab

**Name** (manifest `name`, max 75 characters):
`Landed: cheaper delivered price check`

**Short description** (manifest `description`, max 132 characters):
`On a shop's product page, checks if a trusted seller elsewhere is cheaper once shipping, duty, tax and currency are added.`

**Detailed description:**

```
Landed checks one thing: is the product you are looking at cheaper from a trusted seller in another shop or country, once it is delivered to you?

How it works
- On a product page at a supported shop, a small yellow "Check cheaper on Landed" button appears in the corner.
- Click it. Landed compares trusted sellers in other shops and countries at the landed price: item price, shipping, estimated import duty, estimated tax and currency conversion, for the country you choose.
- If a trusted seller is cheaper, you see the shop, the landed total and the difference. If nothing trusted is cheaper, it says so plainly.
- "Trusted" means the seller passed Landed's visible checklist (seller type, returns, warranty in your country, buyer protection, rating, https). Unknown is never counted as good.

Supported shops: Amazon (India, US, UK, Germany, UAE), Flipkart, Croma, Reliance Digital, Best Buy, Walmart, eBay, Currys, Argos, MediaMarkt and noon. The extension does nothing on other websites.

What it reads and sends
- It reads the product name, brand, model, barcode number, price and currency from the product page you are on.
- It sends them to Landed only when you click the button (or, with a pass, if you turn on auto-check).
- It sends the shop's host name, never the full page address, and never your browsing history, other tabs or anything you type.

Accounts and limits
- Signed out you get a few checks a day. A Landed pass, connected from the extension's popup, gives more checks a day and allows auto-check. A free Landed account includes the site's free trial of 2 full comparisons.

Affiliate disclosure
- Links to a cheaper trusted shop may be affiliate links: if you click one and buy, Landed may earn a commission. It costs you nothing and never changes the ranking. The disclosure is shown next to the links.
- The extension never changes the page you are on, never replaces another site's affiliate code or cookie, and never adds a link you did not click. Amazon links are never tagged.

Honest limits
- Duty and tax are estimates. Check the final price at checkout.
- Shipping on the page you are viewing is not known to us, so it is not included in that page's total.
- Prices come from Landed's licensed price sources and can change after they were checked.

Privacy policy: https://landed-wheat.vercel.app/extension-privacy.html
```

**Category:** Shopping.
**Language:** English.
**Official URL / homepage:** `https://landed-wheat.vercel.app/extension.html`
**Support URL:** `https://landed-wheat.vercel.app/extension.html`. Add an email in the developer account. The site shows `CONTACT_EMAIL` once set.

## Privacy practices tab

**Single purpose description:**
`For the product page the user is viewing on a supported shop, the extension checks whether a trusted seller in another shop or country is cheaper once shipping, import duty, tax and currency conversion are added, and shows the result.`

**Permission justifications:**

| Permission | Justification to paste |
|---|---|
| `storage` | Stores the user's chosen country, the auto-check setting, the cached extension settings from Landed, and the short-lived Landed sign-in token the user chose to connect. Nothing about visited pages is stored. |
| Host permission `https://landed-wheat.vercel.app/*` | The extension's own API: it sends the product the user asked to check and receives the comparison. It is also the only site allowed to hand the user's own sign-in token to the extension when they click Connect. |
| Content script matches (Amazon IN/US/UK/DE/AE, Flipkart, Croma, Reliance Digital, Best Buy, Walmart, eBay, Currys, Argos, MediaMarkt, noon) | To read the product name, brand, model, GTIN, price and currency from the product page the user is viewing on these shops, and to show the check button and result there. It reads nothing on other pages and does nothing on other sites. |
| `externally_connectable` (landed-wheat.vercel.app) | Lets the Landed website send the user's own short-lived sign-in token to the extension after the user clicks "Connect extension". |

**Remote code:** choose "No, I am not using remote code". All JavaScript is in the package. The extension fetches JSON data only (comparison results and a settings file).

**Data usage**, tick exactly these:
- **Website content:** yes (product name, brand, model, GTIN, price and currency on the product page, sent when the user clicks).
- **Authentication information:** yes (the Landed sign-in token the user connects, stored on the device and sent to Landed only).
- **Web history:** no. Only the shop's host name is sent with a check, not page addresses or history. If a reviewer reads "host name of the current shop" as web history, tick it and explain: "only the host name of the shop where the user clicked Check, for example amazon.in, sent with that check".
- **Personally identifiable information, health, financial and payment, personal communications, location, user activity:** no.

Certify all three statements: data is not sold to third parties outside the approved use cases; it is not used or transferred for purposes unrelated to the single purpose; it is not used or transferred to determine creditworthiness or for lending.

**Privacy policy URL:** `https://landed-wheat.vercel.app/extension-privacy.html`

## Graphics

| Asset | Exact spec | Status |
|---|---|---|
| Store icon | 128x128 PNG, artwork about 96x96 with 16 px transparent padding | `extension/icons/icon128.png` is generated as a full-bleed tile. Optionally redraw it with 16 px padding as the store guide suggests |
| Screenshots | **1280x800** PNG or JPEG, square corners, no padding, at least 1, up to 5 | To capture (below) |
| Small promo tile | 440x280 | Optional but recommended: listings without one are shown after those that have one |
| Marquee | 1400x560 | Optional, only needed for featuring |

**Screenshots to capture** (in Chrome with the extension loaded and a live source connected; never use DEMO data in store screenshots, it would misrepresent the product):
1. A real product page on amazon.in with the yellow badge visible at the bottom right.
2. The panel open with a "Cheaper elsewhere" result, the disclosure line visible above the links.
3. The panel with "No cheaper trusted option found" (shows that it is honest).
4. The popup: country picker, auto-check switch, connect button, disclosure.
5. The options page "What this extension reads and sends" section.

How to get exactly 1280x800: open DevTools (F12), then the device toolbar (Ctrl+Shift+M). Choose Responsive and type 1280 x 800, zoom 100%. In the DevTools menu (three dots) choose "Capture screenshot". The popup cannot be captured that way, so take a full-window capture at 1280x800 with the popup open, or compose it onto a 1280x800 canvas. Do not stretch.

**Promo tile 440x280:** the yellow #FFD92E background, the icon on the left, and the text "Is it cheaper delivered?" in the site font. No prices and no claims such as "save 40%".

## Publishing checklist (only the owner can do these)

1. Use a Google account you will keep: the developer email cannot be changed later. Turn on **2-Step Verification** on that account. It is required before publishing or updating.
2. Open the Chrome Web Store Developer Dashboard (https://chrome.google.com/webstore/devconsole), accept the developer agreement and **pay the one-time registration fee** yourself (commonly reported as US$5, **unverified**). Payment works only from supported countries (**unverified**).
3. Fill in the publisher name and contact email, and verify the email.
4. Make sure the site is deployed with `/extension-privacy.html` and `/extension.html` live, and live prices connected. With demo data the extension answers "not connected yet", and a reviewer will see a non-working product.
5. Run `node scripts/pack-extension.mjs` and upload `public/downloads/landed-extension-0.1.0.zip` (New item).
6. Paste the Store listing and Privacy practices sections above. Upload the screenshots and promo tile.
7. **Distribution:** Public, all regions where you can serve users. Or Unlisted first, to test with a few people.
8. Under Test instructions for reviewers, write: "Open https://www.amazon.in/dp/<a current product ASIN>, click the yellow 'Check cheaper on Landed' button at the bottom right. No account is needed for 2 checks a day." If you can, give a test Landed account with a pass, created by you, not by Claude.
9. Submit for review. Most reviews finish within a few days and some take weeks. Contact support if one is pending more than three weeks.
10. After approval: copy the listing URL and the 32-letter item ID. Set `STORE_URL` and `EXTENSION_ID` in `public/extension-model.js`, set `EXT_ORIGINS=chrome-extension://<id>` and `EXT_STORE_URL` in Vercel, and redeploy. The install page then shows "Add to Chrome".
11. Every update: bump `version` in `extension/manifest.json` and `VERSION` in `extension/src/core.js` (a test checks they match), repack, upload, and re-review. To retire a bad version, set `EXT_MIN_VERSION`.

## Review pitfalls to avoid

- **Permissions you do not use.** The manifest asks for `storage` only. Do not add `tabs`, `activeTab`, `scripting` or `<all_urls>` "just in case".
- **The description must match the behaviour.** Do not promise "all shops" or "any website". If you add shops, update the description and the screenshots.
- **Affiliate disclosure everywhere:** listing, UI and before install. It is in the description above, the panel, the popup, the options page and the install page. Do not remove it.
- **No affiliate link without a cheaper option and a click.** Keep the code that returns plain links for `no_cheaper`.
- **Keyword stuffing** (lists of brand names or "amazon flipkart deals cheap price") gets listings rejected. The shop list above is a functional list of where it runs, stated once.
- **Remote code:** never add a script loaded from a URL, `eval`, or a library from a CDN. Tests check for this.
- **Data disclosure must match the privacy policy.** If you change what is sent, update `public/extension-privacy.html`, the Privacy practices tab and the options page together.
- **Do not use other companies' logos** (Amazon, Flipkart) in the icon, tile or screenshots beyond what is naturally on the page being checked.
- **A non-working extension is rejected.** Do not submit while the site runs on demo data.
