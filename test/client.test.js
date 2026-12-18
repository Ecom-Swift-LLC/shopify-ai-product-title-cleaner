'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { ShopifyGraphQLClient, backoff } = require('../src/graphql-client');

const reply = (status, body, headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
  json: async () => body,
});

function client(responses) {
  const sleeps = [];
  const seen = [];
  const queue = [...responses];
  const c = new ShopifyGraphQLClient({
    shop: 'https://my-store.myshopify.com/',
    accessToken: 'shpat_test',
    maxRetries: 2,
    sleep: async (ms) => sleeps.push(ms),
    fetchImpl: async (url, init) => {
      seen.push({ url, init });
      return queue.shift();
    },
  });
  return { c, sleeps, seen };
}

test('posts to the versioned endpoint with the token', async () => {
  const { c, seen } = client([reply(200, { data: { ok: true } })]);
  assert.deepStrictEqual(await c.query('{ shop { name } }', { a: 1 }), { ok: true });
  assert.strictEqual(seen[0].url, 'https://my-store.myshopify.com/admin/api/2026-07/graphql.json');
  assert.strictEqual(seen[0].init.headers['X-Shopify-Access-Token'], 'shpat_test');
  assert.deepStrictEqual(JSON.parse(seen[0].init.body), { query: '{ shop { name } }', variables: { a: 1 } });
});

test('retries HTTP 429 using Retry-After, and THROTTLED errors with backoff', async () => {
  const { c, sleeps } = client([
    reply(429, null, { 'retry-after': '3' }),
    reply(200, { errors: [{ message: 'slow down', extensions: { code: 'THROTTLED' } }] }),
    reply(200, { data: { ok: 1 } }),
  ]);
  assert.deepStrictEqual(await c.query('q'), { ok: 1 });
  assert.deepStrictEqual(sleeps, [3000, backoff(1)]);
});

test('gives up after the retry limit, and other GraphQL errors are thrown at once', async () => {
  await assert.rejects(client([reply(503), reply(503), reply(503)]).c.query('q'), /HTTP 503 after 3 attempts/);
  await assert.rejects(client([reply(200, { errors: [{ message: 'Field x does not exist' }] })]).c.query('q'), /GraphQL error: Field x does not exist/);
  await assert.rejects(client([reply(401, null)]).c.query('q'), /HTTP 401 without a GraphQL body/);
});

test('shop and token are required', () => {
  assert.throws(() => new ShopifyGraphQLClient({ accessToken: 'x' }), /shop is required/);
  assert.throws(() => new ShopifyGraphQLClient({ shop: 'x.myshopify.com' }), /accessToken is required/);
});
