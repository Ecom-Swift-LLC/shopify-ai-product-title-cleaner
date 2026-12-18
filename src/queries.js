'use strict';

// Every operation here was validated against the 2026-07 Admin GraphQL schema.

const PRODUCT_FIELDS = `
  id
  title
  descriptionHtml
  productType
  vendor
  tags
  options { name values }`;

const PRODUCTS = `#graphql
query TitleCleanerProducts($first: Int!, $after: String, $query: String) {
  products(first: $first, after: $after, query: $query) {
    nodes {${PRODUCT_FIELDS}
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

const PRODUCTS_BY_ID = `#graphql
query TitleCleanerProductsById($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on Product {${PRODUCT_FIELDS}
    }
  }
}`;

// Smart collections only: a manual collection has no rules. `sources` is the current model;
// `ruleSet` is deprecated but still returned, and is read as well so that no rule is missed.
const COLLECTION_RULES = `#graphql
query TitleCleanerCollections($first: Int!, $after: String) {
  collections(first: $first, after: $after, query: "collection_type:smart") {
    nodes {
      id
      title
      ruleSet {
        rules { column relation condition }
      }
      sources {
        ... on CollectionConditionsSource {
          inclusion {
            conditions {
              ... on CollectionSourceInclusionConditionProductTitle {
                titleRelation: relation
                titleMatch: matchType
                titleValues: values
              }
            }
          }
        }
      }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

// Only the title is sent. The handle is left alone, so product URLs keep working.
const UPDATE_TITLE = `#graphql
mutation TitleCleanerUpdate($product: ProductUpdateInput!) {
  productUpdate(product: $product) {
    product { id title }
    userErrors { field message }
  }
}`;

module.exports = { PRODUCTS, PRODUCTS_BY_ID, COLLECTION_RULES, UPDATE_TITLE };
