'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { run, parseArgs } = require('../src/cli');
const { parseDraftsCsv, draftsToCsv, planApply } = require('../src/drafts');
const { sourceHash } = require('../src/text');
const { product, fakeShopify, fakeAnthropic, message, io } = require('./helpers');

function store() {
  return [
    product(1, { title: 'ORGANIC CANVAS TOTE BAG!!! FREE SHIPPING' }),
    product(2, { title: 'Leather Wallet' }),
    product(3, { title: ' Canvas  Pouch' }),
    product(4, { title: 'Linen Cushion', descriptionHtml: '' }),
    product(5, { title: 'Linen Cushion', descriptionHtml: '' }),
  ];
}

const answerFor = (request) => {
  const title = /Current title: (.*)/.exec(request.messages[0].content)[1];
  if (/ORGANIC/.test(title)) return message({ changed: true, title: 'Organic Canvas Tote Bag', reason: 'caps, promo' });
  return message({ changed: false, title, reason: 'nothing in the facts tells them apart' });
};

const mark = (text, ids) => {
  const { rows } = parseDraftsCsv(text);
  return draftsToCsv(rows.map((r) => ({
    productId: r.product_id, currentTitle: r.current_title, newTitle: r.new_title, issues: r.issues,
    notes: r.notes, sourceHash: r.source_hash,
  }))).replace(/^,(gid:\/\/shopify\/Product\/(\d+))/gm, (m, id, n) => (ids.includes(n) ? `yes,${id}` : m));
};

test('audit lists flagged titles and exits 1', async () => {
  const t = io();
  const code = await run(['audit'], { ...t.deps, shopify: fakeShopify(store()) });
  assert.strictEqual(code, 1);
  assert.match(t.text(), /Scanned 5 product\(s\): 4 have a title worth tidying\./);
  assert.match(t.text(), /all-caps, promo-text, symbols\s+ORGANIC CANVAS TOTE BAG/);
  assert.match(t.text(), /duplicate\s+Linen Cushion/);
});

test('audit --json, and exit 0 when nothing is flagged', async () => {
  const t = io();
  assert.strictEqual(await run(['audit', '--json', '--max-length', '30'], { ...t.deps, shopify: fakeShopify(store()) }), 1);
  assert.strictEqual(JSON.parse(t.text()).flagged[0].issues.includes('too-long'), true);
  const clean = io();
  assert.strictEqual(await run(['audit'], { ...clean.deps, shopify: fakeShopify([product(1)]) }), 0);
});

test('draft writes a review CSV; spacing-only titles need no AI', async () => {
  const t = io();
  const anthropic = fakeAnthropic(answerFor);
  const code = await run(['draft', '--out', 'titles.csv'], { ...t.deps, shopify: fakeShopify(store()), anthropic });
  assert.strictEqual(code, 0);
  const { rows } = parseDraftsCsv(t.files.get('titles.csv'));
  assert.deepStrictEqual(rows.map((r) => [r.current_title, r.new_title]), [
    ['ORGANIC CANVAS TOTE BAG!!! FREE SHIPPING', 'Organic Canvas Tote Bag'],
    ['Canvas  Pouch', 'Canvas Pouch'],
    ['Linen Cushion', ''],
    ['Linen Cushion', ''],
  ].map(([a, b]) => [a.trim(), b]));
  assert.strictEqual(anthropic.requests.length, 3);
  assert.match(rows[1].notes, /spacing only, no AI used/);
  assert.match(rows[2].notes, /no change suggested: nothing in the facts/);
  assert.match(t.text(), /2 drafted, 0 to check, 2 left as they are/);
});

test('a spacing-only run does not load the AI client', async () => {
  const t = io();
  const code = await run(['draft', '--out', 'titles.csv'], { ...t.deps, shopify: fakeShopify([product(1, { title: 'Tote  Bag' })]) });
  assert.strictEqual(code, 0);
  assert.strictEqual(parseDraftsCsv(t.files.get('titles.csv')).rows[0].new_title, 'Tote Bag');
});

test('draft notes a collection whose title rule would change', async () => {
  const t = io();
  const collections = [{ title: 'Free shipping picks', ruleSet: null, sources: [{ inclusion: { conditions: [{ titleRelation: 'CONTAINS', titleMatch: 'ANY', titleValues: ['free shipping'] }] } }] }];
  await run(['draft', '--out', 'titles.csv', '--limit', '1'], { ...t.deps, shopify: fakeShopify(store(), { collections }), anthropic: fakeAnthropic(answerFor) });
  assert.match(parseDraftsCsv(t.files.get('titles.csv')).rows[0].notes, /collection title rule would match differently: Free shipping picks/);
});

test('draft keeps going when one product fails, and says so', async () => {
  const t = io();
  let n = 0;
  const anthropic = fakeAnthropic((request) => {
    n += 1;
    return n === 1 ? message('{', { stop_reason: 'max_tokens' }) : answerFor(request);
  });
  const code = await run(['draft', '--out', 'titles.csv'], { ...t.deps, shopify: fakeShopify(store()), anthropic });
  assert.strictEqual(code, 1);
  assert.match(t.text(), /not drafted\s+ORGANIC.*cut off/);
  assert.match(t.text(), /1 product\(s\) could not be drafted/);
});

test('apply is a dry run, then writes only approved rows and saves a backup', async () => {
  const records = store();
  const t = io();
  const deps = { ...t.deps, shopify: fakeShopify(records), anthropic: fakeAnthropic(answerFor) };
  await run(['draft', '--out', 'titles.csv'], deps);

  t.files.set('ok.csv', mark(t.files.get('titles.csv'), ['1']));
  const dry = io();
  dry.files.set('ok.csv', t.files.get('ok.csv'));
  assert.strictEqual(await run(['apply', 'ok.csv'], { ...dry.deps, shopify: fakeShopify(records) }), 0);
  assert.match(dry.text(), /change\s+row 2\s+ORGANIC CANVAS TOTE BAG!!! FREE SHIPPING\s+->\s+Organic Canvas Tote Bag/);
  assert.match(dry.text(), /Dry run: 1 to change, 0 skipped, 0 invalid/);
  assert.strictEqual(records[0].title, 'ORGANIC CANVAS TOTE BAG!!! FREE SHIPPING');

  const live = io();
  live.files.set('ok.csv', t.files.get('ok.csv'));
  const shopify = fakeShopify(records);
  assert.strictEqual(await run(['apply', 'ok.csv', '--write'], { ...live.deps, shopify }), 0);
  assert.strictEqual(records[0].title, 'Organic Canvas Tote Bag');
  assert.strictEqual(records[1].title, 'Leather Wallet');
  assert.match(live.text(), /Previous titles saved to titles-backup-20261218-093015\.csv/);
  assert.match(live.files.get('titles-backup-20261218-093015.csv'), /ORGANIC CANVAS TOTE BAG!!! FREE SHIPPING,Organic Canvas Tote Bag/);
  const update = shopify.calls.find((c) => c.query.includes('TitleCleanerUpdate'));
  assert.deepStrictEqual(update.variables.product, { id: 'gid://shopify/Product/1', title: 'Organic Canvas Tote Bag' });
});

test('a failed write is reported and the exit code is 1', async () => {
  const records = [product(1, { title: 'TOTE BAG SALE' })];
  const t = io();
  const csv = draftsToCsv([{ productId: records[0].id, currentTitle: records[0].title, newTitle: 'Tote Bag', issues: 'all-caps', notes: '', sourceHash: sourceHash(records[0]) }]);
  t.files.set('f.csv', mark(csv, ['1']));
  const code = await run(['apply', 'f.csv', '--write', '--backup', 'b.csv'], { ...t.deps, shopify: fakeShopify(records, { reject: () => true }) });
  assert.strictEqual(code, 1);
  assert.match(t.text(), /failed\s+row 2\s+TOTE BAG SALE: Rejected/);
});

test('options are checked', async () => {
  const t = io();
  await assert.rejects(run(['audit', '--wrte'], t.deps), /Unknown option --wrte/);
  await assert.rejects(run(['draft'], t.deps), /needs --out/);
  await assert.rejects(run(['draft', '--out', 'x.csv', '--case', 'upper'], { ...t.deps, shopify: fakeShopify([]) }), /--case must be/);
  await assert.rejects(run(['audit', '--max-length', '0'], { ...t.deps, shopify: fakeShopify([]) }), /positive whole number/);
  await assert.rejects(run(['audit'], t.deps), /Set SHOPIFY_STORE_DOMAIN/);
  await assert.rejects(run(['nope'], t.deps), /Unknown command/);
  assert.deepStrictEqual(parseArgs(['apply', 'f.csv', '--write']).flags, { write: true });
  assert.strictEqual(await run(['--version'], t.deps), 0);
  assert.strictEqual(await run([], t.deps), 0);
  assert.match(t.text(), /sptc - tidy messy Shopify product titles/);
});

test('apply guards: stale rows, unchanged titles, bad titles, duplicate rows, collection rules', () => {
  const p = product(1, { title: 'Tote Bag SALE' });
  const products = new Map([[p.id, p]]);
  const hash = sourceHash(p);
  const row = (extra) => ({ line: 2, approve: 'yes', product_id: p.id, current_title: p.title, new_title: 'Tote Bag', source_hash: hash, ...extra });

  assert.strictEqual(planApply([row()], products).write.length, 1);
  assert.match(planApply([row({ source_hash: 'h0' })], products).skip[0].reason, /changed after drafting/);
  assert.strictEqual(planApply([row({ source_hash: 'h0' })], products, { force: true }).write.length, 1);
  assert.match(planApply([row({ new_title: 'Tote Bag SALE' })], products).skip[0].reason, /already the current title/);
  assert.match(planApply([row({ new_title: '' })], products).invalid[0].reason, /empty/);
  assert.match(planApply([row({ new_title: 'a\nb' })], products).invalid[0].reason, /one line/);
  assert.match(planApply([row({ new_title: 'a'.repeat(256) })], products).invalid[0].reason, /255/);
  assert.match(planApply([row({ product_id: 'gid://shopify/Product/9' })], products).invalid[0].reason, /not found/);
  assert.match(planApply([row(), row({ line: 3 })], products).invalid[0].reason, /second approved row/);
  assert.strictEqual(planApply([row({ approve: '' })], products).write.length, 0);

  const rules = [{ title: 'Sale items', rules: [{ relation: 'CONTAINS', values: ['sale'], matchType: 'ANY' }] }];
  assert.match(planApply([row()], products, { titleRules: rules }).skip[0].reason, /Sale items would match differently/);
  assert.deepStrictEqual(planApply([row()], products, { titleRules: rules, force: true }).write[0].affected, ['Sale items']);
});

test('formula-looking titles are guarded in the CSV and restored on reading', () => {
  const csv = draftsToCsv([{ productId: 'gid://shopify/Product/1', currentTitle: '=SUM(A1)', newTitle: '-5 Pack Socks', issues: '', notes: '', sourceHash: 'h1' }]);
  assert.match(csv, /'=SUM\(A1\)/);
  const { rows } = parseDraftsCsv(csv);
  assert.deepStrictEqual([rows[0].current_title, rows[0].new_title], ['=SUM(A1)', '-5 Pack Socks']);
  assert.match(parseDraftsCsv('a,b\n1,2').error, /Missing column/);
  assert.match(parseDraftsCsv('').error, /empty/);
});
