'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { ruleMatches, affectedCollections } = require('../src/collections');
const { fetchTitleRules } = require('../src/catalog');
const { fakeShopify } = require('./helpers');

const rule = (relation, values, matchType = 'ANY') => ({ relation, values, matchType });

test('relations are evaluated without regard to case', () => {
  assert.strictEqual(ruleMatches(rule('CONTAINS', ['sale']), 'Tote SALE'), true);
  assert.strictEqual(ruleMatches(rule('NOT_CONTAINS', ['sale']), 'Tote SALE'), false);
  assert.strictEqual(ruleMatches(rule('DOES_NOT_CONTAIN', ['sale']), 'Tote'), true);
  assert.strictEqual(ruleMatches(rule('STARTS_WITH', ['tote']), 'Tote Bag'), true);
  assert.strictEqual(ruleMatches(rule('ENDS_WITH', ['bag']), 'Tote Bag'), true);
  assert.strictEqual(ruleMatches(rule('EQUALS', ['tote bag']), 'Tote Bag'), true);
  assert.strictEqual(ruleMatches(rule('NOT_EQUALS', ['tote bag']), 'Tote Bag'), false);
  assert.strictEqual(ruleMatches(rule('SOMETHING_NEW', ['x']), 'x'), null);
});

test('ANY and ALL combine the values of one condition', () => {
  assert.strictEqual(ruleMatches(rule('CONTAINS', ['tote', 'duffel'], 'ANY'), 'Tote Bag'), true);
  assert.strictEqual(ruleMatches(rule('CONTAINS', ['tote', 'duffel'], 'ALL'), 'Tote Bag'), false);
});

test('a collection is affected only when the answer changes', () => {
  const rules = [
    { title: 'Summer', rules: [rule('CONTAINS', ['summer'])] },
    { title: 'Totes', rules: [rule('CONTAINS', ['tote'])] },
    { title: 'Not on sale', rules: [rule('NOT_CONTAINS', ['sale'])] },
  ];
  assert.deepStrictEqual(affectedCollections(rules, 'Tote Bag SALE', 'Tote Bag'), ['Not on sale']);
  assert.deepStrictEqual(affectedCollections(rules, 'Summer Tote', 'Tote'), ['Summer']);
  assert.deepStrictEqual(affectedCollections(rules, 'Tote Bag', 'Tote Bag'), []);
});

test('an unknown relation is affected when the text appears in one title only', () => {
  const rules = [{ title: 'New', rules: [rule('SOMETHING_NEW', ['sale'])] }];
  assert.deepStrictEqual(affectedCollections(rules, 'Tote SALE', 'Tote'), ['New']);
  assert.deepStrictEqual(affectedCollections(rules, 'Tote', 'Tote Bag'), []);
});

test('title rules are read from both the current and the deprecated model', async () => {
  const shopify = fakeShopify([], {
    collections: [
      { title: 'Old style', ruleSet: { rules: [{ column: 'TAG', relation: 'EQUALS', condition: 'x' }, { column: 'TITLE', relation: 'CONTAINS', condition: 'sale' }] }, sources: [] },
      {
        title: 'New style',
        ruleSet: null,
        sources: [{ inclusion: { conditions: [{}, { titleRelation: 'DOES_NOT_CONTAIN', titleMatch: 'ALL', titleValues: ['a', 'b'] }] } }, {}],
      },
      { title: 'Tags only', ruleSet: { rules: [{ column: 'TAG', relation: 'EQUALS', condition: 'x' }] }, sources: [{ inclusion: { conditions: [{}] } }] },
    ],
  });
  assert.deepStrictEqual(await fetchTitleRules(shopify), [
    { title: 'Old style', rules: [{ relation: 'CONTAINS', values: ['sale'], matchType: 'ANY' }] },
    { title: 'New style', rules: [{ relation: 'DOES_NOT_CONTAIN', values: ['a', 'b'], matchType: 'ALL' }] },
  ]);
});
