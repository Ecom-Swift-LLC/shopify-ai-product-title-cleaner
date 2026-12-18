'use strict';

// A smart collection can pick products by their title ("title contains summer"). Changing a
// title can move a product in or out of such a collection.

// Does one value match this title? Returns null for a relation this version cannot evaluate.
function valueMatches(relation, value, title) {
  const text = String(title).toLowerCase();
  const wanted = String(value).toLowerCase();
  switch (relation) {
    case 'CONTAINS': return text.includes(wanted);
    case 'NOT_CONTAINS':
    case 'DOES_NOT_CONTAIN': return !text.includes(wanted);
    case 'EQUALS': return text === wanted;
    case 'NOT_EQUALS': return text !== wanted;
    case 'STARTS_WITH': return text.startsWith(wanted);
    case 'ENDS_WITH': return text.endsWith(wanted);
    default: return null;
  }
}

// rule: { relation, values, matchType }. "ALL" needs every value to match, "ANY" one of them.
function ruleMatches(rule, title) {
  const results = rule.values.map((v) => valueMatches(rule.relation, v, title));
  if (results.includes(null)) return null;
  return rule.matchType === 'ALL' ? results.every(Boolean) : results.some(Boolean);
}

// Names of the collections where a title rule gives a different answer for the new title.
// A relation that cannot be evaluated counts as affected when a value appears in one title
// and not the other.
function affectedCollections(titleRules, oldTitle, newTitle) {
  const affected = [];
  for (const collection of titleRules) {
    const changed = collection.rules.some((rule) => {
      const before = ruleMatches(rule, oldTitle);
      const after = ruleMatches(rule, newTitle);
      if (before === null || after === null) {
        return rule.values.some((v) => oldTitle.toLowerCase().includes(String(v).toLowerCase())
          !== newTitle.toLowerCase().includes(String(v).toLowerCase()));
      }
      return before !== after;
    });
    if (changed) affected.push(collection.title);
  }
  return affected;
}

module.exports = { valueMatches, ruleMatches, affectedCollections };
