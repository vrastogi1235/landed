# Import to India: how the page works and where every rule comes from

Landed only shows legal routes: every option assumes the true price is declared and the duty is paid. Landed does not buy, ship, forward or clear goods.

## What the page does

1. The visitor types a product name or pastes a link. A link goes through `POST /api/resolve` (name read from the URL text), then `POST /api/compare` with `{ query, dest: 'IN' }`, with the same headers, limits and pass rules as the home page. A 402 `needsPlan` sends people to `/pricing.html`. "Which version?" questions are shown as buttons.
2. `importVerdict()` (in `public/import-model.js`, re-exported by `lib/importguide.js`) takes the compare response and picks:
   - the cheapest **trusted** new offer bought in India;
   - the cheapest **trusted** new offer from abroad, landed in INR with duty and IGST.
   "Trusted" is the server's own decision: a row in `winner` or `others` with `eligible` not false. The page never re-scores trust. A tie (within 0.5% or Rs 1) goes to India. Rows in another currency are skipped, never converted on the page.
3. An untrusted import is never recommended. If one is cheaper, it is shown as "Not recommended" with the server's reason.
4. Signed-out visitors get a gated response (only the cheapest trusted offer). The page says so and asks them to sign in on the home page; it never says "no import found" in that case.
5. `bestByCountry()` lists the best import option per seller country (trusted first, new before refurbished or used), with the landed cost lines, its status and the direct link.
6. `orderSteps()` gives the "How to order this" list for each import option.
7. `friendCarry()` and `friendText()` explain what a friend or relative who is really travelling would pay, using the shop price of an established shop abroad and the baggage allowance. The duty on any excess is not computed, because the current baggage rate was not read on an official page.

**Expect "No trusted import option found" often.** Live search results rarely confirm that a foreign shop ships to India or that the warranty is valid here, so the server does not mark imports as trusted. That is the honest answer, and the per-country list still shows each option with the reason.

## Sources (all read 2026-12-16)

| Claim | Verified | Source |
|---|---|---|
| Same baggage figures, duty charged on the value in excess of the allowance, laptop listed as its own entitlement | Yes | CBIC Guide for International Travellers, updated February 2026: https://www.cbic.gov.in/resources/htdocs-cbec/travellerguide_atithi.pdf |
| Baggage Rules, 2026 in force from 2 Feb 2026 (Notification 14/2026-Customs (N.T.)) | Yes | CBIC citizen measures FAQ 2026, hosted by Bangalore Customs: https://bangalorecustoms.gov.in/wp-content/uploads/2026/02/cco_faq_2026.pdf |
| Free allowance Rs 75,000 for a resident, tourist of Indian origin or foreigner on a non-tourist visa arriving other than by land; Rs 25,000 for a tourist of foreign origin; none by land | Yes | same, Q2 and Q12 |
| Allowances cannot be pooled between passengers | Yes | same, Q43 |
| One new laptop or notepad duty free per passenger aged 18 or over | Yes | same, Q44 |
| Whether the laptop is on top of the Rs 75,000 allowance | **No** | Not stated in Q44; reported only by secondary sources |
| Televisions excluded from the allowance (Annexure I) | Yes | same, Q3 and Q45 |
| Commercial quantities are not bona fide baggage, even on payment of duty | Yes | same, Q6 |
| Dutiable goods declared electronically on ICEGATE or Atithi (Form CBD-I), up to three days before arrival | Yes | same, Q34, Q35, Q37 |
| Duty rate on baggage above the allowance | **No** | Set by Notification 26/2016-Customs as amended by 04/2026-Customs (same FAQ, notification list). The rate itself was not read. |
| Personal imports under heading 9804: 10% tariff rate plus 10% social welfare surcharge on it, from 1 Apr 2026, gifts included | Yes | same FAQ, rate changes Q12 |
| IGST 18% on personal imports | Yes (Oct 2025 FAQ) | https://chennaicustoms.gov.in/wp-content/uploads/2025/10/Faq.pdf |
| Couriers charge duty plus handling and service fees that vary by courier | Yes (that fees exist; amounts not known) | CBIC FAQ 2026, courier Q12 |
| UAE tourist VAT refund: 18 or over, scheme shops only, minimum AED 250, 85% of VAT after AED 4.80 per tag, validate at departure within 90 days, goods must be in the traveller's possession when leaving | Yes | https://u.ae/en/information-and-services/finance-and-investment/taxation/vat/tax-refund-for-tourists |
| Apple may restrict iPhone warranty service to the country of original sale | Yes | https://www.apple.com/legal/warranty/products/ios-warranty-document-us.html |
| Recent US iPhone models are eSIM only (reported, not read on Apple's pages) | **No** | Check https://support.apple.com/specs/iphone for the exact model |
| UK and EU shops removing VAT for export | **No** | Seller policy, confirm at checkout |
| Postal route fees and timing | **No** | Ask India Post |
| Radio equipment compliance for personal imports | **No** | Ask the courier |
| US state sales tax not in listed prices | **No** | General knowledge |

## What the page will not do

It will not invent prices, savings or urgency. Every number on the page comes from the compare response or from a source above. A test (`test/importguide.test.js`) scans the files of this feature for advice that would understate value or hide what a parcel contains, and for em dashes.

## Next steps

- Read the current baggage duty rate (Notification 26/2016-Customs as amended) on cbic.gov.in and add it, so the friend estimate can show the duty on the excess.
- Record which foreign shops really ship to India (and their warranty terms) in `lib/retailers.js`, with the date read. Until then imports are rarely trusted.
- Re-check the 9804 rate and IGST after each Budget.
