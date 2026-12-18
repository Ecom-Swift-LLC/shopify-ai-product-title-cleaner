'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { buildRequest, draftTitle } = require('../src/ai');
const { ANSWER, product, fakeAnthropic, message } = require('./helpers');

const messy = product(1, { title: 'CANVAS TOTE BAG!!! FREE SHIPPING' });

test('the default request asks for structured output with the refusal fallback', () => {
  const request = buildRequest('Current title: x', ['all-caps'], { language: 'German', style: 'sentence', maxLength: 60 });
  assert.strictEqual(request.model, 'claude-opus-5-5');
  assert.strictEqual(request.fallbacks, 'default');
  assert.deepStrictEqual(request.betas, ['server-side-fallback-2026-07-01']);
  assert.strictEqual(request.output_config.format.type, 'json_schema');
  const content = request.messages[0].content;
  assert.match(content, /Limit: at most 60 characters/);
  assert.match(content, /Language: German/);
  assert.match(content, /first word and on proper nouns only/);
  assert.match(content, /Problems found by a script: all-caps/);
});

test('no fallback when switched off or for a model without it', () => {
  assert.strictEqual(buildRequest('t', [], { fallback: false }).fallbacks, undefined);
  assert.strictEqual(buildRequest('t', [], { model: 'claude-haiku-5-5' }).fallbacks, undefined);
});

test('a clean draft, a doubtful draft and a title left alone', async () => {
  const run = (answer) => draftTitle(fakeAnthropic(() => message(answer)), messy, ['all-caps']);
  const clean = await run(ANSWER);
  assert.deepStrictEqual([clean.state, clean.title, clean.notes], ['drafted', 'Canvas Tote Bag', '']);

  const doubtful = await run({ changed: true, title: 'Waterproof Canvas Tote Bag 40 cm', reason: '' });
  assert.strictEqual(doubtful.state, 'check');
  assert.match(doubtful.notes, /40.*waterproof/);

  const same = await run({ changed: false, title: messy.title, reason: 'already fine' });
  assert.deepStrictEqual([same.state, same.title, same.notes], ['unchanged', '', 'no change suggested: already fine']);

  // the model says "changed" but hands back the current title
  const echo = await run({ changed: true, title: messy.title, reason: '' });
  assert.strictEqual(echo.state, 'unchanged');
});

test('extra whitespace in the answer is removed', async () => {
  const result = await draftTitle(fakeAnthropic(() => message({ changed: true, title: '  Canvas   Tote Bag ', reason: '' })), messy);
  assert.strictEqual(result.title, 'Canvas Tote Bag');
});

test('refusals, cut-offs and bad JSON are readable errors', async () => {
  const run = (response) => draftTitle(fakeAnthropic(() => response), messy);
  await assert.rejects(run(message('', { stop_reason: 'refusal', stop_details: { category: 'bio' } })), /declined this product \(bio\)/);
  await assert.rejects(run(message('{', { stop_reason: 'max_tokens' })), /cut off/);
  await assert.rejects(run(message('nope')), /not valid JSON/);
});

test('the real SDK sends the expected request', async () => {
  const Anthropic = require('@anthropic-ai/sdk');
  const Client = Anthropic.default || Anthropic;
  let seen;
  const client = new Client({
    apiKey: 'test-key',
    maxRetries: 0,
    fetch: async (url, init) => {
      seen = { url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) };
      return new Response(JSON.stringify(message(ANSWER)), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  const result = await draftTitle(client, messy, ['all-caps', 'promo-text']);
  assert.strictEqual(result.state, 'drafted');
  assert.match(seen.url, /\/v1\/messages/);
  assert.match(seen.headers.get('anthropic-beta'), /server-side-fallback-2026-07-01/);
  assert.strictEqual(seen.body.fallbacks, 'default');
  assert.strictEqual(seen.body.model, 'claude-opus-5-5');
  assert.strictEqual(seen.body.output_config.format.type, 'json_schema');
  assert.match(seen.body.messages[0].content, /Current title: CANVAS TOTE BAG!!! FREE SHIPPING/);
});
