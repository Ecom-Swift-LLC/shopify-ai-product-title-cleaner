'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { auditProducts, titleIssues, isAllCaps, hasRepeats } = require('../src/audit');
const { product } = require('./helpers');

const issues = (title, options) => titleIssues(title, options);

test('a plain title has no issues', () => {
  assert.deepStrictEqual(issues('Canvas Tote Bag'), []);
  assert.deepStrictEqual(issues('USB-C Cable 2 m'), []);
  assert.deepStrictEqual(issues('LED TV 4K'), []);
  assert.deepStrictEqual(issues('Hot Sauce Gift Set'), []);
  assert.deepStrictEqual(issues('Limited Edition Vinyl Record'), []);
  assert.deepStrictEqual(issues('Nike Air Max™ 90'), []);
});

test('titles in capitals', () => {
  assert.deepStrictEqual(issues('ORGANIC COTTON TOTE BAG'), ['all-caps']);
  assert.strictEqual(isAllCaps('Organic COTTON Tote'), false);
  assert.strictEqual(isAllCaps('東京 タワー'), false);
});

test('length is counted in characters, not code units', () => {
  assert.deepStrictEqual(issues('a'.repeat(70)), []);
  assert.deepStrictEqual(issues('a'.repeat(71)), ['too-long']);
  assert.deepStrictEqual(issues('a'.repeat(30), { maxLength: 20 }), ['too-long']);
  assert.deepStrictEqual(issues('日'.repeat(70)), []);
});

test('promotional text and symbols', () => {
  assert.deepStrictEqual(issues('Tote Bag - 50% OFF Free Shipping'), ['promo-text']);
  assert.deepStrictEqual(issues('Tote Bag on sale'), ['promo-text']);
  assert.deepStrictEqual(issues('Tote Bag ★ Best Seller'), ['promo-text', 'symbols']);
  assert.deepStrictEqual(issues('Tote Bag!!'), ['symbols']);
  assert.deepStrictEqual(issues('Tote Bag 🔥'), ['symbols']);
  // "sale" inside another word is not promo text
  assert.deepStrictEqual(issues('Wholesale Tote Bag'), []);
});

test('spacing problems', () => {
  assert.deepStrictEqual(issues(' Tote Bag'), ['spacing']);
  assert.deepStrictEqual(issues('Tote  Bag'), ['spacing']);
  assert.deepStrictEqual(issues('Tote Bag\n'), ['spacing']);
});

test('repeated words', () => {
  assert.strictEqual(hasRepeats('Mug Mug Coffee Cup'), true);
  assert.strictEqual(hasRepeats('Mug Coffee Mug Tea Mug'), true);
  assert.strictEqual(hasRepeats('Coffee Mug and Tea Mug'), false);
  assert.strictEqual(hasRepeats('Pack of 12 12'), false);
});

test('duplicates ignore case and punctuation, and are reported on every copy', () => {
  const result = auditProducts([
    product(1, { title: 'Canvas Tote Bag' }),
    product(2, { title: 'canvas tote  bag!' }),
    product(3, { title: 'Leather Tote Bag' }),
  ]);
  assert.deepStrictEqual(result.map((r) => [r.product.id.split('/').pop(), r.issues]), [
    ['1', ['duplicate']],
    ['2', ['spacing', 'symbols', 'duplicate']],
  ]);
});
