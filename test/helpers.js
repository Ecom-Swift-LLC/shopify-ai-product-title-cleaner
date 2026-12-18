'use strict';

// Test doubles: a fake Shopify Admin client holding products and smart collections in memory,
// and a fake Anthropic client that returns canned structured output.

function product(n = 1, extra = {}) {
  return {
    id: `gid://shopify/Product/${n}`,
    title: 'Canvas Tote Bag',
    descriptionHtml: '<p>A roomy bag with an inner pocket.</p>',
    productType: 'Bags',
    vendor: 'Acme',
    tags: ['cotton canvas', 'inner pocket'],
    options: [{ name: 'Color', values: ['Natural', 'Black'] }],
    ...extra,
  };
}

function fakeShopify(records, { collections = [], reject = () => false } = {}) {
  const calls = [];
  return {
    calls,
    records,
    async query(query, variables) {
      calls.push({ query, variables });
      if (query.includes('TitleCleanerProductsById')) {
        return { nodes: variables.ids.map((id) => records.find((r) => r.id === id) || null) };
      }
      if (query.includes('TitleCleanerProducts(')) {
        const start = variables.after ? Number(variables.after) : 0;
        const nodes = records.slice(start, start + variables.first).map((r) => ({ ...r }));
        const end = start + nodes.length;
        return { products: { nodes, pageInfo: { hasNextPage: end < records.length, endCursor: String(end) } } };
      }
      if (query.includes('TitleCleanerCollections')) {
        return { collections: { nodes: collections, pageInfo: { hasNextPage: false, endCursor: null } } };
      }
      if (query.includes('TitleCleanerUpdate')) {
        const { id, title } = variables.product;
        if (reject(id)) return { productUpdate: { product: null, userErrors: [{ field: ['id'], message: 'Rejected' }] } };
        records.find((r) => r.id === id).title = title;
        return { productUpdate: { product: { id, title }, userErrors: [] } };
      }
      throw new Error(`Unexpected query: ${query.slice(0, 40)}`);
    },
  };
}

const ANSWER = { changed: true, title: 'Canvas Tote Bag', reason: 'tidied' };

function message(json, extra = {}) {
  return {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: typeof json === 'string' ? json : JSON.stringify(json) }],
    usage: { input_tokens: 10, output_tokens: 10 },
    ...extra,
  };
}

function fakeAnthropic(respond = () => message(ANSWER)) {
  const requests = [];
  const create = async (request) => {
    requests.push(request);
    return respond(request, requests.length);
  };
  return { requests, messages: { create }, beta: { messages: { create } } };
}

function io() {
  const out = [];
  const files = new Map();
  return {
    files,
    text: () => out.join(''),
    deps: {
      env: {},
      out: (t) => out.push(t),
      err: () => {},
      now: () => new Date('2026-12-18T09:30:15Z'),
      readFile: (p) => {
        if (!files.has(p)) throw new Error(`no file ${p}`);
        return files.get(p);
      },
      writeFile: (p, t) => files.set(p, t),
    },
  };
}

module.exports = { ANSWER, product, fakeShopify, fakeAnthropic, message, io };
