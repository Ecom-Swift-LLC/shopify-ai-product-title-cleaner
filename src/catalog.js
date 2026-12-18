'use strict';

const { PRODUCTS, PRODUCTS_BY_ID, COLLECTION_RULES, UPDATE_TITLE } = require('./queries');

const PAGE_SIZE = 50;

// Every product matching the search. Duplicate detection needs the whole set.
async function fetchAllProducts(client, { query = null } = {}) {
  const all = [];
  let after = null;
  do {
    const data = await client.query(PRODUCTS, { first: PAGE_SIZE, after, query });
    all.push(...data.products.nodes);
    after = data.products.pageInfo.hasNextPage ? data.products.pageInfo.endCursor : null;
  } while (after);
  return all;
}

async function fetchProducts(client, ids) {
  const byId = new Map();
  for (let i = 0; i < ids.length; i += PAGE_SIZE) {
    const data = await client.query(PRODUCTS_BY_ID, { ids: ids.slice(i, i + PAGE_SIZE) });
    for (const node of data.nodes) if (node && node.id) byId.set(node.id, node);
  }
  return byId;
}

// Title rules of every smart collection, as { relation, values, matchType }. Both the current
// `sources` model and the deprecated `ruleSet` are read.
async function fetchTitleRules(client) {
  const found = [];
  let after = null;
  do {
    const data = await client.query(COLLECTION_RULES, { first: PAGE_SIZE, after });
    for (const collection of data.collections.nodes) {
      const rules = [];
      for (const rule of collection.ruleSet?.rules || []) {
        if (rule.column === 'TITLE') rules.push({ relation: rule.relation, values: [rule.condition], matchType: 'ANY' });
      }
      for (const source of collection.sources || []) {
        for (const c of source.inclusion?.conditions || []) {
          if (c.titleValues) rules.push({ relation: c.titleRelation, values: c.titleValues, matchType: c.titleMatch || 'ANY' });
        }
      }
      if (rules.length) found.push({ title: collection.title, rules });
    }
    after = data.collections.pageInfo.hasNextPage ? data.collections.pageInfo.endCursor : null;
  } while (after);
  return found;
}

// Returns null on success, or the error message.
async function updateTitle(client, id, title) {
  try {
    const data = await client.query(UPDATE_TITLE, { product: { id, title } });
    const errors = data.productUpdate.userErrors;
    return errors.length ? errors.map((e) => e.message).join('; ') : null;
  } catch (err) {
    return err.message;
  }
}

module.exports = { fetchAllProducts, fetchProducts, fetchTitleRules, updateTitle };
