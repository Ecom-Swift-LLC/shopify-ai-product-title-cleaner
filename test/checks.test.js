'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { checkTitle } = require('../src/checks');
const { tidySpacing, titleKey, htmlToText, factText } = require('../src/text');
const { product } = require('./helpers');

const bag = product(1, { title: 'CANVAS TOTE BAG!!! FREE SHIPPING' });

test('a faithful tidy-up passes', () => {
  assert.deepStrictEqual(checkTitle('Canvas Tote Bag', bag), []);
  assert.deepStrictEqual(checkTitle('Canvas Tote Bag with Inner Pocket', bag), []);
  assert.deepStrictEqual(checkTitle('Canvas Tote Bags', bag), []);
});

test('invented numbers, claims and words are flagged', () => {
  assert.match(checkTitle('Canvas Tote Bag 38 cm', bag).join(';'), /numbers not in the product facts: 38/);
  assert.match(checkTitle('Waterproof Canvas Tote Bag', bag).join(';'), /claims not in the product facts: waterproof/);
  assert.match(checkTitle('Canvas Tote Bag Duffel', bag).join(';'), /words not in the product facts: duffel/);
});

test('claims and numbers in the facts pass', () => {
  const bottle = product(2, { title: 'Steel Bottle 1000 ml', descriptionHtml: '<p>Waterproof lid.</p>' });
  assert.deepStrictEqual(checkTitle('Waterproof Steel Bottle 1,000 ml', bottle), []);
});

test('claim words match whole words only', () => {
  assert.deepStrictEqual(checkTitle('Cloak', product(3, { title: 'Cloak' })), []);
});

test('leftovers of the problems being fixed are reported', () => {
  const problems = checkTitle('SUPER CANVAS TOTE ★ SALE', bag).join(';');
  assert.match(problems, /promotional text/);
  assert.match(problems, /decorative symbols/);
  assert.match(problems, /mostly capitals/);
});

test('length is measured against the limit', () => {
  assert.match(checkTitle('Canvas Tote Bag', bag, { maxLength: 10 }).join(';'), /15 characters, over the 10 limit/);
});

test('line breaks and markup are flagged', () => {
  assert.match(checkTitle('Canvas\nTote Bag', bag).join(';'), /line break/);
  assert.match(checkTitle('Canvas <b>Tote</b> Bag', bag).join(';'), /HTML/);
});

test('text helpers', () => {
  assert.strictEqual(tidySpacing('  A \t B\n'), 'A B');
  assert.strictEqual(titleKey('Tote-Bag, (Large)!'), 'tote bag large');
  assert.strictEqual(htmlToText('<p>A&nbsp;&amp; B</p>'), 'A & B');
  assert.match(factText(bag), /inner pocket/);
  assert.doesNotMatch(factText(bag), /Vendor:/);
});
