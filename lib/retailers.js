import { classifySpecialist } from './specialists.js';
// Retailer classification from the listing's shop name or host. Everything here is an INFERENCE from the name and is
// shown as inferred. Return days and policy links are deliberately left empty: fill them in only after you have read
// each retailer's own policy page, and record the date you checked (see docs/DATA-SOURCES.md).
const BIG_MARKETPLACES = /\b(amazon|flipkart|ebay|noon|walmart marketplace|aliexpress)\b/i;
const CROSS_BORDER = /\b(aliexpress|temu|dhgate|banggood|shein|lightinthebox|gearbest)\b/i;
const WHOLESALE = /\b(alibaba|1688|made-in-china)\b/i;
// Price-comparison and deal sites list products but do not sell them: they are not shops.
export const AGGREGATORS = /\b(desidime|91mobiles|smartprix|pricebaba|mysmartprice|pricehistory|idealo|pricerunner|shopmania|nextag|google shopping|pricegrabber|dealsmagnet|dealtargaryen)\b/i;
const KNOWN_RETAILERS = /\b(poorvika|jiomart|snapdeal|paytm mall|sangeetha|imagine|iplanet|unicorn|apple authorised|apple store|bigbasket|nykaa|shoppers stop|lifestyle|westside|pantaloons|decathlon|hamleys|firstcry|pepperfry|urban ladder|ikea|home depot|lowe's|lowes|walmart\.com|kohl's|macy's|nordstrom|ebay|superkicks|myntra|ajio|nykaa|tata ?cliq|jd sports|sneakersnstuff|solebox|hibbett|finish line|zalando|asos|croma|reliance digital|vijay sales|best buy|bestbuy|currys|argos|mediamarkt|media markt|saturn|john lewis|target|sharaf dg|jumbo electronics|lulu|virgin megastore|b&h|b and h|walmart|costco|apple store|samsung store)\b/i;

export function classifyRetailer(shopName, brand) {
  const name = String(shopName || '').trim();
  const low = name.toLowerCase();
  const sp = classifySpecialist(name);
  if (sp) {
    return { sellerType: sp.kind === 'retailer' ? 'authorised_retailer' : 'resale_platform', buyerProtection: null, inferred: true, platformKind: sp.kind, conditionHint: sp.condition, specialist: sp.name,
      authenticity: sp.kind === 'resale_platform' || sp.kind === 'refurb_platform' ? "Platform's own claim. Not verified by Landed." : null, note: sp.note };
  }
  if (brand && new RegExp(`\\b${brand}\\b`, 'i').test(low)) {
    return { sellerType: 'brand_official', buyerProtection: null, inferred: true, note: `Shop name matches the brand "${brand}". Check that it is the brand's own store.` };
  }
  if (WHOLESALE.test(low)) return { sellerType: 'marketplace_third_party', buyerProtection: null, inferred: true, platformKind: 'wholesale', shipsFrom: 'CN', note: 'Wholesale marketplace. Prices usually need a minimum order, so it is not compared as a consumer price.' };
  if (CROSS_BORDER.test(low)) return { sellerType: 'marketplace_third_party', buyerProtection: null, inferred: true, platformKind: 'cross_border', shipsFrom: 'CN', note: 'Cross-border marketplace, usually shipped from China. Expect longer delivery and possible import duty. The authenticity of branded goods is not verified.' };
  if (BIG_MARKETPLACES.test(low)) return { sellerType: 'marketplace_unverified', buyerProtection: true, inferred: true, note: 'Major marketplace. The seller behind this listing is not verified and could be a third party.' };
  if (KNOWN_RETAILERS.test(low)) return { sellerType: 'authorised_retailer', buyerProtection: null, inferred: true, note: 'Established retailer, inferred from its name. Check that it is an authorised seller of this brand.' };
  return { sellerType: null, buyerProtection: null, inferred: false, note: null };
}
