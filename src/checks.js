'use strict';

const { wordsOf, factText } = require('./text');
const { hasPromo, hasSymbols, isAllCaps, charCount, DEFAULT_MAX_LENGTH } = require('./audit');

// Code-side checks on a proposed title. They catch common kinds of invented detail; they do
// not prove a title is accurate.

// Wording that makes a promise or names a material. Each is allowed only when the product
// facts already use it.
const CLAIMS = [
  'waterproof', 'water[- ]resistant', 'fireproof', 'unbreakable',
  'organic', 'vegan', 'cruelty[- ]free', 'biodegradable', 'recycled', 'eco[- ]friendly', 'sustainable',
  'hypoallergenic', 'non[- ]toxic', 'bpa[- ]free', 'antibacterial', 'dermatologist', 'clinically',
  'fda', 'certified', 'warranty', 'guarantee[d]?', 'lifetime', 'handmade', 'hand[- ]crafted',
  'premium', 'luxury', 'professional', 'original', 'genuine', 'authentic',
  'cotton', 'linen', 'wool', 'silk', 'leather', 'polyester', 'nylon', 'cashmere', 'bamboo',
  'stainless', 'aluminium', 'aluminum', 'brass', 'sterling', 'solid gold', 'oak', 'walnut', 'ceramic', 'porcelain',
];
const CLAIM_PATTERNS = CLAIMS.map((c) => new RegExp(`(?<![\\p{L}])(?:${c})(?![\\p{L}])`, 'iu'));

// Joining words that a tidy-up may add or drop without adding information.
const GLUE = new Set(['and', 'the', 'for', 'with', 'in', 'of', 'by', 'to', 'or', 'a', 'an', 'on']);

const numbersIn = (text) => (String(text).match(/\d+(?:[.,]\d+)*/g) || []).map((n) => n.replace(/,(?=\d{3}\b)/g, ''));
const stem = (word) => word.toLowerCase().replace(/(?<=\p{L}{3})s$/u, '');

// Returns a list of problems; an empty list means nothing was flagged.
function checkTitle(title, product, { maxLength = DEFAULT_MAX_LENGTH } = {}) {
  const problems = [];
  const facts = factText(product);
  if (/[\r\n\t]/.test(title)) problems.push('contains a line break or tab');
  if (/<[a-z/!]/i.test(title)) problems.push('contains HTML tags');
  if (charCount(title) > maxLength) problems.push(`${charCount(title)} characters, over the ${maxLength} limit`);
  if (hasPromo(title)) problems.push('still contains promotional text');
  if (hasSymbols(title)) problems.push('still contains decorative symbols');
  if (isAllCaps(title)) problems.push('still mostly capitals');

  const known = new Set(numbersIn(facts));
  const numbers = [...new Set(numbersIn(title).filter((n) => !known.has(n)))];
  if (numbers.length) problems.push(`numbers not in the product facts: ${numbers.join(', ')}`);

  const claims = [];
  for (const pattern of CLAIM_PATTERNS) {
    const hit = pattern.exec(title);
    if (hit && !pattern.test(facts)) claims.push(hit[0].toLowerCase());
  }
  if (claims.length) problems.push(`claims not in the product facts: ${claims.join(', ')}`);

  const seen = new Set(wordsOf(facts).map(stem));
  const unknown = [...new Set(wordsOf(title)
    .filter((w) => w.length >= 3 && !/\d/.test(w) && !GLUE.has(w.toLowerCase()) && !seen.has(stem(w)))
    .map((w) => w.toLowerCase()))];
  if (unknown.length) problems.push(`words not in the product facts: ${unknown.join(', ')}`);
  return problems;
}

module.exports = { checkTitle, numbersIn };
