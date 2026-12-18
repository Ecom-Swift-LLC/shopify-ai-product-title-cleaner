'use strict';

const crypto = require('crypto');

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', times: 'x', deg: '°' };
const MAX_DESCRIPTION_CHARS = 2000;

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body) => {
    if (body[0] !== '#') return ENTITIES[body.toLowerCase()] ?? match;
    const code = body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : Number(body.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

function htmlToText(html) {
  const stripped = String(html || '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|ul|ol|table)>|<br\s*\/?>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' ')
    .replace(/<[^>]*>/g, '');
  return decodeEntities(stripped)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

const WORD = /[\p{L}\p{N}]+/gu;
const wordsOf = (text) => String(text).match(WORD) || [];

// Letters, digits and nothing else, lower case. Two titles with the same key read the same.
const titleKey = (title) => wordsOf(title).join(' ').toLowerCase();

// Collapses runs of spaces and removes stray spaces at either end.
const tidySpacing = (title) => String(title).replace(/\s+/g, ' ').trim();

const optionsOf = (product) => (product.options || [])
  .filter((o) => !(o.name === 'Title' && o.values.length === 1 && o.values[0] === 'Default Title'));

function descriptionText(product) {
  return htmlToText(product.descriptionHtml).slice(0, MAX_DESCRIPTION_CHARS);
}

// The facts a new title may be built from.
function productFacts(product) {
  const options = optionsOf(product).map((o) => `${o.name}: ${o.values.join(', ')}`);
  const description = descriptionText(product);
  return [
    `Current title: ${product.title}`,
    product.productType ? `Product type: ${product.productType}` : null,
    product.vendor ? `Vendor: ${product.vendor}` : null,
    product.tags && product.tags.length ? `Tags: ${product.tags.join(', ')}` : null,
    options.length ? `Options: ${options.join('; ')}` : null,
    description ? `Description:\n${description}` : null,
  ].filter(Boolean).join('\n');
}

// Every word a new title may use, without the labels that productFacts adds.
function factText(product) {
  return [
    product.title,
    product.productType,
    product.vendor,
    ...(product.tags || []),
    ...optionsOf(product).flatMap((o) => [o.name, ...o.values]),
    descriptionText(product),
  ].filter(Boolean).join('\n');
}

// Changes whenever anything a draft was based on changes.
const sourceHash = (product) => `h${crypto.createHash('sha256')
  .update(`${productFacts(product)}\n${product.descriptionHtml || ''}`)
  .digest('hex').slice(0, 16)}`;

module.exports = { htmlToText, wordsOf, titleKey, tidySpacing, productFacts, factText, sourceHash, MAX_DESCRIPTION_CHARS };
