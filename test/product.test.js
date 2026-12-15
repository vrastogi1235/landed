import test from 'node:test';
import assert from 'node:assert/strict';
import { parseProduct, matchListing, groupListings, summariseVariants, storagesFound, extractStorage } from '../lib/product.js';
import { classifyRetailer } from '../lib/retailers.js';

// Titles below are TEST FIXTURES shaped like marketplace titles. They are never shown in the app.
const slug = 'Samsung-Galaxy-S25-Ultra-5G-AI-Smartphone-Titanium-Silverblue-12GB-512GB';

test('product parser: brand, model, variant, network, storage, RAM, colour from a URL slug', () => {
  const p = parseProduct(slug);
  assert.deepEqual([p.brand, p.core, p.variants, p.network, p.storageGB, p.ramGB], ['samsung', ['galaxy', 's25', 'ultra'], ['ultra'], '5g', 512, 12]);
  assert.ok(p.colours.includes('titanium')); assert.equal(p.category, 'phone'); assert.equal(p.key, 'samsung|galaxy s25|ultra|512');
  assert.equal(parseProduct('iPhone 16 Pro Max 256GB').brand, 'apple');
  assert.equal(parseProduct('Galaxy S25+ 256 GB').variants.join(), 'plus');
  assert.deepEqual(extractStorage('1TB SSD 16GB RAM'), { storage: 1024, ram: 16 });
});

test('matching: only the exact model, variant and storage is ranked; everything else is kept apart', () => {
  const p = parseProduct('Samsung Galaxy S25 256GB Navy');
  const g = (t) => matchListing(p, t);
  assert.equal(g('Samsung Galaxy S25 5G (Navy, 8GB, 256GB Storage)').group, 'exact');
  assert.equal(g('SAMSUNG Galaxy S25 256GB Smartphone Navy').group, 'exact');
  assert.equal(g('Samsung Galaxy S25 Ultra 256GB').group, 'variant');   // Ultra is not S25
  assert.equal(g('Samsung Galaxy S25+ 256GB').group, 'variant');        // plus is not S25
  assert.equal(g('Samsung Galaxy S25 FE 256GB').group, 'variant');
  assert.equal(g('Samsung Galaxy S25 512GB Navy').group, 'variant');    // different storage
  assert.equal(g('Samsung Galaxy S25 Navy 5G').group, 'variant');       // storage not stated, cannot confirm
  assert.equal(g('Samsung Galaxy S25 256GB Icy Blue').group, 'colour');  // blue is not navy, so it is kept apart
  assert.equal(g('Samsung Galaxy S25 256GB Silver').group, 'colour');
  assert.equal(g('Samsung Galaxy S25 256GB Refurbished').group, 'used');
  assert.equal(g('Back Cover Case for Samsung Galaxy S25 256GB').group, 'rejected');
  assert.equal(g('Tempered Glass Screen Protector Galaxy S25').group, 'rejected');
  assert.equal(g('Apple iPhone 16 256GB').group, 'rejected');
});

test('grouping: separate buckets, and an implausibly cheap price is dropped, not ranked', () => {
  const p = parseProduct('Samsung Galaxy S25 256GB');
  const L = (title, price, currency = 'INR') => ({ title, price, currency });
  const g = groupListings(p, [L('Galaxy S25 256GB', 70000), L('Galaxy S25 256GB Samsung', 72000), L('Samsung Galaxy S25 256GB', 71000), L('Samsung Galaxy S25 256GB', 73000),
    L('Samsung Galaxy S25 256GB', 9000), L('Samsung Galaxy S25 Ultra 256GB', 120000), L('Galaxy S25 256GB renewed', 50000), L('Galaxy S25 case 256GB', 300)]);
  assert.equal(g.exact.length, 4); assert.equal(g.suspicious, 1); assert.equal(g.variant.length, 1); assert.equal(g.used.length, 1); assert.equal(g.rejected, 1);
  assert.ok(g.exact.every((l) => l.price > 60000));
  const v = summariseVariants([{ variantLabel: 'S25 Ultra', price: 5, currency: 'USD' }, { variantLabel: 'S25 Ultra', price: 3, currency: 'USD' }]);
  assert.deepEqual([v[0].label, v[0].count, v[0].from.price], ['S25 Ultra', 2, 3]);
});

test('no storage given: we list the storages found instead of mixing their prices', () => {
  const p = parseProduct('Samsung Galaxy S25');
  const s = storagesFound([{ title: 'Samsung Galaxy S25 128GB', price: 60, currency: 'USD' }, { title: 'Galaxy S25 256GB', price: 70, currency: 'USD' }, { title: 'Galaxy S25 256GB', price: 65, currency: 'USD' }, { title: 'Galaxy S25 Ultra 256GB', price: 99, currency: 'USD' }], p);
  assert.deepEqual(s.map((x) => [x.gb, x.count, x.from.price]), [[128, 1, 60], [256, 2, 65]]);
});

test('retailer inference is labelled as inference, and a brand name in the shop is only "inferred" brand store', () => {
  assert.equal(classifyRetailer('Samsung India', 'samsung').sellerType, 'brand_official');
  assert.equal(classifyRetailer('Amazon.in', 'samsung').sellerType, 'marketplace_unverified');
  assert.equal(classifyRetailer('Croma', 'samsung').sellerType, 'authorised_retailer');
  assert.equal(classifyRetailer('Random Deals 77', 'samsung').sellerType, null);
  assert.ok(classifyRetailer('Amazon.in', 'samsung').inferred);
});
