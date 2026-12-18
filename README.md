# shopify-ai-product-title-cleaner

Find the Shopify product titles that shout, ramble, stuff keywords or repeat each other, have Claude propose a tidier one from facts already in the product, and change only the rows you approve.

We built this because catalog titles decay. A supplier import arrives in capitals, someone pastes `FREE SHIPPING` into a name, three products end up called "Wool Throw". Fixing them by hand is slow, and fixing them with a rewrite tool is risky when it invents a material or breaks a smart collection that selects by title. This tool checks both.

**Free audit for your own store while you're here:** [audit.ecomswiftllc.com](https://audit.ecomswiftllc.com/?utm_source=github&utm_medium=repo&utm_campaign=shopify-ai-product-title-cleaner) checks SEO, speed, CRO and AI visibility in one pass.

## Example

The output below comes from a seven-product sample catalog with a mock store and canned model answers. `sptc audit` is read-only and needs no AI key:

```
$ sptc audit
Scanned 7 product(s): 6 have a title worth tidying.
  all-caps, promo-text, symbols    ORGANIC COTTON TOTE BAG!!! FREE SHIPPING
  too-long, repeated-words         Stainless Steel Water Bottle Bottle 750 ml Insulated Water Bottle Bottle
  promo-text, symbols              ★ Linen Cushion Cover - 50% OFF SALE ★
  spacing                           Ceramic  Mug
  duplicate                        Wool Throw
  duplicate                        Wool Throw
```

`draft` asks Claude for a proposal per flagged product and writes a review CSV. Nothing in the store changes:

```
$ sptc draft --out titles.csv
Wrote 6 row(s) to titles.csv: 5 drafted, 1 to check, 0 left as they are.
Review the file, put "yes" in the approve column, then run: sptc apply titles.csv
```

The one to check is the point of the code-side checks. The model added a word the product never mentions, and that row in the CSV carries a note:

```
new_title: Insulated Stainless Steel Vacuum Water Bottle 750 ml
notes:     check: words not in the product facts: vacuum
```

Approve five rows and preview the change:

```
$ sptc apply titles.csv
  skip     row 4  ★ Linen Cushion Cover - 50% OFF SALE ★: a title condition of Sale would match differently (--force to write anyway)
  change   row 2  ORGANIC COTTON TOTE BAG!!! FREE SHIPPING  ->  Organic Cotton Tote Bag
  change   row 5   Ceramic  Mug  ->  Ceramic Mug
  change   row 6  Wool Throw  ->  Wool Throw Grey
  change   row 7  Wool Throw  ->  Wool Throw Oat
Dry run: 4 to change, 1 skipped, 0 invalid. Add --write to apply.
```

The cushion was skipped because a smart collection called Sale selects products whose title contains "sale". Take the word out and the product leaves the collection. [`examples/titles.sample.csv`](examples/titles.sample.csv) is the file from this run.

## Features

- **Finds problem titles without AI.** Capitals, over-long titles, promotional text, decorative symbols, repeated words, stray spaces and duplicate titles. The rules are in the table below.
- **Claude proposes, from facts only.** It sees the title, product type, vendor, tags, options and the first 2,000 characters of the description. It is told to keep the brand, model, size and colour already in the title and to add nothing.
- **Code checks every proposal.** Numbers, claim words (`organic`, `waterproof`, `leather`, `certified`...) and plain words that appear nowhere in the product facts are flagged as `check:`. Leftover promo text, symbols, capitals and length are flagged too.
- **Collection-aware.** Reads the title conditions of your smart collections and skips a change that would move a product in or out of one. The check runs again at apply time.
- **Spacing needs no AI.** A title whose only problem is extra spaces is fixed by code, so a spacing-only run needs no API key.
- **A human approves every change.** `apply` touches only rows with `yes` in the `approve` column, and is a dry run until you add `--write`.
- **Careful writes.** Only the title is sent. The product's URL handle is not touched, so no link breaks and no redirect is needed. A product edited after drafting is skipped.
- **Backup first.** The previous title of every product about to change is saved to a CSV before the first write.
- **Built for real catalogs.** Paginates the whole store and retries HTTP 429, 5xx and `THROTTLED` responses.

### What the audit looks for

| Issue | Flagged when |
| --- | --- |
| `all-caps` | Two or more words of three letters or more, and at least 60% of them fully capitalised. `LED TV 4K` and `USB-C Cable` pass. |
| `too-long` | More than 70 characters (change with `--max-length`). |
| `promo-text` | `sale`, `on sale`, `clearance`, `discount`, `free shipping`, `50% off`, `best seller`, `new arrival`, `buy now`, `cheap`, `special offer`, `limited time`, `hot sale`, `hot deal`. Whole words only, so `Wholesale` passes, and `Hot Sauce` and `Limited Edition` are not flagged. |
| `symbols` | `!`, stars, check marks, arrows, `~`, `*`, and emoji. `™`, `®` and `©` are not flagged. |
| `repeated-words` | The same word of three letters or more three times, or twice in a row. |
| `spacing` | Leading or trailing spaces, double spaces, tabs or line breaks. |
| `duplicate` | Two products whose titles are the same ignoring case and punctuation. |

A flag means "look at this", not "this is wrong": a brand called `Yahoo!` or a product called `Mug Mug` will be flagged, and you can leave the row unapproved.

## Installation

```bash
npm install -g github:Ecom-Swift-LLC/shopify-ai-product-title-cleaner
sptc --help
```

Or from a clone:

```bash
git clone https://github.com/Ecom-Swift-LLC/shopify-ai-product-title-cleaner.git
cd shopify-ai-product-title-cleaner
npm install
node bin/sptc.js --help
```

Requires Node.js 18+. The only dependency is the official Anthropic SDK (`@anthropic-ai/sdk`), used by `draft`.

### Credentials

You need an Admin API access token for your store with these scopes:

| Scope | Needed for |
| --- | --- |
| `read_products` | `audit`, `draft`, `apply` (also reads your collections' rules) |
| `write_products` | `apply --write` |

For `draft`, create an API key in the [Claude Console](https://platform.claude.com/).

```bash
export SHOPIFY_STORE_DOMAIN=my-store.myshopify.com
export SHOPIFY_ADMIN_ACCESS_TOKEN=shpat_xxxxxxxxxxxxxxxxxxxxxxxxxxxx
export ANTHROPIC_API_KEY=sk-ant-xxxxxxxx      # draft only
```

In PowerShell, use `$env:SHOPIFY_STORE_DOMAIN = "my-store.myshopify.com"` and the same form for the other two.

## Usage

```
sptc audit [--query <search>] [--max-length <n>] [--json]
sptc draft --out <titles.csv> [--query <search>] [--max-length <n>] [--limit <n>]
           [--case title|sentence] [--language <name>] [--model <id>] [--no-fallback]
sptc apply <titles.csv> [--write] [--force] [--backup <file>]
```

| Option | Command | What it does |
| --- | --- | --- |
| `--query` | audit, draft | Shopify product search, for example `status:active` |
| `--max-length` | audit, draft | Titles longer than this are flagged (default 70) |
| `--json` | audit | Machine-readable report |
| `--limit` | draft | Stop after this many flagged products |
| `--case` | draft | `title` (default) or `sentence` capitalisation |
| `--language` | draft | Write the titles in this language |
| `--model` | draft | Claude model id, default `claude-opus-5-5` |
| `--no-fallback` | draft | Turn off the server-side refusal fallback |
| `--write` | apply | Actually update the store |
| `--force` | apply | Write even if the product changed after drafting, or a collection rule would match differently |
| `--backup` | apply | Where to save the previous titles (default `titles-backup-<time>.csv`) |

`audit` exits with code `1` when it finds something, so it can run on a schedule.

In the CSV you can edit `new_title` to anything you like before approving it. Keep every column and the comma-separated layout when you save. `apply` reads `approve`, `product_id`, `new_title` and `source_hash`; the others are for you. `source_hash` is how a product edited after drafting is noticed.

Duplicates are the hard case. Claude may add a detail only when the product's options, type, vendor or tags really tell the products apart, such as a colour. If nothing does, the row comes back with an empty `new_title` and a note, and the fix is yours to make.

### Cost and privacy

`audit` and `apply` make no AI requests. `draft` makes one request per flagged product, except products whose only problem is spacing. Each request contains that product's title, type, vendor, tags, options and the first 2,000 characters of its description. It sends no customers, orders or prices. Check current prices on [Anthropic's pricing page](https://www.anthropic.com/pricing); `--model claude-haiku-5-5` costs less than the default.

### As a library

```js
const { ShopifyGraphQLClient, fetchAllProducts, auditProducts } = require('shopify-ai-product-title-cleaner');

async function main() {
  const shopify = new ShopifyGraphQLClient({
    shop: process.env.SHOPIFY_STORE_DOMAIN,
    accessToken: process.env.SHOPIFY_ADMIN_ACCESS_TOKEN,
  });
  const flagged = auditProducts(await fetchAllProducts(shopify, { query: 'status:active' }));
  for (const { product, issues } of flagged) console.log(issues.join(', '), product.title);
}

main();
```

**A tidy title is only part of how a product reads to shoppers and search engines.** If you want a second look at the rest of the page, the [free store audit](https://audit.ecomswiftllc.com/?utm_source=github&utm_medium=repo&utm_campaign=shopify-ai-product-title-cleaner) covers titles, meta data, speed and structured data in one pass.

## What it does NOT do

- **Doesn't see every use of a title.** Smart collection conditions are checked. Apps, Shopify Flow, search and filter settings, product feeds, redirects and external scripts that match on a title are not. Check them before approving.
- **Doesn't see collection conditions the API reports as unknown.** A condition type this version cannot read is invisible to the collection check.
- **Doesn't change the handle.** The URL stays as it was, so a cleaned title and an old handle can disagree. Change the handle yourself if you want them to match, and set up the redirect.
- **Doesn't change the SEO title.** A product with no custom SEO title shows its product title in search results, so those will change with it. A custom SEO title is left alone.
- **Doesn't touch variants, collections, pages, blog posts or translations.** Product titles only. A translated title is not updated when the original changes.
- **Doesn't prove a title is accurate.** The checks catch numbers, claim words and plain words that appear nowhere in the product facts. A model can still swap one true fact for another, or reorder words so a title reads differently. Read every row.
- **Doesn't know your brand rules.** `--case` and `--language` are all it takes. It will not follow a naming scheme such as `Brand - Product - Colour`.
- **No one-command undo.** The backup CSV lists each product's previous title.
- **Has not been run against a live store or the live Claude API.** The tests use a mock Shopify client and canned model answers, plus one check of the request the Anthropic SDK builds. The GraphQL operations were validated against the 2026-07 Admin API schema. Try it on a few rows first.

## FAQ

**Can't I do this in the Shopify admin?**
Yes, and for a handful of titles that is the simplest way. This tool is for finding the titles across a whole catalog, checking collections before you change them, and keeping a backup.

**Why was a row skipped?**
Either the product was edited after you drafted (draft again), or a smart collection selects by title and the change would move the product in or out of it. Update the collection first, or use `--force` if that is what you want.

**Does it work without a Claude key?**
`audit` and `apply` do, and so does a `draft` where every flagged title only has a spacing problem.

**Want to see what else your catalog is missing?** Our [free Shopify tools](https://www.ecomswiftllc.com/free-tools) cover more of the checklist.

## Related Shopify tools

- [`shopify-ai-seo-meta-writer`](https://github.com/Ecom-Swift-LLC/shopify-ai-seo-meta-writer): the same draft, review and apply workflow for SEO titles and meta descriptions.
- [`shopify-ai-product-description-writer`](https://github.com/EcomswiftLLC/shopify-ai-product-description-writer): finds missing, thin and duplicate product descriptions and drafts new ones.
- [`shopify-ai-tag-cleaner`](https://github.com/Ecom-Swift-LLC/shopify-ai-tag-cleaner): merges messy product tags without breaking the collections that use them.
- [`shopify-product-csv-linter`](https://github.com/EcomswiftLLC/shopify-product-csv-linter): checks a product CSV before you import it.
- [`shopify-redirect-manager`](https://github.com/Ecom-Swift-LLC/shopify-redirect-manager): audits and imports URL redirects, for when you do change a handle.

## Contributing

Issues and pull requests are welcome, especially titles it flags when it should not.

```bash
npm install
npm test
```

## Roadmap

- A restore command that reads the backup CSV.
- Variant titles and collection titles.

## Need help?

This project is maintained by **Ecom Swift LLC**, a Shopify Partner.

- 🛍️ Shopify Partner Directory: https://www.shopify.com/partners/directory/partner/waowy
- ✉️ Email: support@ecomswiftllc.com
- 💬 WhatsApp: https://wa.me/16312511767

## License

MIT © Ecom Swift LLC

---

Want your catalog cleaned up without breaking collections? [Get a free store audit](https://audit.ecomswiftllc.com/?utm_source=github&utm_medium=repo&utm_campaign=shopify-ai-product-title-cleaner) (SEO, speed, CRO, AI visibility) or browse our other [free Shopify tools](https://www.ecomswiftllc.com/free-tools). We're **Ecom Swift LLC**, a Shopify Partner Agency: [www.ecomswiftllc.com](https://www.ecomswiftllc.com).
