'use strict';

const fs = require('fs');
const { ShopifyGraphQLClient } = require('./graphql-client');
const { fetchAllProducts, fetchProducts, fetchTitleRules, updateTitle } = require('./catalog');
const { auditProducts, DEFAULT_MAX_LENGTH } = require('./audit');
const { draftTitle, DEFAULT_MODEL } = require('./ai');
const { sourceHash, tidySpacing } = require('./text');
const { affectedCollections } = require('./collections');
const { draftsToCsv, parseDraftsCsv, planApply, isApproved, backupToCsv } = require('./drafts');
const pkg = require('../package.json');

const HELP = `sptc - tidy messy Shopify product titles, with review

Usage:
  sptc audit [--query <search>] [--max-length <n>] [--json]
  sptc draft --out <titles.csv> [--query <search>] [--max-length <n>] [--limit <n>]
             [--case title|sentence] [--language <name>] [--model <id>] [--no-fallback]
  sptc apply <titles.csv> [--write] [--force] [--backup <file>]
  sptc --help | --version

Commands:
  audit   List titles in capitals, too long, with promo text or symbols, repeated words, extra
          spaces or duplicated. Read-only, no AI.
  draft   Have Claude propose a tidier title for each flagged product into a CSV. Nothing in the
          store changes.
  apply   Change the titles you marked "yes" in the approve column. Dry run unless --write is given.

Options:
  --query <search>     Shopify product search, for example "status:active"
  --max-length <n>     Titles longer than this are flagged (default ${DEFAULT_MAX_LENGTH})
  --limit <n>          draft: stop after n flagged products
  --case <style>       draft: "title" (default) or "sentence" capitalisation
  --language <name>    draft: write titles in this language
  --model <id>         draft: Claude model (default ${DEFAULT_MODEL})
  --no-fallback        draft: do not use the server-side refusal fallback
  --out <file>         draft: CSV file to write
  --json               audit: machine-readable report
  --write              apply: actually update the store
  --force              apply: write even if the product changed or a collection rule would match differently
  --backup <file>      apply: where to save the previous titles (default titles-backup-<time>.csv)

Environment:
  SHOPIFY_STORE_DOMAIN        my-store.myshopify.com
  SHOPIFY_ADMIN_ACCESS_TOKEN  Admin API token (see README for scopes)
  ANTHROPIC_API_KEY           Claude API key (draft only)
`;

const VALUED = new Set(['query', 'max-length', 'limit', 'case', 'language', 'model', 'out', 'backup']);
const SWITCHES = new Set(['json', 'no-fallback', 'write', 'force', 'help', 'version']);

// Unknown options are an error, so a typo such as --wrte never silently changes what runs.
function parseArgs(argv) {
  const args = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      args._.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (VALUED.has(name)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`--${name} needs a value`);
      args.flags[name] = value;
      i += 1;
    } else if (SWITCHES.has(name)) {
      args.flags[name] = true;
    } else {
      throw new Error(`Unknown option --${name}. Run sptc --help.`);
    }
  }
  return args;
}

function positive(args, name, fallback) {
  if (args.flags[name] === undefined) return fallback;
  const n = Number(args.flags[name]);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${name} must be a positive whole number`);
  return n;
}

function shopifyClient(deps) {
  if (deps.shopify) return deps.shopify;
  const { env } = deps;
  if (!env.SHOPIFY_STORE_DOMAIN || !env.SHOPIFY_ADMIN_ACCESS_TOKEN) {
    throw new Error('Set SHOPIFY_STORE_DOMAIN and SHOPIFY_ADMIN_ACCESS_TOKEN first (see README).');
  }
  return new ShopifyGraphQLClient({ shop: env.SHOPIFY_STORE_DOMAIN, accessToken: env.SHOPIFY_ADMIN_ACCESS_TOKEN });
}

function anthropicClient(deps) {
  if (deps.anthropic) return deps.anthropic;
  // Loaded only for `draft`, so the other commands work without any AI credentials.
  const Anthropic = require('@anthropic-ai/sdk');
  const AnthropicClient = Anthropic.default || Anthropic;
  return new AnthropicClient();
}

async function flaggedProducts(args, shopify) {
  const maxLength = positive(args, 'max-length', DEFAULT_MAX_LENGTH);
  const products = await fetchAllProducts(shopify, { query: args.flags.query || null });
  return { scanned: products.length, maxLength, flagged: auditProducts(products, { maxLength }) };
}

async function runAudit(args, deps) {
  const { scanned, flagged } = await flaggedProducts(args, shopifyClient(deps));
  if (args.flags.json) {
    deps.out(`${JSON.stringify({
      scanned,
      flagged: flagged.map(({ product, issues }) => ({ id: product.id, title: product.title, issues })),
    }, null, 2)}\n`);
  } else {
    deps.out(`Scanned ${scanned} product(s): ${flagged.length} have a title worth tidying.\n`);
    for (const { product, issues } of flagged) {
      deps.out(`  ${issues.join(', ').padEnd(32)} ${product.title}\n`);
    }
  }
  return flagged.length ? 1 : 0;
}

async function runDraft(args, deps) {
  const outPath = args.flags.out;
  if (!outPath) throw new Error('draft needs --out <file.csv>');
  const style = args.flags.case || 'title';
  if (!['title', 'sentence'].includes(style)) throw new Error('--case must be "title" or "sentence"');
  const limit = positive(args, 'limit', Infinity);
  const shopify = shopifyClient(deps);
  const { flagged, maxLength } = await flaggedProducts(args, shopify);
  const ai = {
    model: args.flags.model || DEFAULT_MODEL,
    fallback: !args.flags['no-fallback'],
    language: args.flags.language || null,
    style,
    maxLength,
  };
  const todo = flagged.slice(0, limit);
  if (!todo.length) {
    deps.out('Nothing to draft: every matching title passes the audit.\n');
    return 0;
  }

  let titleRules = [];
  try {
    titleRules = await fetchTitleRules(shopify);
  } catch (err) {
    deps.out(`  could not read collection rules (${err.message}); collection warnings are off.\n`);
  }
  // Loaded only when a product needs the model, so a spacing-only run needs no AI key.
  let anthropic = null;

  const rows = [];
  const counts = { drafted: 0, check: 0, unchanged: 0 };
  let failed = 0;
  for (const [index, { product, issues }] of todo.entries()) {
    deps.err(`Tidying ${index + 1}/${todo.length}: ${product.title}\n`);
    try {
      let result;
      if (issues.length === 1 && issues[0] === 'spacing') {
        result = { state: 'drafted', title: tidySpacing(product.title), notes: 'spacing only, no AI used' };
      } else {
        anthropic = anthropic || anthropicClient(deps);
        result = await draftTitle(anthropic, product, issues, ai);
      }
      counts[result.state] += 1;
      const affected = result.title ? affectedCollections(titleRules, product.title, result.title) : [];
      const notes = [result.notes, affected.length ? `collection title rule would match differently: ${affected.join(', ')}` : '']
        .filter(Boolean).join('; ');
      rows.push({
        productId: product.id,
        currentTitle: product.title,
        newTitle: result.title,
        issues: issues.join(', '),
        notes,
        sourceHash: sourceHash(product),
      });
    } catch (err) {
      failed += 1;
      deps.out(`  not drafted  ${product.title}: ${err.message}\n`);
    }
    // Save after every product, so an interrupted run keeps the work already paid for.
    deps.writeFile(outPath, draftsToCsv(rows));
  }

  deps.out(`Wrote ${rows.length} row(s) to ${outPath}: ${counts.drafted} drafted, ${counts.check} to check, ${counts.unchanged} left as they are.\n`);
  if (failed) deps.out(`${failed} product(s) could not be drafted.\n`);
  deps.out(`Review the file, put "yes" in the approve column, then run: sptc apply ${outPath}\n`);
  return failed ? 1 : 0;
}

const stamp = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');

async function runApply(args, deps) {
  const file = args._[1];
  if (!file) throw new Error('apply needs a titles CSV file');
  const { rows, error } = parseDraftsCsv(deps.readFile(file));
  if (error) throw new Error(error);
  const approved = rows.filter(isApproved);
  if (!approved.length) {
    deps.out('No approved rows. Put "yes" in the approve column for the rows you want to change.\n');
    return 0;
  }

  const shopify = shopifyClient(deps);
  const ids = [...new Set(approved.map((r) => r.product_id).filter((id) => /^gid:\/\/shopify\/Product\/\d+$/.test(id)))];
  const products = await fetchProducts(shopify, ids);
  const titleRules = await fetchTitleRules(shopify);
  const plan = planApply(rows, products, { force: Boolean(args.flags.force), titleRules });

  for (const item of plan.invalid) deps.out(`  invalid  row ${item.line}  ${item.label}: ${item.reason}\n`);
  for (const item of plan.skip) deps.out(`  skip     row ${item.line}  ${item.label}: ${item.reason}\n`);

  if (!args.flags.write) {
    for (const item of plan.write) {
      const rule = item.affected.length ? `  (collection rule: ${item.affected.join(', ')})` : '';
      deps.out(`  change   row ${item.line}  ${item.previous}  ->  ${item.title}${rule}\n`);
    }
    deps.out(`Dry run: ${plan.write.length} to change, ${plan.skip.length} skipped, ${plan.invalid.length} invalid. Add --write to apply.\n`);
    return plan.invalid.length ? 1 : 0;
  }

  if (plan.write.length) {
    const backup = args.flags.backup || `titles-backup-${stamp(deps.now())}.csv`;
    deps.writeFile(backup, backupToCsv(plan.write));
    deps.out(`Previous titles saved to ${backup}\n`);
  }
  let written = 0;
  let failed = 0;
  for (const item of plan.write) {
    const problem = await updateTitle(shopify, item.productId, item.title);
    if (problem) {
      failed += 1;
      deps.out(`  failed   row ${item.line}  ${item.label}: ${problem}\n`);
    } else {
      written += 1;
      deps.out(`  changed  row ${item.line}  ${item.previous}  ->  ${item.title}\n`);
    }
  }
  deps.out(`Changed ${written}, failed ${failed}, skipped ${plan.skip.length}, invalid ${plan.invalid.length}.\n`);
  return failed || plan.invalid.length ? 1 : 0;
}

const COMMANDS = new Map([['audit', runAudit], ['draft', runDraft], ['apply', runApply]]);

async function run(argv, overrides = {}) {
  const deps = {
    env: process.env,
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
    readFile: (path) => fs.readFileSync(path, 'utf8'),
    // A byte-order mark makes spreadsheet programs read accented and non-Latin text as UTF-8.
    writeFile: (path, text) => fs.writeFileSync(path, `﻿${text}`),
    now: () => new Date(),
    ...overrides,
  };
  const args = parseArgs(argv);
  const command = args._[0];
  if (args.flags.version) {
    deps.out(`${pkg.version}\n`);
    return 0;
  }
  if (!command || args.flags.help || command === 'help') {
    deps.out(HELP);
    return 0;
  }
  if (!COMMANDS.has(command)) throw new Error(`Unknown command "${command}". Run sptc --help.`);
  return COMMANDS.get(command)(args, deps);
}

module.exports = { run, parseArgs };
