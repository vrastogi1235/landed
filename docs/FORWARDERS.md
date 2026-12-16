# Ship to me: delivery-services directory

Page: `/ship-to-me.html`. For shops that only deliver in their own country (for example Walmart in the US): the buyer sends the order to a parcel forwarder's address in that country and the forwarder ships it on, or uses an international courier.

**Landed does not ship, hold, forward or insure anything, and does not endorse any listed service.** The buyer contracts with the service directly. Landed has **no affiliate deal** with any of them and is not paid to list them. Order on the page is type, then name. A test checks that the filter reads nothing a service could pay for.

## Files

| File | What it is |
|---|---|
| `data/forwarders.json` | The entries, each with sources and `checkedOn`, plus a `rejected` list with reasons |
| `public/ship-model.js` | Pure helpers (validate, filter, link checks) and all page copy. Imported by Node tests |
| `public/ship-to-me.html`, `public/ship-to-me.js` | The page. Every data string goes in with `textContent`; external links get `rel="noopener noreferrer nofollow"` and `target="_blank"`, and only if they are https on the service's own domains |
| `lib/forwarders.js` | Validates the data at load (bad entries are dropped) and exports `forwarderHandlers` for `GET /api/forwarders` |
| `test/forwarders.test.js` | Schema, filtering, link and injection checks, claim checks, handler |
| `public/styles.css` | Block marked `Ship to me page` at the end |

## Router patch (to apply by hand)

Until this is applied, the page shows the steps and safety advice but says the directory could not be loaded. In `lib/router.js`, next to the other imports:

```js
import { forwarderHandlers } from './forwarders.js';
```

and after the `partnerHandlers` line:

```js
// Delivery-services directory (ship-to-me.html): read-only GET /api/forwarders.
Object.assign(handlers, forwarderHandlers({ json, bad, throttle }));
```

It only answers GET (POST gets 405) and uses the shared `throttle` at 300 a day per client.

## How entries were checked (2026-12-16)

"Verified" means the key claims were read on the service's own domain on that date. Several big sites (MyUS, FedEx, UPS, DHL, India Post) refused or timed out on direct reading, so their claims were read from the search index's copy of their own pages; each source says so in its `via` field. Nothing was filled in from memory: anything not read says "Unknown in this pass". No prices are stored: each card links the service's own calculator or says to get a quote.

### Listed

| Service | Type | Domain | Key facts read | Sources |
|---|---|---|---|---|
| DHL Express | courier | dhl.com | KYC for every import into India, name must match the air waybill; receiver pays duty; OTP before payment, bit.ly links are a warning sign | dhl.com India KYC article, KYC Norms PDF, India fraud awareness page |
| FedEx | courier | fedex.com | KYC via kyc.fedex.com; recipient liable for duty; payment link by email/WhatsApp/SMS; SMS header FDXIND; seized-parcel call scam | fedex.com/en-in FAQ, duties page, report-fraud page |
| UPS | courier | ups.com | India KYC form authorising UPS Jet Air Express Pvt Ltd; shipper or receiver pays; held until paid | ups.com KYC form PDF, India customs page |
| Aramex | courier | aramex.com | KYC for imports into India; CIF basis; e-commerce not exempt; customer pays before release | aramex.com India customs page, conditions of carriage |
| India Post | courier (incoming) | indiapost.gov.in | EMS goes through customs; duty collected on delivery | Citizen's Charter, franchisee SOP |
| MyUS | forwarder (US) | myus.com | Sarasota FL suite; consolidates and forwards to India | myus.com about, India blog, shipping page |
| Planet Express | forwarder (US, UK) | planetexpress.com | Planet Express Inc.; CA, OR, FL, Warrington UK; ships duties unpaid; no claim without insurance; prohibited list | home page, terms |
| Shipito | forwarder (US, Austria, Japan) | shipito.com | India in ship-to list; calculator; prohibited and limited items | home, locations, prohibited items |
| Shop and Ship | forwarder (40+ countries incl. US, UK, UAE, DE, AU, CN, JP) | shopandship.com | Run by Aramex; India in destinations; S&S Protect add-on | home, our story |
| Stackry | forwarder (US) | stackry.com | Nashua NH; India in list; consolidation and repack; Shipment Value Protection | home page |

### Not listed

- **Borderlinx**: stopped operating in 2018 by several accounts; no restart notice found.
- **Hop Delivery (UAE)**: no service by that name could be found.
- **Parcel Monkey**: courier price comparison for a parcel you already hold; gives no address abroad.
- **India-side specialists**: none verified. Shoppre mainly ships out of India; Global Shopaholics and USGoBuy appeared only in search results and were not checked. Add them only after reading their own sites.

### Could not be verified

Legal entity names for MyUS, Shipito and Stackry; insurance terms for the couriers, MyUS, Shipito and Shop and Ship; who pays duty with MyUS, Shipito, Shop and Ship and Stackry (assume on arrival); India Post timing and fees; whether Shop and Ship's service is current (its footer year looked old).

## Safety guidance sources

DHL India fraud awareness, FedEx India report-fraud page, US FTC text-scam data and package-scam alert, Apple warranty country limit, and the India customs FAQ for IGST. Duty and IGST rates are not repeated on the page: it links to the Import to India page, which uses `docs/DUTY-SOURCES.md`.

## Re-check regularly

- Every 3 months: open each listed site, confirm it still serves India, that the prohibited items, insurance and customs pages still say what the card says, and update `checkedOn`.
- After any news of a forwarder closing, freezing parcels or a wave of complaints: set `verified` to false (the entry disappears) and add it to `rejected` with the reason.
- After each Indian Budget: the duty and IGST rates in `docs/DUTY-SOURCES.md`.
- Courier scam patterns change: re-read the DHL and FedEx fraud pages.
- To add a service: fill every field, add sources on its own domain, run `node --test test/forwarders.test.js`.
