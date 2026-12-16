// Category detection and a registry of specialist sellers, resale and refurbished platforms.
// Honesty rules: an entry only says what kind of seller it is and what condition it usually sells. Any authenticity or grading
// claim belongs to the platform, is shown as the platform's claim, and is NOT verified by Landed. A platform is counted as
// "seen" only when a listing from it actually came back from a source. Nothing here scrapes anything.
// First match wins, so the more specific entries come first (a "Nike T-shirt" is clothing, "Redmi Buds" is audio, "Redmi Pad" is a tablet).
export const CATEGORIES = [
  ['book', /\b(isbn|paperback|hardcover|hardback|kindle edition|audiobook|board book|97[89][- ]?\d[\d -]{8,14}\d)\b/i],
  ['clothing', /\b(jeans|t-?shirts?|tees?|shirts?|hoodies?|sweatshirts?|jackets?|trousers|pants|chinos|joggers|shorts|dress(es)?|kurtas?|sarees?|leggings|sweaters?|blazers?|skirts?|polo shirt|levi'?s? 5\d\d)\b/i],
  ['console', /\b(playstation|ps5|ps4|xbox|nintendo switch|switch (oled|lite)|steam deck|rog ally|legion go)\b/i],
  ['sneakers', /\b(sneakers?|trainers?|jordan|air force|air max|dunks?|yeezy|new balance|asics|converse|vans|nike|adidas|puma|salomon|on cloud)\b/i],
  ['tablet', /\b(ipad|tablet|galaxy tab|tab s\d+|tab a\d+|(xiaomi|redmi|oneplus|lenovo|honor) pad|fire hd|surface go)\b/i],
  ['watch', /\b(watch\d*|smartwatch|smart band|fitness band|mi band|rolex|omega|seiko|casio|g-shock|tissot|garmin|fossil|tag heuer)\b/i],
  ['audio', /\b(headphones?|earbuds?|earphones?|headset|neckband|airpods|buds\d*|wh-?1000\w*|wf-?1000\w*|quietcomfort|soundbar|speaker|nothing ear)\b/i],
  ['phone', /\b(iphone|galaxy [sazmf]\d+|pixel \d+|redmi|poco|oneplus|realme|smartphone|mobile phone|nothing phone)\b/i],
  ['laptop', /\b(laptops?|macbook|thinkpad|notebook|chromebook|ultrabook|xps|zenbook|vivobook|inspiron|ideapad|legion|rog|tuf gaming|omen|pavilion|spectre|aspire|predator|galaxy book\d*|yoga (slim|pro|\d)|surface (pro|laptop))\b/i],
  ['camera', /\b(camera|dslr|mirrorless|gopro|canon eos|eos r\d*|nikon z\d*|sony alpha|sony a7\w*|ilce-?\w+|fujifilm x-?\w+|lumix|instax|insta360|dji osmo|lens)\b/i],
  ['tv', /\b(tv|television|oled|qled|bravia|crystal (4k|uhd))\b/i],
  ['appliance', /\b(dyson v\d+|stick vacuum|robot vacuum|air ?fryer|refrigerator|fridge|washing machine|washer|dryer|microwave|oven|dishwasher|air conditioner|split ac|window ac|\d(\.\d)? ton|vacuum|mixer grinder|mixer|blender|juicer|kettle|induction|water purifier|air purifier|geyser|water heater|chimney|steam iron|dry iron|toaster|coffee (machine|maker)|espresso|instant pot|pressure cooker)\b/i],
  ['toy', /\b(lego|building set|action figure|board game|puzzle)\b/i],
];
export const detectCategory = (text, hint) => (CATEGORIES.find(([, re]) => re.test(String(text || '')))?.[0]) || (hint && hint !== 'other' ? hint : 'general');

// kind: refurb_platform | resale_platform | retailer | marketplace.  condition: what it usually lists when the title does not say.
export const SPECIALISTS = [
  { name: 'Cashify', domain: 'cashify.in',  match: /cashify/i, countries: ['IN'], categories: ['phone', 'laptop', 'audio', 'watch'], kind: 'refurb_platform', condition: 'refurbished', note: 'Sells refurbished and used devices. Grading and warranty are set by the platform.' },
  { name: 'Back Market', domain: 'backmarket.com',  match: /back[ -]?market/i, countries: ['US', 'GB', 'DE', 'AE', 'IN'], categories: ['phone', 'laptop', 'audio', 'console', 'camera'], kind: 'refurb_platform', condition: 'refurbished', note: 'Refurbished marketplace. Grading and warranty are set by each seller and the platform.' },
  { name: 'Swappa', domain: 'swappa.com',  match: /swappa/i, countries: ['US'], categories: ['phone', 'laptop', 'audio', 'console'], kind: 'refurb_platform', condition: 'used', note: 'Used-device marketplace between individuals.' },
  { name: 'Gazelle', domain: 'gazelle.com',  match: /gazelle/i, countries: ['US'], categories: ['phone', 'laptop'], kind: 'refurb_platform', condition: 'refurbished', note: 'Refurbished devices. Terms are the platform\'s own.' },
  { name: 'musicMagpie', domain: 'musicmagpie.co.uk',  match: /music ?magpie/i, countries: ['GB'], categories: ['phone', 'console', 'laptop'], kind: 'refurb_platform', condition: 'refurbished', note: 'Refurbished and used. Terms are the platform\'s own.' },
  { name: 'Decluttr', domain: 'decluttr.com',  match: /decluttr/i, countries: ['GB', 'US'], categories: ['phone', 'console', 'camera'], kind: 'refurb_platform', condition: 'refurbished', note: 'Refurbished and used. Terms are the platform\'s own.' },
  { name: 'MPB', domain: 'mpb.com',  match: /\bmpb\b/i, countries: ['GB', 'US', 'DE'], categories: ['camera'], kind: 'refurb_platform', condition: 'used', note: 'Used camera gear with the platform\'s own grading.' },
  { name: 'KEH', domain: 'keh.com',  match: /\bkeh\b/i, countries: ['US'], categories: ['camera'], kind: 'refurb_platform', condition: 'used', note: 'Used camera gear with the platform\'s own grading.' },
  { name: 'Chrono24', domain: 'chrono24.com',  match: /chrono ?24/i, countries: ['US', 'GB', 'DE', 'AE', 'IN'], categories: ['watch'], kind: 'resale_platform', condition: 'used', note: 'Marketplace of third-party watch dealers. Authenticity services, where offered, are the platform\'s own.' },
  { name: 'Culture Circle', domain: 'culture-circle.com',  match: /culture[ -]?circle/i, countries: ['IN'], categories: ['sneakers'], kind: 'resale_platform', condition: 'new', note: 'Sneaker resale platform. Any authentication is the platform\'s own claim, not verified by Landed.' },
  { name: 'VegNonVeg', domain: 'vegnonveg.com',  match: /veg[ -]?non[ -]?veg/i, countries: ['IN'], categories: ['sneakers'], kind: 'retailer', condition: 'new', note: 'Sneaker retailer and reseller. Check the listing for whether the pair is new or pre-owned.' },
  { name: 'StockX', domain: 'stockx.com',  match: /stockx/i, countries: ['US', 'GB', 'DE', 'AE', 'IN'], categories: ['sneakers', 'watch'], kind: 'resale_platform', condition: 'new', note: 'Resale marketplace. Its authentication is the platform\'s own claim, not verified by Landed.' },
  { name: 'GOAT', domain: 'goat.com',  match: /\bgoat\b/i, countries: ['US', 'GB', 'DE', 'AE', 'IN'], categories: ['sneakers'], kind: 'resale_platform', condition: 'new', note: 'Resale marketplace. Its authentication is the platform\'s own claim, not verified by Landed.' },
  { name: 'Flight Club', domain: 'flightclub.com',  match: /flight[ -]?club/i, countries: ['US'], categories: ['sneakers'], kind: 'resale_platform', condition: 'new', note: 'Consignment sneaker store. Its authentication is its own claim.' },
  { name: 'Stadium Goods', domain: 'stadiumgoods.com',  match: /stadium[ -]?goods/i, countries: ['US'], categories: ['sneakers'], kind: 'resale_platform', condition: 'new', note: 'Consignment sneaker store. Its authentication is its own claim.' },
  { name: 'END.', domain: 'endclothing.com',  match: /\bend\.? clothing|\bend\.(com)?\b/i, countries: ['GB', 'DE', 'US'], categories: ['sneakers'], kind: 'retailer', condition: 'new', note: 'Fashion and sneaker retailer.' },
  { name: 'Foot Locker', domain: 'footlocker.com',  match: /foot[ -]?locker/i, countries: ['US', 'GB', 'DE', 'AE'], categories: ['sneakers'], kind: 'retailer', condition: 'new', note: 'Sneaker retailer.' },
  { name: 'SNIPES', domain: 'snipes.com',  match: /snipes/i, countries: ['DE', 'US', 'AE'], categories: ['sneakers'], kind: 'retailer', condition: 'new', note: 'Sneaker retailer.' },
];

export const classifySpecialist = (shopName) => SPECIALISTS.find((s) => s.match.test(String(shopName || ''))) || null;

// For the page: which specialists exist for this category in these markets, and which ones a source actually returned.
export function specialistCoverage(category, markets, seenShopNames = []) {
  const list = SPECIALISTS.filter((s) => s.categories.includes(category) && s.countries.some((c) => markets.includes(c)));
  return list.map((s) => ({ name: s.name, kind: s.kind, countries: s.countries.filter((c) => markets.includes(c)), seen: seenShopNames.some((n) => s.match.test(n)) }));
}

// A pasted link's host (for example culture-circle.com) tells us which platform the product was found on.
export const specialistByHost = (host) => SPECIALISTS.find((x) => x.match.test(String(host || ''))) || null;
