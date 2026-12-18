'use strict';

const { wordsOf, titleKey } = require('./text');

const DEFAULT_MAX_LENGTH = 70;

// Selling text that belongs in a banner or a discount, not in a product's name. "Hot" and
// "limited edition" are left out on purpose: both can be part of a real product name.
const PROMO = /(?<![\p{L}])(?:sale|on sale|clearance|discount(?:ed)?|free (?:shipping|delivery)|\d+\s*%\s*off|%\s*off|best[\s-]?sellers?|new arrivals?|buy now|cheap|special offer|limited time|hot (?:sale|deal))(?![\p{L}])/iu;

// A trademark sign is not decoration, so these are removed before looking for symbols.
const SYMBOLS = /[!★☆✔✓✅❤♥●■◆►▶→~*]|\p{Extended_Pictographic}/u;

const hasPromo = (title) => PROMO.test(title);
const hasSymbols = (title) => SYMBOLS.test(String(title).replace(/[©®™]/g, ''));
const hasBadSpacing = (title) => /^\s|\s$|\s{2,}|[\t\r\n]/.test(title);
const charCount = (text) => [...String(text)].length;

// Two or more words of three letters or more, and most of them in capitals. "LED TV 4K" and
// "USB-C Cable" are not flagged; "ORGANIC COTTON TOTE BAG" is.
function isAllCaps(title) {
  const words = wordsOf(title).filter((w) => [...w].filter((c) => /\p{L}/u.test(c)).length >= 3);
  const cased = words.filter((w) => w !== w.toLowerCase() || w !== w.toUpperCase());
  if (cased.length < 2) return false;
  const upper = cased.filter((w) => w === w.toUpperCase()).length;
  return upper / cased.length >= 0.6;
}

// The same word three times, or twice in a row, reads as keyword stuffing.
function hasRepeats(title) {
  const words = wordsOf(title).map((w) => w.toLowerCase()).filter((w) => w.length >= 3 && !/^\d+$/.test(w));
  const counts = new Map();
  for (const w of words) counts.set(w, (counts.get(w) || 0) + 1);
  const three = [...counts.values()].some((n) => n >= 3);
  const twice = words.some((w, i) => i > 0 && words[i - 1] === w);
  return three || twice;
}

// Issues found in one title, without looking at other products.
function titleIssues(title, { maxLength = DEFAULT_MAX_LENGTH } = {}) {
  const issues = [];
  if (hasBadSpacing(title)) issues.push('spacing');
  if (isAllCaps(title)) issues.push('all-caps');
  if (charCount(title.trim()) > maxLength) issues.push('too-long');
  if (hasPromo(title)) issues.push('promo-text');
  if (hasSymbols(title)) issues.push('symbols');
  if (hasRepeats(title)) issues.push('repeated-words');
  return issues;
}

// Flags each product. Products with no problem are left out.
function auditProducts(products, { maxLength = DEFAULT_MAX_LENGTH } = {}) {
  const counts = new Map();
  for (const p of products) {
    const key = titleKey(p.title);
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return products.map((product) => {
    const issues = titleIssues(product.title, { maxLength });
    if (counts.get(titleKey(product.title)) > 1) issues.push('duplicate');
    return { product, issues };
  }).filter((r) => r.issues.length);
}

module.exports = { DEFAULT_MAX_LENGTH, auditProducts, titleIssues, hasPromo, hasSymbols, isAllCaps, hasRepeats, charCount };
