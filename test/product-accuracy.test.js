import test from 'node:test';
import assert from 'node:assert/strict';
import { parseProduct, matchListing, groupListings, extractStorage } from '../lib/product.js';
import { parseProductLink } from '../lib/linkparse.js';
import { detectCategory } from '../lib/specialists.js';

// Every title, ISBN, model code and URL below is a TEST FIXTURE shaped like a real marketplace listing. Made up, never shown in the app.
// Each row: [what the shopper typed, a listing title, the group it must land in].
// "exact" rows check recall; every other row checks precision (it must NOT be ranked as the product).
const CASES = {
  laptop: [
    ['Apple MacBook Air 13 inch M3 16GB 512GB', 'Apple 2024 MacBook Air 13-inch Laptop with M3 chip: 13.6-inch Liquid Retina Display, 16GB Unified Memory, 512GB SSD Storage', 'exact'],
    ['Apple MacBook Air 13 inch M3 16GB 512GB', 'Apple MacBook Air 15-inch M3 16GB 512GB SSD', 'variant'],
    ['Apple MacBook Air 13 inch M3 16GB 512GB', 'Apple MacBook Air 13 inch M2 16GB RAM 512GB SSD', 'variant'],
    ['Apple MacBook Air 13 inch M3 16GB 512GB', 'Apple MacBook Air 13 inch M3 8GB RAM 512GB SSD', 'variant'],
    ['Apple MacBook Air 13 inch M3 16GB 512GB', 'Apple MacBook Pro 14 inch M3 16GB 512GB', 'variant'], // a sibling model is shown as another variant, never ranked
    ['Dell XPS 13 Core Ultra 7 32GB 1TB', 'Dell XPS 13 9340 Laptop, Intel Core Ultra 7 155H, 32GB RAM, 1TB SSD, 13.4 inch', 'exact'],
    ['Dell XPS 13 Core Ultra 7 32GB 1TB', 'Dell XPS 13 Intel Core Ultra 5 32GB RAM 1TB SSD', 'variant'],
    ['Dell XPS 13 Core Ultra 7 32GB 1TB', 'Laptop Sleeve for Dell XPS 13', 'rejected'],
  ],
  tv: [
    ['Samsung 55 inch QLED 4K Q60D Smart TV', 'Samsung 138 cm (55 inches) Q60D QLED 4K Smart TV', 'exact'],
    ['Samsung 55 inch QLED 4K Q60D Smart TV', 'Samsung 65 inch QLED 4K Q60D Smart TV', 'variant'],
    ['Samsung 55 inch QLED 4K Q60D Smart TV', 'Samsung Q60D QLED 4K Tizen TV', 'variant'],
    ['Samsung 55 inch QLED 4K Q60D Smart TV', 'Samsung 55 inch Q70D QLED 4K TV', 'rejected'],
    ['Samsung 55 inch QLED 4K Q60D Smart TV', 'Samsung 55" Q60D Crystal LED TV', 'variant'],
    ['Samsung 55 inch QLED 4K Q60D Smart TV', 'Wall Mount Bracket for Samsung 55 inch Q60D', 'rejected'],
  ],
  tablet: [
    ['Apple iPad Air 11 inch M2 Wi-Fi 128GB', 'Apple iPad Air 11-inch (M2): Liquid Retina Display, 128GB, Wi-Fi 6E, Blue', 'exact'],
    ['Apple iPad Air 11 inch M2 Wi-Fi 128GB', 'Apple iPad Air 11-inch M2 Wi-Fi + Cellular 128GB', 'variant'],
    ['Apple iPad Air 11 inch M2 Wi-Fi 128GB', 'Apple iPad Air 13-inch M2 Wi-Fi 128GB', 'variant'],
    ['Apple iPad Air 11 inch M2 Wi-Fi 128GB', 'Apple iPad 11 inch Wi-Fi 128GB', 'variant'],
  ],
  watch: [
    ['Apple Watch Series 10 46mm GPS', 'Apple Watch Series 10 GPS 46mm Jet Black Aluminium Case with Black Sport Band - M/L', 'exact'],
    ['Apple Watch Series 10 46mm GPS', 'Apple Watch Series 10 GPS + Cellular 46mm Aluminium Case', 'variant'],
    ['Apple Watch Series 10 46mm GPS', 'Apple Watch Series 10 GPS 42mm Rose Gold Aluminium Case', 'variant'],
    ['Apple Watch Series 10 46mm GPS', 'Apple Watch Series 9 GPS 45mm Midnight Aluminium Case', 'rejected'],
    ['Apple Watch Series 10 46mm GPS', 'Sport Band for Apple Watch Series 10 46mm', 'rejected'],
    ['Samsung Galaxy Watch 7 44mm', 'Samsung Galaxy Watch7 (44mm, Green, Bluetooth)', 'exact'],
  ],
  audio: [
    ['Sony WH-1000XM5 Black', 'Sony WH1000XM5/B Wireless Industry Leading Noise Canceling Headphones, Black', 'exact'],
    ['Sony WH-1000XM5 Black', 'SONY WH 1000 XM5 Over-Ear Headphones', 'exact'],
    ['Sony WH-1000XM5 Black', 'Sony WH-1000XM4 Wireless Noise Cancelling Headphones Black', 'variant'],
    ['Sony WH-1000XM5 Black', 'Replacement Ear Pads for Sony WH-1000XM5', 'rejected'],
    ['Sony WH-1000XM5 Black', 'Sony WH-1000XM5 Wireless Headphones Silver', 'colour'],
    ['Apple AirPods Pro 2nd Generation', 'Apple AirPods Pro (2nd Generation) with MagSafe Charging Case (USB-C)', 'exact'],
    ['Apple AirPods Pro 2nd Generation', 'Apple AirPods 4 with Active Noise Cancellation', 'rejected'],
    ['Apple AirPods Pro', 'Apple AirPods Pro 2 Wireless Earbuds', 'variant'],
    ['Samsung Galaxy Buds3 Pro', 'Samsung Galaxy Buds 3 Pro (Silver)', 'exact'],
  ],
  camera: [
    ['Sony Alpha 7 IV Body', 'Sony Alpha 7 IV Full-Frame Mirrorless E-mount Camera Body Only', 'exact'],
    ['Sony Alpha 7 IV Body', 'Sony Alpha 7 IV Mirrorless Camera with 28-70mm Zoom Lens Kit', 'variant'],
    ['Sony Alpha 7 IV Body', 'Sony Alpha 7 IV Mirrorless Camera', 'variant'],
    ['Canon EOS R50 with 18-45mm kit', 'Canon EOS R50 Mirrorless Camera RF-S18-45mm IS STM Kit', 'exact'],
    ['Canon EOS R50 with 18-45mm kit', 'Canon EOS R50 Mirrorless Camera Body', 'variant'],
    ['Canon EOS R50 with 18-45mm kit', 'Canon EOS R50 with RF-S 55-210mm Lens', 'variant'],
  ],
  console: [
    ['Sony PS5 Slim Digital Edition', 'Sony PlayStation 5 Slim Console Digital Edition 1TB', 'exact'],
    ['Sony PS5 Slim Digital Edition', 'PlayStation 5 Slim Console (Disc Edition)', 'variant'],
    ['Sony PS5 Slim Digital Edition', 'PS5 Pro Digital Edition 2TB', 'variant'],
    ['Sony PS5 Slim Digital Edition', 'DualSense Wireless Controller for PS5', 'rejected'],
    ['Nintendo Switch OLED Model', 'Nintendo Switch OLED Model with White Joy-Con', 'exact'],
    ['Nintendo Switch OLED Model', 'Nintendo Switch Lite Turquoise', 'variant'],
    ['Nintendo Switch', 'Nintendo Switch 2 Console', 'variant'],
    ['Xbox Series X', 'Microsoft Xbox Series S 512GB', 'rejected'],
  ],
  appliance: [
    ['Philips Air Fryer HD9252/90 4.1L', 'Philips Airfryer HD9252/90, 4.1 Litre, 1400W, Rapid Air Technology', 'exact'],
    ['Philips Air Fryer HD9252/90 4.1L', 'Philips Air Fryer HD9200/90 4.1L', 'variant'],
    ['Philips Air Fryer HD9252/90 4.1L', 'Philips Essential Air Fryer 4.1L', 'variant'],
    ['Prestige Iris 750W Mixer Grinder', 'Prestige Iris 750 Watt Mixer Grinder with 3 Stainless Steel Jars', 'exact'],
    ['Prestige Iris 750W Mixer Grinder', 'Prestige Iris 500W Mixer Grinder', 'variant'],
    ['LG 8 kg Front Load Washing Machine FHM1408BDL', 'LG 8 Kg 5 Star Inverter Front Load Washing Machine (FHM1408BDL, Middle Black)', 'exact'],
    ['LG 8 kg Front Load Washing Machine FHM1408BDL', 'LG 9 kg Front Load Washing Machine FHM1409BDL', 'variant'],
  ],
  clothing: [
    ["Levi's Men's 511 Slim Fit Jeans W32 L32", 'Levis Mens 511 Slim Fit Jeans 32W x 32L Blue', 'exact'],
    ["Levi's Men's 511 Slim Fit Jeans W32 L32", "Levi's 511 Slim Fit Jeans W34 L32", 'variant'],
    ["Levi's Men's 511 Slim Fit Jeans W32 L32", "Levi's Men's 512 Slim Taper Jeans W32 L32", 'rejected'],
    ["Levi's 501 Original Fit Jeans", "Levi's Men's 501 Original Fit Jeans, Dark Stonewash", 'exact'],
    ["Levi's 501 Original Fit Jeans", "Levi's Men's 505 Regular Fit Jeans", 'rejected'],
    ['Nike Dri-FIT Running T-Shirt Size M', 'Nike Dri-FIT Running T-Shirt (L)', 'variant'],
    ['Nike Dri-FIT Running T-Shirt Size M', 'Nike Dri-FIT Running Long-Sleeve T-Shirt Size M', 'exact'],
  ],
  book: [
    ['The Example Habit Book by A. Writer Paperback ISBN 9780306406157', 'The Example Habit Book (Paperback) ISBN-10: 0306406152', 'exact'],
    ['The Example Habit Book by A. Writer Paperback ISBN 9780306406157', 'The Example Habit Book Hardcover ISBN 9780306406164', 'variant'],
    ['The Example Habit Book by A. Writer Paperback ISBN 9780306406157', 'The Example Habit Book Paperback by A. Writer', 'variant'],
    ['The Example Habit Book Paperback', 'The Example Habit Book, Hardcover', 'variant'],
    ['The Example Habit Book Paperback', 'Another Example Book Paperback', 'rejected'],
  ],
  general: [
    ['LEGO Technic Ferrari Daytona SP3 42143', 'LEGO 42143 Technic Ferrari Daytona SP3 Building Set', 'exact'],
    ['LEGO Technic Ferrari Daytona SP3 42143', 'LEGO Technic 42141 McLaren Formula 1', 'rejected'],
    ['LEGO Technic Ferrari Daytona SP3 42143', 'LED Light Kit for LEGO 42143, compatible', 'rejected'],
    ['Stanley Quencher H2.0 40oz', 'Stanley Quencher H2.0 FlowState Tumbler 40 oz, Rose Quartz', 'exact'],
    ['Stanley Quencher H2.0 40oz', 'Stanley Quencher H2.0 FlowState Tumbler 30 oz', 'variant'],
    ['Stanley Quencher H2.0 40oz', 'Stanley IceFlow Flip Straw 40oz', 'rejected'],
  ],
  phone: [
    ['Samsung Galaxy S25 Ultra SM-S938B 256GB', 'Samsung Galaxy S25 Ultra SM-S938BZKDINS 256GB Titanium Black', 'exact'],
    ['Samsung Galaxy S25 Ultra SM-S938B 256GB', 'Samsung Galaxy S25 Ultra 256GB', 'variant'],
    ['Samsung Galaxy S25 12GB 256GB', 'Samsung Galaxy S25 (8GB RAM, 256GB Storage)', 'variant'],
  ],
};

for (const [cat, rows] of Object.entries(CASES)) {
  test(`accuracy, ${cat}: exact only when it is the same product, everything else kept apart`, () => {
    for (const [q, title, want] of rows) assert.equal(matchListing(parseProduct(q), title).group, want, `"${q}" vs "${title}"`);
  });
}

test('model codes match however the shop writes them, and a variant label says what differs', () => {
  const p = parseProduct('Sony WH-1000XM5');
  for (const t of ['Sony WH1000XM5', 'Sony WH-1000XM5/B', 'Sony WH 1000 XM5 headphones']) assert.equal(matchListing(p, t).group, 'exact', t);
  assert.equal(matchListing(p, 'Sony WH-1000XM4').label, '1000XM4');
  const tv = matchListing(parseProduct('Samsung 55 inch QLED Q60D TV'), 'Samsung 65" QLED Q60D TV');
  assert.deepEqual([tv.group, tv.label], ['variant', '65 inch']);
  assert.equal(matchListing(parseProduct('Apple Watch Series 10 46mm GPS'), 'Apple Watch Series 10 46mm GPS + Cellular').label, 'GPS + Cellular');
});

test('attribute reading: laptop RAM above 24GB, a size before its label, and the phone key is unchanged', () => {
  assert.deepEqual(extractStorage('32GB RAM 1TB SSD'), { storage: 1024, ram: 32 });
  assert.deepEqual(extractStorage('RAM 16GB, ROM 256GB'), { storage: 256, ram: 16 });
  assert.deepEqual(extractStorage('16GB RAM 512GB'), { storage: 512, ram: 16 });
  const p = parseProduct('Apple MacBook Air 13 inch M3 16GB 512GB');
  assert.deepEqual([p.kind, p.attrs.cpu, p.ramGB, p.storageGB, p.attrs.inches[0], p.core], ['laptop', 'm3', 16, 512, 13, ['macbook', 'air']]);
  assert.notEqual(parseProduct('Samsung 55 inch QLED Q60D TV').key, parseProduct('Samsung 65 inch QLED Q60D TV').key); // price history never merges sizes
  assert.equal(parseProduct('Galaxy S25+ 256GB').variants.join(), 'plus');
  assert.deepEqual(parseProduct('Apple iPad Air Wi-Fi + Cellular 128GB').variants, ['air']); // a spaced "+" is not the Plus model
});

test('query silent on a price-defining attribute: listings that disagree are split into variants, never ranked together', () => {
  const L = (title, price) => ({ title, price, currency: 'INR', retailerName: 'Shop ' + price });
  const g = groupListings(parseProduct('Samsung QLED Q60D TV'), [L('Samsung 55 inch QLED Q60D TV', 50000), L('Samsung 65 inch QLED Q60D TV', 80000), L('Samsung QLED Q60D TV', 60000)]);
  assert.equal(g.exact.length, 0);
  assert.deepEqual(g.variant.map((l) => l.variantLabel).sort(), ['55 inch', '65 inch', 'screen size not stated']);
  const one = groupListings(parseProduct('Samsung QLED Q60D TV'), [L('Samsung 55 inch QLED Q60D TV', 50000), L('Samsung 55" QLED Q60D Smart TV', 51000)]);
  assert.equal(one.exact.length, 2); // all listings agree: nothing to split
});

test('category detection covers the new categories, most specific first', () => {
  const C = [['Nike Dri-FIT Running T-Shirt', 'clothing'], ["Levi's 501 Original Fit", 'clothing'], ['Redmi Pad SE 128GB', 'tablet'], ['Apple iPad Air M2', 'tablet'],
    ['Samsung Galaxy Watch7 44mm', 'watch'], ['Redmi Buds 5 Pro', 'audio'], ['Sony WH-1000XM5', 'audio'], ['Nintendo Switch OLED', 'console'], ['Lenovo Legion Go', 'console'],
    ['Nikon Z6 III Body', 'camera'], ['Philips Air Fryer HD9252', 'appliance'], ['LG 8 kg Washing Machine', 'appliance'], ['Atomic Example Paperback', 'book'],
    ['Book 9780306406157', 'book'], ['LEGO Technic 42143', 'toy'], ['Samsung Galaxy S25 256GB', 'phone'], ['Nike Air Jordan 1 Retro High', 'sneakers'], ['Some Gadget', 'general']];
  for (const [t, want] of C) assert.equal(detectCategory(t), want, t);
});

// [pasted link, expected name guess ('' = cannot tell from this link), expected retailer id]
const LINKS = [
  ['https://www.amazon.in/Samsung-Galaxy-Ultra-Titanium-Storage/dp/B0DSKMKJV5/ref=sr_1_3?crid=X&tag=abc-21', 'Samsung Galaxy Ultra Titanium Storage', 'B0DSKMKJV5'],
  ['https://www.amazon.com/dp/B0BXYZ1234?th=1', '', 'B0BXYZ1234'],
  ['amazon.in/Sony-WH-1000XM5/dp/B09XS7JWHH', 'Sony WH 1000XM5', 'B09XS7JWHH'],
  ['https://www.flipkart.com/sony-wh-1000xm5-bluetooth-headset/p/itm6a8a0e8c0b1e9?pid=ACCGFYZ4H4ZQ8ZGB&lid=x', 'sony wh 1000xm5 bluetooth headset', 'ACCGFYZ4H4ZQ8ZGB'],
  ['https://www.ebay.com/itm/Sony-WH-1000XM5-Wireless-Headphones-Black/126543219876?hash=item1', 'Sony WH 1000XM5 Wireless Headphones Black', '126543219876'],
  ['https://www.ebay.co.uk/itm/126543219876', '', '126543219876'],
  ['https://www.aliexpress.com/item/1005006543210987.html?spm=a2g0o', '', '1005006543210987'],
  ['https://www.myntra.com/jeans/levis/levis-men-511-slim-fit-jeans/23456789/buy', 'levis men 511 slim fit jeans', '23456789'],
  ['https://www.ajio.com/levis-men-501-original-fit-jeans/p/469123456_blue', 'levis men 501 original fit jeans', '469123456'],
  ['https://www.nykaa.com/example-brand-matte-lipstick-shade-12/p/1234567?skuId=1234567', 'example brand matte lipstick shade 12', '1234567'],
  ['https://www.walmart.com/ip/Apple-AirPods-Pro-2nd-Generation/5689919121', 'Apple AirPods Pro 2nd Generation', '5689919121'],
  ['https://www.bestbuy.com/site/sony-playstation-5-slim-console-digital-edition-white/6566040.p?skuId=6566040', 'sony playstation 5 slim console digital edition white', '6566040'],
  ['https://www.currys.co.uk/products/sony-wh1000xm5-wireless-bluetooth-headphones-black-10239421.html', 'sony wh1000xm5 wireless bluetooth headphones black', '10239421'],
  ['https://www.apple.com/en-in/shop/buy-iphone/iphone-16-pro', 'iphone 16 pro', null],
  ['https://www.samsung.com/in/smartphones/galaxy-s25-ultra/buy/?utm_source=x', 'galaxy s25 ultra', null],
  ['https://www.culture-circle.com/products/all/converse-chuck-70-low-isabel-marant-vanilla-white', 'converse chuck 70 low isabel marant vanilla white', null],
  ['https://shop.example.de/de-de/produkte/k%C3%A4rcher-k5-hochdruckreiniger', 'kärcher k5 hochdruckreiniger', null],
  ['https://www.amazon.in/s?k=sony+wh-1000xm5', 'sony wh-1000xm5', null],
  ['https://www.myntra.com/23456789', '', '23456789'],
  ['https://amzn.to/3xYz12', '', null],
];

test('pasted links: a clean name from the URL text, ids kept, tracking dropped, and a clear "cannot tell" instead of garbage', () => {
  for (const [u, name, id] of LINKS) {
    const r = parseProductLink(u);
    assert.equal(r.nameGuess, name, u); assert.equal(r.retailerId, id, u);
    assert.ok(!/utm_|tag=|crid|spm|hash=/.test(r.url), u);
    if (!name) assert.match(r.note, /cannot|short link/i, u);
  }
  assert.equal(parseProductLink('javascript:alert(1)'), null);
  assert.equal(parseProductLink('https://example.com/p/%E0%A4%ZZ-bad-encoding').nameGuess, '%E0%A4%ZZ bad encoding'); // bad percent-encoding does not throw
  assert.equal(parseProductLink('https://www.flipkart.com/aurora-x2-wireless/p/itm123?pid=ABC').retailerId, 'ABC');
});
