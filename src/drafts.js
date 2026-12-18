'use strict';

const { parseCsv, toCsv } = require('./csv');
const { sourceHash, tidySpacing } = require('./text');
const { affectedCollections } = require('./collections');

const COLUMNS = ['approve', 'product_id', 'current_title', 'new_title', 'issues', 'notes', 'source_hash'];
const MAX_TITLE_CHARS = 255;

// A cell starting with one of these runs as a formula in spreadsheet programs. An
// apostrophe is added on the way out and removed on the way back.
const FORMULA = /^[=+\-@\t\r]/;
const guard = (value) => (FORMULA.test(value) ? `'${value}` : value);
const unguard = (value) => (value.startsWith("'") && FORMULA.test(value.slice(1)) ? value.slice(1) : value);

function draftsToCsv(rows) {
  const body = rows.map((r) => [
    '', r.productId, r.currentTitle, r.newTitle, r.issues, r.notes, r.sourceHash,
  ].map((cell) => guard(String(cell ?? ''))));
  return toCsv([COLUMNS, ...body]);
}

function parseDraftsCsv(text) {
  const [header, ...lines] = parseCsv(text);
  if (!header) return { rows: [], error: 'The file is empty.' };
  const names = header.map((h) => h.trim().toLowerCase());
  const absent = COLUMNS.filter((c) => !names.includes(c));
  if (absent.length) {
    return { rows: [], error: `Missing column(s): ${absent.join(', ')}. Keep the comma-separated layout when saving.` };
  }
  const rows = lines.map((cols, i) => {
    const row = { line: i + 2 };
    names.forEach((name, c) => {
      row[name] = unguard(cols[c] ?? '').trim();
    });
    return row;
  });
  return { rows, error: null };
}

const isApproved = (row) => ['yes', 'y', 'true'].includes(String(row.approve).toLowerCase());

// Compares approved rows with the live store. Nothing is written here.
function planApply(rows, products, { force = false, titleRules = [] } = {}) {
  const seen = new Set();
  const plan = { write: [], skip: [], invalid: [] };

  for (const row of rows.filter(isApproved)) {
    const label = row.current_title || row.product_id;
    const reject = (list, reason) => plan[list].push({ line: row.line, label, reason });
    const product = products.get(row.product_id);
    const title = tidySpacing(row.new_title);
    if (!product) {
      reject('invalid', 'product not found');
    } else if (seen.has(row.product_id)) {
      reject('invalid', 'a second approved row for the same product');
    } else {
      seen.add(row.product_id);
      if (!title) {
        reject('invalid', 'new_title is empty');
      } else if (/[\r\n]/.test(row.new_title) || [...title].length > MAX_TITLE_CHARS) {
        reject('invalid', `new_title must be one line of at most ${MAX_TITLE_CHARS} characters`);
      } else if (title === product.title) {
        reject('skip', 'already the current title');
      } else if (!force && sourceHash(product) !== row.source_hash) {
        reject('skip', 'the product changed after drafting (--force to write anyway)');
      } else {
        const affected = affectedCollections(titleRules, product.title, title);
        if (!force && affected.length) {
          reject('skip', `a title condition of ${affected.join(', ')} would match differently (--force to write anyway)`);
        } else {
          plan.write.push({ line: row.line, label, productId: row.product_id, title, previous: product.title, affected });
        }
      }
    }
  }
  return plan;
}

// Where each changed product's old title is kept, so a change can be put back by hand.
const backupToCsv = (items) => toCsv([
  ['product_id', 'previous_title', 'new_title'],
  ...items.map((i) => [i.productId, i.previous, i.title].map((cell) => guard(String(cell)))),
]);

module.exports = { COLUMNS, MAX_TITLE_CHARS, draftsToCsv, parseDraftsCsv, isApproved, planApply, backupToCsv };
