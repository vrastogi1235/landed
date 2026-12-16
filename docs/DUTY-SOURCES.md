# Duty and tax sources

**These are estimates, not a customs ruling.** Real duty depends on the exact HS code, the country where the item was made, its value and the day it is imported. Landed shows every duty and tax line as an estimate with its basis in the note.

**Not included anywhere:** brokerage or customs clearance fees, carrier handling or advancement charges, US state and local sales tax, anti-dumping and countervailing duties, origin-specific extra tariffs (for example US Section 301 or 232 duties), excise goods (alcohol, tobacco, vaping, perfume rules), gifts, and multi-item parcels (one item per offer is assumed).

The data lives in `lib/landed.js` (`DUTY_TABLE`, built from `DEST`). "Verified" means the figure was read on an official government page on the date shown. "No" means it is a conservative estimate from tariff knowledge that was **not** confirmed from an official source in this pass; check it before relying on it. All figures were read on **2026-12-16** (the research was cut short by a search quota, so many category rates remain unverified).

## How the calculation works

- Duty = rate x (goods + shipping), except US where customs value excludes international freight (goods only).
- Tax = rate x (goods + shipping + duty).
- Domestic purchase: no duty, tax already inside the price.
- `dutiesIncluded`: no duty or tax added; the note says Landed cannot check it.
- Low-value rules compare the **goods value** (not shipping) against the threshold, in the destination currency.

## Low-value (de minimis) and online VAT rules

| Destination | Rule | Verified | Source | Read |
|---|---|---|---|---|
| GB | No customs duty on non-excise goods worth £135 or less. Seller (or marketplace) charges UK VAT at checkout for consignments of £135 or less; above £135 normal import VAT and duty apply. The £135 customs relief is planned to end by March 2029. | Yes | https://www.gov.uk/goods-sent-from-abroad/tax-and-duty , https://www.gov.uk/guidance/vat-and-overseas-goods-sold-to-customers-in-the-uk-using-online-marketplaces | 2026-12-16 |
| DE (EU) | The €150 duty exemption ended 1 Jul 2026. A temporary flat €3 customs duty per item applies to parcels up to €150 until 1 Jul 2028 (Council Regulation (EU) 2026/382). Import VAT is due from the first euro; IOSS lets the seller collect it at checkout up to €150. | Yes (€3 rule); VAT collection detail not re-read | https://taxation-customs.ec.europa.eu/news/guidance-and-legal-text-temporary-flat-fee-low-value-imports-which-will-apply-until-1-july-2028-2026-06-08_en | 2026-12-16 |
| US | Duty-free de minimis ($800) suspended for all countries from 29 Aug 2025 (EO 14324, continued by EO 14388); statutory repeal 1 Jul 2027. So every parcel is dutiable. | Yes | https://www.cbp.gov/sites/default/files/2025-08/factsheet_suspension_of_duty-free_de_minimis_treatment.pdf , https://www.whitehouse.gov/presidential-actions/2025/07/suspending-duty-free-de-minimis-treatment-for-all-countries/ | 2026-12-16 |
| IN | No general low-value relief modelled. Gifts by courier or post are dutiable at full rates. A waiver when duty payable is under Rs 100 is cited (Notification 21/2002-Cus) but only from a secondary source, so it is **not** applied. | No | https://chennaicustoms.gov.in/wp-content/uploads/2025/10/Faq.pdf | 2026-12-16 |
| AE | Sources conflict (AED 1,000 courier threshold, AED 300 in Dubai, AED 3,000 traveller VAT relief). **Not** applied. | No | https://mof.gov.ae/en/public-finance/tax/vat/ | 2026-12-16 |

## Tax rates

| Destination | Tax | Rate | Verified | Source | Read |
|---|---|---|---|---|---|
| GB | VAT | 20% | Yes | https://www.trade-tariff.service.gov.uk/commodities/8517130000 | 2026-12-16 |
| DE | VAT | 19% | No (standard German rate, not re-read on an official page) | https://www.zoll.de/ | 2026-12-16 |
| US | Sales tax | 0% (not added; varies by state) | No | n/a | 2026-12-16 |
| IN | IGST | 18% | Yes (Chennai Customs FAQ, Oct 2025; effect of later GST changes not confirmed) | https://chennaicustoms.gov.in/wp-content/uploads/2025/10/Faq.pdf | 2026-12-16 |
| AE | VAT | 5% | No (consistent across secondary sources only) | https://mof.gov.ae/en/public-finance/tax/vat/ | 2026-12-16 |

## Duty rates by destination and category

Categories not listed for a destination use that destination's `general` row.

| Dest | Category | Duty | Basis | Verified | Source | Read |
|---|---|---|---|---|---|---|
| GB | general | 4% | typical UK tariff band | No | https://www.trade-tariff.service.gov.uk/find_commodity | 2026-12-16 |
| GB | smartphones | 0% | UK tariff 8517 13 00 00 | Yes | https://www.trade-tariff.service.gov.uk/commodities/8517130000 | 2026-12-16 |
| GB | laptops and tablets | 0% | 8471 30 | No | https://www.trade-tariff.service.gov.uk/find_commodity | 2026-12-16 |
| GB | audio devices | 2% | 8518 30 | No | same | 2026-12-16 |
| GB | watches | 4% | 9102 | No | same | 2026-12-16 |
| GB | cameras | 0% | 8525 89 | No | same | 2026-12-16 |
| GB | game consoles | 0% | 9504 50 | No | same | 2026-12-16 |
| GB | TVs | 14% | 8528 72 subheadings | Yes | https://www.trade-tariff.service.gov.uk/commodities/8528722000 | 2026-12-16 |
| GB | footwear | 16% | 6404 11 00 00 (sports footwear) | Yes | https://www.trade-tariff.service.gov.uk/commodities/6404110000 | 2026-12-16 |
| GB | clothing | 12% | chapters 61/62 | No | https://www.trade-tariff.service.gov.uk/find_commodity | 2026-12-16 |
| GB | small appliances | 2% | 8509/8516 | No | same | 2026-12-16 |
| DE | general | 4% | typical EU tariff | No | https://ec.europa.eu/taxation_customs/dds2/taric/taric_consultation.jsp | 2026-12-16 |
| DE | smartphones | 0% | 8517 13 | No | same | 2026-12-16 |
| DE | laptops and tablets | 0% | 8471 30 | No | same | 2026-12-16 |
| DE | audio devices | 2% | 8518 30 (secondary sources say 0% to 2.5%) | No | same | 2026-12-16 |
| DE | watches | 4.5% | 9102 | No | same | 2026-12-16 |
| DE | cameras | 0% | 8525 89 | No | same | 2026-12-16 |
| DE | game consoles | 0% | 9504 50 | No | same | 2026-12-16 |
| DE | TVs | 14% | 8528 72 | No | same | 2026-12-16 |
| DE | footwear | 16.9% | 6404 11 | No | same | 2026-12-16 |
| DE | clothing | 12% | chapters 61/62 | No | same | 2026-12-16 |
| DE | small appliances | 2.7% | 8509/8516 | No | same | 2026-12-16 |
| US | general | 5% | typical MFN rate | No | https://hts.usitc.gov/ | 2026-12-16 |
| US | smartphones | 0% | 8517.13 | No | same | 2026-12-16 |
| US | laptops and tablets | 0% | 8471.30 | No | same | 2026-12-16 |
| US | audio devices | 4.9% | 8518.30 | No | same | 2026-12-16 |
| US | watches | 6.4% | 9102, conservative (real duty is partly per-item) | No | same | 2026-12-16 |
| US | cameras | 0% | 8525.89 | No | same | 2026-12-16 |
| US | game consoles | 0% | 9504.50 | No | same | 2026-12-16 |
| US | TVs | 5% | 8528.72 (some lines are Free) | No | same | 2026-12-16 |
| US | footwear | 20% | 6404.11 | No | same | 2026-12-16 |
| US | clothing | 16.5% | chapters 61/62 | No | same | 2026-12-16 |
| US | small appliances | 3.4% | 8509/8516 | No | same | 2026-12-16 |
| IN | all categories | 11% (10% basic duty + 10% social welfare surcharge on it), then 18% IGST: about 30.98% in total | personal imports, heading 9804 | Yes (from an official customs FAQ dated Oct 2025; Budget 2026 also set the 9804 tariff rate to 10%, seen only in secondary reports) | https://chennaicustoms.gov.in/wp-content/uploads/2025/10/Faq.pdf | 2026-12-16 |
| AE | all categories | 5% on CIF | GCC common tariff | No | https://mof.gov.ae/en/public-finance/tax/vat/ | 2026-12-16 |

## Known gaps

- US extra tariffs: after the Supreme Court struck down IEEPA tariffs (20 Feb 2026) and the Section 122 surcharge lapsed (24 Jul 2026), Section 301 duties of 10% or 12.5% reportedly apply to goods from about 60 economies. This was read only in law-firm summaries and depends on where the item was made, so it is not added; the US duty note warns about it.
- Smartwatches are classed as watches by keyword, although they are usually under 8517 62 (often 0%).
- Category is a keyword guess from the title when the offer has none.
