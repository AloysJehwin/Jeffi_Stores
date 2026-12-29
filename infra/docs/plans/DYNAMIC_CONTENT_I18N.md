# Translating store content

`I18N.md` covers words the code owns (catalogs). This covers words a store owns: anything kept in the database and
shown to people, such as product names, category descriptions, homepage blocks or policy pages. Each one can be
translated into every language the store offers, when the store's staff ask for it: nothing is translated, and no
money is spent, on its own. Entities plug in through the registry (see "Adding an entity").

Not translated: numbers, prices, quantities, SKUs and other codes, emails, phone numbers, URLs. They are never
registered.

## Model

- **Source text stays where it is**, in its own column, in the store's content language. Nothing is rewritten.
- The content language is the `site_settings` key `content_locale`, else the store's default (`locale_default`),
  else English. Targets are the store's other enabled languages (`getStoreLocales()`). A store with one language
  queues nothing and reads nothing.
- **One table**, `content_translations` (tenant set, owner admin-service, `admin-service/database/tables/translations.sql`):

| Column | Meaning |
|---|---|
| `entity`, `entity_id`, `field`, `locale` | what is translated; unique together. `entity_id` is text so any key type fits |
| `text` | the translation; null until the first one lands |
| `source_hash` | sha256 of the source `text` was made from; null before the first |
| `origin` | `machine` or `human` |
| `engine` | `free` or `ai`: what a machine row was asked of; null on staff text |
| `status` | `pending` (asked for), `ready`, `stale` (the source changed since), `failed` |
| `queued_at`, `attempts`, `locked_until`, `last_error` | the queue |
| `model`, `translated_at`, `translated_by`, `updated_at` | provenance |

The rows with `status = 'pending'` are the queue; there is no second table.

## Registry

`infra/shared/store-core/src/lib/i18n/content/registry.ts`. Each entity names its table, id column, the column the
change sweep watches (`updated_at`), which rows are live, the admin scopes, a one-line prompt context, and its fields:

| Policy | Use for | Effect |
|---|---|---|
| `translate` | descriptive text | translated |
| `transliterate` | names people say aloud (a person, a place, a brand shown in the local script) | written in the target script, meaning unchanged |
| `keep` | brand names, people's names, addresses, codes that must stay as written | never queued; listed so the choice is explicit |

Field `kind` (`short`, `long`, `html`, `lines`) sets the prompt: `html` keeps every tag and attribute; `lines` is a
`text[]` column sent one item a line and accepted only with the same number of lines.

Products: `name`, `short_description`, `description` (html), `meta_title`, `meta_description`, the in-the-box, usage,
care, safety, best-before and replacement texts and the AI copy (`ai_features`, `ai_use_cases` as lines) translate.
Categories: `name`, `short_name`, `tagline`, `description`, `meta_title`, `meta_description`, `seo_content` translate.
The catalog entities (`entities/catalog.ts`, spread into the registry) are under "Catalog" below.

## Engines

| | Free ("Translate") | AI ("AI translate") |
|---|---|---|
| Runs on | the platform's own model (`translate-service`, IndicTrans2) behind the gateway's `/v1/translate` | a language model through `aiChat` (`feature: 'content_translation'`) |
| Costs the store | nothing | the gateway's store price; shown before it runs and after |
| Offered to | every store | plans with storefront AI |
| Client | `mt.ts` | `translate.ts` |

The free model takes plain segments: `mt.ts` cuts HTML, lists and paragraphs apart and puts them back, so markup
never reaches it. Both replies pass the same checks (`acceptTranslation`): non-empty, every number and HTML tag of
the source kept, not absurdly long, and written in the language's script (`script.ts`). The AI prompt names that
script, a retry skips the gateway's reply cache, and translation memory and staff saves are held to the same guard.
A model asked for Tamil can answer in Hindi; without the guard such a reply was kept, copied to other records by
memory and replayed from the cache. **Repair** (the backfill panel) finds machine text in a foreign script and
queues it again on the free engine.

## Writes

1. **A source change only marks** (`queue.ts`, `markChanged`): translations of old text become `stale`, rows whose
   source is back become `ready`, machine rows with nothing left to translate are removed, and memory copies what
   was translated before. The cron's sweep does this for every writer, by `updated_at > cursor`.
2. **Asking on save** (`save.ts`, `prompt.ts`): a save path calls `const saved = await trackTranslations(entity,
   [id])` before it writes and `await saved()` after. When translatable text is new and not translated, it leaves the
   short-lived `jeffi_translate_prompt` cookie, and `TranslatePrompt` (mounted in the admin layout) asks: Translate,
   AI translate (about how much) or Not now. Draft autosaves do not ask.
3. **A request** (`requestTranslations`, pure part `planRequest`): rows that are missing, out of date, failed or in
   the wrong script become `pending` with the engine picked; AI also redoes what only the free engine wrote. Staff
   text is left alone unless one field is asked by name (`force`).
4. **Translate** (`worker.ts`): claims pending rows with `FOR UPDATE SKIP LOCKED`, reads the current source at that
   moment, groups by engine, language and policy into batches of about 6,000 characters, and writes guarded
   (`origin = 'machine' AND status = 'pending' AND queued_at = <claimed>`), so a human edit or a newer request
   during the call wins. A row with no engine is never claimed. The AI prompt carries a glossary (the store's brand
   names), and model numbers, SKUs, units and anything in `{}` are kept.
5. **Failures**: an error is retried, then marked `failed` after 5 attempts. An empty wallet or an unavailable free
   engine stops that engine; a request made in the admin is then withdrawn, so nothing is left half done.
6. **Human edits** (`admin.ts`): saving in the tab writes `origin = 'human'`, `status = 'ready'` and the current
   source hash. Saving it empty removes the translation.

Job state is one `site_settings` row, `cron_content_translation` (JSON: `paused`, `cursors` per entity, `backfill`,
`orphansAt`); the `cron_` prefix keeps it from voiding the settings cache. A run merges its progress into a fresh
read, so a pause or a new backfill started meanwhile wins.

## Backfill

Existing content is translated when the owner starts it with an engine. `backfillStep` queues two pages of 500 live
ids per entity a run, from the last id saved in the job state, so it resumes after a crash or a deploy. Before an AI
run the panel shows `estimateBackfill()`: rows, characters and an upper-bound price from the store's AI price list
(`aiChargeInr('text', 'auto', ...)`, the dearest row, times the margin). The `content_translation` job (every 5
minutes, per store through the fan-out) spends at most `CONTENT_TRANSLATION_MAX_CALLS` (default 12) gateway calls a
run. `paused` stops the job (the panel's Pause); starting a backfill clears it. Translations of deleted records are
removed once a day.

## Reads

`overlay.ts`:

```ts
const locale = await contentLocaleForRequest()           // null when the request is in the content language
const rows = await localizeRows(products, locale, PRODUCT_CARD)   // product fields + nested `categories`
const one = await localizeOne(product, locale, PRODUCT_PAGE)
```

- One query for every entity and row in the call (`entity = ANY`, `entity_id = ANY`, `locale = $1`), memoised per
  request (React `cache`). Returns copies; the input rows are never changed (they may be cached objects).
- Serves `ready` and `stale` rows. Anything else falls back to the source text.
- A spec says where the entity sits: the row itself, a nested object (`at: 'categories'`), or flat joined columns
  (`id: 'category_id', columns: { name: 'category_name' }`). Presets: `PRODUCT_CARD`, `PRODUCT_PAGE`, `CATEGORY`,
  `CATEGORY_LINK`, `CATEGORY_PAGE`. `slug: true` also lays the language's own slug over `slug` (links only; filter
  rows such as `CATEGORY` keep the store's). `localizeGroups` does a list of groups with child rows (a category and its products) in two
  lookups.
- A failed read (the table missing on a store not yet released, a timeout) serves the source.
- Must run **outside** `cachedStoreRead` loaders: those keys hold no locale and their loaders may not read headers.

Language of a request: storefront pages use the URL prefix (`x-jeffi-locale`); storefront APIs also take
`?locale=xx` when the store offers it (mobile and partners); otherwise the cookie the middleware forwards. Edit
forms, pickers and what the admin API hands to other tools (and so public-api's admin gateway) return the source.
Read-only staff screens opt in to the staff member's own language (below).

Wired for products and categories: product page (row, its category and parent, related products, metadata), the
listing (cards, category sidebar, category banners), the categories index and category page (row, parent,
subcategories), home product rows, main categories, category showcase and deal of the day, `/api/products` and
`/api/search` (both take `?locale=`). mobile-service proxies the storefront APIs, so the app gets translations by
sending the locale header or `?locale=`.

## Search

`content_translations` has a GIN index on `to_tsvector('simple', text)`. `buildProductSearchClause` takes an
optional `{ idCol }`; with it a product also matches when any of its translated names, in any language, matches the
query (`translationMatchClause`). The tsquery is built with Unicode letters and marks (`\p{L}\p{M}\p{N}`), so Indian
scripts survive; a query with no ASCII word no longer matches everything (it used to fall back to `TRUE`). Ranking is
unchanged: a translated hit ranks like a fuzzy one. Callers passing `idCol`: the storefront listing, `/api/products`,
`/api/search` (whose category suggestions also match translated names, and which no longer lists three arbitrary
categories and brands for a query with no Latin word), the customer chat agent's product search and the WhatsApp
catalog match. Admin searches stay on the source text.

## Messages and documents

A message goes in its recipient's language: their `preferred_locale`, else the store default (`recipientLocale`,
`mailFor`). Store content inside it goes through the overlay in that language.

- Registered in `entities/messaging.ts`: `campaign` (id `kind`: email subject and body, SMS, push title and text)
  and `broadcast` (Mailer: subject, email subject and preview text, a rich-text body written in the composer, push).
  jsonb copy is read through a field's `column` SQL. Library templates have their own copy per language and are not
  registered. Campaign PATCH and publish and Mailer POST and PATCH ask on save. The Translations tab is on the
  campaign view page and on a draft, scheduled or sending broadcast.
- Sends use `lib/messaging/content.ts`. `forRecipient(rows, locale, specs)` overlays rows. `customerLines(items,
  person)` gives the lines in the customer's language for the email, and `{ value, localized }` for WhatsApp, SMS
  and push: `value` fills the approved English template, `localized` a translated one. A WhatsApp template in their
  language goes out only when it is approved; otherwise the English template, with English values, so one message
  never mixes languages.
- Presets: `CAMPAIGN_COPY`, `BROADCAST_COPY`, `ITEM_NAME` (cart, wishlist and stock lines), `PRODUCT_LINE`,
  `LINE_NAME` (order lines: the name kept on the line).
- messaging-service: the email shell's `lang` and reply hint follow the template's language (`shellIn`).
- document-service (`lib/item-names.ts`): a line's name is the product `name` translation whose `source_hash` matches
  the name kept on the line, so a product renamed since shows only the name it was sold under. Tax invoices and
  receipts keep that name and add the translation below it; quotations show the translation.
- The prompt context keeps `{x}`, `{{x}}` and `{#if}` blocks as written.
- Not translated: numbers, prices, codes, emails, phone numbers, URLs; values a store types for a broadcast's
  WhatsApp or SMS template (they would mix languages); supplier purchase-order emails.

## Admin

Components in `infra/shared/store-core/src/components/admin/translations/`.

- Edit pages have **Details / Translations** tabs (`RecordTabs`; the form stays mounted, so unsaved edits survive).
  Pages that already have their own tabs add one (Homepage, `?view=translations`). Bank offers have no edit page and
  keep an inline panel.
- `TranslationsPanel`: one language at a time (`AdminSelect`); per field the original, its status (missing, out of
  date, failed, done) and who wrote it, an editable translation, and Translate / AI translate. The same two buttons
  translate the whole record. Replacing staff text asks first. Related records (a product's FAQs and photos) are
  picked from a second dropdown. Without the write scope it is read-only.
- "Translate existing content" expands `ContentBackfill` (counts, the free and the AI start, pause, resume,
  progress, repair); it takes no props, so a Settings page can mount it on its own.
- Routes: `/api/admin/translations` (GET panel, PUT human text, POST translate with `engine`) and
  `/api/admin/translations/backfill` (GET estimate and progress, POST start, pause, resume or repair). Reading needs
  the entity's read scope, every change its write scope.

## Catalog

Entities in `entities/catalog.ts`; runtime helpers in `catalog-terms.ts`, `catalog-slugs.ts`, `catalog-read.ts` and
the job steps in `catalog-jobs.ts`.

- **Brands** (`brand`): tagline, description, story, warranty and return notes, SEO text. The name is `keep`, and so
  is the slug. Brand pages and the brands index read them; the brand edit page has the panel.
- **Attribute, spec and option texts** (`catalog_term`): material, finish, colour, size, grade, pack size, safety
  rating, target audience, spec names and values, variant types and names, sub-variant names and attributes. Each
  distinct text is one `catalog_terms` row (id = `termId`: lower case, `_` and spaces folded), translated once for
  every product. The job harvests them before each sweep (changed products; a full pass a day drops unused texts).
  Codes and numbers (`M6`, `40mm`) are left out. Reads: `localizeProductPage` translates the columns and option names
  and passes `term_labels` for the spec table; `labelFacets` adds a `label` beside each facet `value`, so filters,
  URLs and counts keep the raw value; cart and wishlist lines, the variants API and compare cards translate theirs.
  Order lines (`localizeOrderLines`, `/api/orders` and `/api/orders/[id]`) translate the snapshot's "Variant / Option"
  part by part and put the translated suffix back on the product name. The **glossary** (Products → Glossary,
  `/admin/products/glossary`) lists every term in one language at a time, searchable and filtered by to review, not
  translated or approved; each term has Translate and AI translate, and approving saves the machine's text as human. It reads
  `/api/admin/translations/glossary` (`products:read`) and writes through `/api/admin/translations`.
- **FAQs and media** (`product_faq`, `category_faq`, `product_media`): staff questions and answers, photo alt text and
  captions, on the product and category pages.
- **Reviews** (`review`, `perRowLanguage`): each review is in its author's language (`detectScriptLocale`, by
  script), so it is translated into every store language but its own, the content language included. The reviews
  API (`?locale=`) returns `original_title`, `original_comment` and `translated_from`; `ProductReviews` shows
  "Translated from Tamil · Show original". Homepage testimonials show the translation. The public reviews GET returns
  approved reviews only, plus the signed-in shopper's own pending one.
- **Slugs** (`content_slugs`, products and categories): after each cron drain a translated name gets its own slug in that
  language (`unicodeSlug`: letters and marks of any script, never another record's slug in any language, `-2` ...
  on a clash). A changed name gets a new slug and the old one stays as history. A page reached by any slug of a
  record, the store's own included, permanently redirects to the request language's slug (query kept); APIs and the
  business pages resolve any slug to the store's (`storeSlug`). hreflang alternates, the canonical and the sitemap
  use each language's slug. Category filter values (`?category=`) stay the store's slug. Brands keep one slug.
  Data shared with filters or the app keeps the store's `slug` and adds `link_slug` for web links (`withLinkSlugs`,
  `applyLinkSlugs`): `/api/categories`, the homepage model's main categories, showcase and fallback hero. Site menu
  links to `/products/…` and `/categories/…` are rewritten for shoppers in `getSiteChrome` (`localizeCatalogHrefs`).
- **Search**: a query with a non-Latin word also finds products whose material, finish, colour or a spec value
  matches a translated term (`termMatchClause`).
- Product rails that load their own rows (frequently bought together, also viewed, for you, buy again, business
  home), homepage extras (testimonials, countdown, spotlight, bundles, back in stock, tabs, slides), compare and
  recently viewed (which keeps each language's name and slug as viewed) read in the visitor's language.

## Staff screens

`staff.ts`: `contentLocaleForStaff()` is the signed-in staff member's language when the store translates into it
(never the content language itself), else null. `localizeForStaff(rows, specs)` and `localizeListsForStaff({...}, specs)`
(several lists, one lookup) lay the translation over rows a read-only list or detail returns; the presets
`STAFF_PRODUCT_LINE` (`product_id` / `product_name`), `STAFF_PRODUCT_NAMED` (`product_id` / `name`),
`STAFF_PRODUCT_ROW`, `STAFF_PRODUCT_NESTED` (`products: { id, name }`) and `STAFF_VALUATION_ROW` name the shapes.
Wired: the order detail's lines, the inventory's ledger, valuation and batch views, the inventory overview's lists and
the reviews list. Never on an edit form, a picker whose value is saved, or a document for a customer or courier
(invoices, packing slips, labels): those keep the source text. Filter option lists stay source too, since a filter
matches the stored value.

## Cost

Every call is an `ai_usage` row with feature `content_translation` (label "Content translation"), billed to the
store's wallet like any AI feature, so Finance's AI costs show it per store. The panel sums this month's rows.

## Edge cache

- CloudFront keys on the path, and a translated page lives under its prefix (`/ta/products/x`), so each language is
  its own entry. `edgeCacheControl` judges the routed path (prefix removed), so prefixed pages are cacheable like
  the default ones. The unprefixed page with a `jeffi_locale` cookie is a 307 (`no-store`); the cookie is already in
  the key. Nothing to change.
- The in-app store cache (`cachedStoreRead`) stays language-free because the overlay runs after it.
  `content_translations` is deliberately not in `TABLE_DOMAINS`: the worker writes constantly during a backfill and
  would void the whole catalog cache each time.
- A new translation shows at the edge after `s-maxage` (60 s) plus `stale-while-revalidate` (300 s).
- Storefront API answers depend on the cookie or `?locale=`; they are not in `PUBLIC_PATH`. If they ever are, the
  key must hold `locale`.

## Site content

Store-written site text: entities in `content/entities/site.ts`, sources and overlays in `content/site-content.ts`,
both through the walkers in `lib/site/translatable.ts` (one walk lists the texts and puts translations back, so the
keys stored are the keys looked up).

| Entity | Record | What is translated |
|---|---|---|
| `site_page` | a `site_pages` row (Site Builder) | its title and every block of `published_doc`: headings, body, buttons, captions, alt text, link labels, menus, footer, announcement bar, hero slides, section config copy, composed trees, code sections |
| `homepage_section` | a `homepage_sections` row (Site Builder off) | `title`, `subtitle`, `eyebrow`, `cta_label` and the copy in `config` (category tabs, spotlight, countdown deals, ...) |
| `hero_slide` | a `hero_slides` row | `title`, `subtitle`, `badge_text`, `cta_label` |
| `store_text` | one record, `storefront` | Site Controls' tagline, store description, about copy, opening hours and the stat labels |
| `store_policy` | a policy slug | the generated policy: title, description, each heading and body line |

- **Sources.** An entity whose text is not plain columns has a `source` in the registry: `load(ids)` returns each
  record's texts by field key, with a label for the admin panel; `field(key)` accepts a dynamic key (the queue, the
  sweep and the PUT validate through it); `all()` lists a fixed set of ids (store texts, policies) for the sweep,
  the backfill and orphan cleanup, which have no rows to page through.
- **Field keys are paths**: `b.<blockId>.<prop>`, `b.<id>.config.<path>`, `b.<id>.slides.<i>.<col>`,
  `b.<id>.<list>.<i>.<key>`; in code sections `b.<id>~t.<node>` (text), `b.<id>~r.<node>` (a rich paragraph, as
  html) and `b.<id>~a.<node>.<attr>`; rows `title`, `config.<path>`; policies `s.<n>.heading`, `s.<n>.body.<line>`;
  store texts `meta_tagline`, `stats.<n>.label`. A path over 60 characters is stored as `#` plus 24 hex of its
  sha256 (`#~r` for html). Only copy keys are walked (`TEXT_KEYS`); links, images, icons, colours, ids, slugs and
  lone lowercase tokens never are. A translated rich paragraph must parse back with the source's marks, and links
  keep the source's href, or the source shows.
- **Translation memory** (`memory.ts`): after planning, a pending machine row whose source hash matches a ready row
  (any record or entity, human first) takes that text instead of a gateway call
  (`idx_content_translations_memory`). The same footer on three layouts is paid for once.
- **Reads**, outside the cached loaders: `getShopperPage` (page.ts, chrome.ts, code-chrome, card.ts) and
  `siteLayoutState(surface, locale)` for Site Builder; `shopperSections` and `loadSectionData` in
  `homepage-model.ts` for the tables and hero slides; `shopperStorefrontContent()` for RootLayout, ContentBlocks,
  the site data layer and the support page, `localizeStorefrontContent` in `/api/store-config`; `shopperPolicies()`
  and `shopperPolicyBySlug()` for `/legal` and the app's `/api/legal` JSON (`?locale=` honoured; private, `Vary:
  Accept-Language, Cookie`). Previews, the canvas and admin read the store's own words.
- **Built-in copy**: the flagship's default About story and figures come from `storefront.home.about` catalog keys
  in `loadSectionData` (`ABOUT_STAT_KEYS` maps the stored English labels), so the app's home JSON reads like the web;
  the legacy category hero's names go through the `category` overlay (its badges were catalog keys already).
- **Rewards game**: prize labels live in the section's `config.prizes.<n>.label` (`homepage_section`).
  `prizeTranslations(gameKey, locale)` and `translatePlay` lay them over a play's stored `prize_label` (a prize
  renamed since keeps the label it was won with) in the game routes, `/api/account/coupons`, `/api/coupons/apply` and
  `/api/user/review-coupons`. A won coupon's description is built from `storefront.home.rewards.couponDescription`:
  written in the store's content language, shown in the shopper's (`wonCouponDescriptions`).
- **Site data layer** (`lib/site/data`, code sections and the AI site builder's pages): `dbSiteData` and the taxonomy
  loaders overlay products, the product page (and its attribute names and values through catalog terms),
  categories, category pages and FAQs, brand pages and the brand index, reviews and offers. Slugs stay the store's
  own there: its links and lookups go by them.
- **Composed blocks**: `loadComposedData` lays the language over each data node (cards with their own slugs,
  categories with a `link_slug` the grid links by, review quotes and their product's name, offers), reading the
  locale once per block. The homepage's data sections (`loadSectionExtras`) overlay their own rows.
- **Previews**: verifying a preview token marks the render (`preview-scope.ts`, React's per-request cache), and
  `contentLocaleForRequest` and `readerLocale` then return null: an admin preview on the storefront shows the draft,
  its data sections and the page around it in the store's own words.
  `resolvePageSections` (the Redis layout cache behind the skeletons) stays untranslated: it carries types only.
- **Writes**: `publishSiteDraft` and `rollbackPage`, the homepage publish route and the settings route (for
  `store_text`, and for the policies when a store identity field they use changes, `POLICY_INPUT_KEYS`) ask on save.
  The sweep marks the rest by `updated_at` (imports, onboarding, the studio) and looks again at every policy id once
  the store has policy rows, which covers a release that changes a template and identity written by the controller.
- **Admin**: `SiteTranslationsCard` (a picker plus `TranslationsPanel`) in the Translations tab of Site Builder
  (pages), Homepage (sections and slides, when no draft is open) and Site Controls' storefront tab (store texts and
  policies). A page's fields
  sit under their block's name. Scope `settings:read` / `settings:write`.
- Not here: offers (`product_offers`, the commerce entities), the policy PDF (the messaging work, with its Indic
  font), `site_pages.seo` (shoppers never read it), Showcase sites (no store languages), and search (site content is
  not searched by shoppers).

## Adding an entity

1. Add it to `CONTENT_ENTITIES` in `registry.ts`: table, id column, `changedColumn`, `liveWhere`, scopes, prompt
   context, fields with policy and kind. Brand and people names: `keep` or `transliterate`.
   Text inside JSON or generated documents: a `source` (`load`, `field`, `all`) and path keys, as in "Site content".
2. Reads: wrap the rows where the data layer returns them, outside any cached loader:
   `await localizeRows(rows, await contentLocaleForRequest(), [{ entity: 'banner' }])`. Nested or joined columns use
   `at` or `id`/`columns`. Add a preset to `overlay.ts` when more than one place needs it.
3. Writes: wrap the save in `trackTranslations('banner', [id])` so the admin is asked (the sweep still marks other
   writers within 5 minutes).
4. Admin: wrap its edit page in `<RecordTabs translations={<TranslationsPanel entity="banner" id={id} />}>` (add the
   entity's scope resource to the panel's `RESOURCE`, and its name to `backfill.entities` in every locale), and its
   scopes to the two translations routes.
5. Search, only if shoppers search it: `translationMatchClause('banner', ['title'], 'b.id::text', q, idx)`.
6. Tests: a registry entry is covered by `registry.test.ts`; add an overlay test for a new spec shape.

Not covered yet (phase 2): shipping and payment method labels, notifications and emails (they use the
recipient's language), B2B. A Settings control for `content_locale` (the content
language when it is not the store default) belongs to the language settings work.
