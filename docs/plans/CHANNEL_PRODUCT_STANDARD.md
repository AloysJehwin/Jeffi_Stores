# One product standard for every sales channel

Status: design, for the founder's review (14 Dec 2026). Nothing here is built until approved.
Research behind it: [MARKETPLACE_VARIANTS_RESEARCH.md](MARKETPLACE_VARIANTS_RESEARCH.md).

## 1. What was asked

- Products have variants and sub-variants. One standard must convert them to Amazon, Flipkart, Myntra and AJIO, so
  nothing a marketplace needs is missing when the product is filled in or pushed.
- Every channel page (Amazon, Flipkart, Myntra, AJIO) gets a **Conversions** tab. There the store decides how its
  products go to that channel: as they are (a family of variants and sub-variants), split, or as standalone
  products. The same choice can be made per category and per product.
- Generic for every tenant. No flagship special cases.

## 2. Today: what we have and how it reaches each channel

### 2.1 Our model

| Level | Table | Axis label | Own identifiers | Own images | Own size/weight |
|---|---|---|---|---|---|
| Product (family) | `products` | `variant_type`, `sub_variant_type` (free text) | sku, gtin, mpn, asin | `product_media` (root), legacy `product_images` | weight_grams, l/b/h cm |
| Variant (axis 1) | `product_variants` | `variant_type` per row, else the product's | sku, gtin, mpn, asin | `product_media.variant_id`, legacy `variant_images` | weight_grams, l/b/h cm |
| Sub-variant (axis 2) | `product_sub_variants` | `sub_variant_type` on the variant | sku only | `product_media.sub_variant_id` | weight, l/b/h (unused) |

Specifications are `products.specifications` (free-text keys shown on the storefront), and variant `attributes`
(jsonb: diameter, length, grade, finish, thread, material…).

### 2.2 Local catalogue facts (jeffi_production_ready, 14 Dec)

- 2,592 active products; 2,050 have variants; 22,854 variants; 25,378 sub-variants under 322 products.
- **Axis labels are free text and inconsistent:** Size 12,887 · Length 4,986 · Diameter 1,082 · size 649 · (blank) 628 ·
  Cable OD 345 · unit 263 · Model 197 … Sub-variant labels: Option 12,316 · Stem / option 1,902 · Bonnet / option 920 ·
  Trim / option 905 · Valve type 792 · Cores 584 · Thread 476 … None of these say which marketplace axis they are.
- **GTIN:** 3 of 2,592 products, 0 variants, 0 sub-variants (the column does not exist there).
- **Placeholder parcels:** 692 products and 4,490 variants still carry the 500 g / 10×10×10 cm defaults; sub-variants have none.
- **Images:** 8,107 product images, 1,407 at ≥1000 px short edge, 1,031 under 500 px, 2,429 with no size recorded.
  Variant-level images: 2 variants, 1 sub-variant.
- Country of origin on 2,202 products; manufacturer on 1,392; colour on 1,194; material on 1,349; model on 530.
- HSN on every product. MRP on 2,428 products, 22,703 variants, 25,079 sub-variants.

### 2.3 How each channel is fed now

| | Amazon (`lib/amazon/mapper.ts`) | Flipkart (`marketplace/flipkart.ts`, `listings.ts`) | Myntra / AJIO (`catalog-export.ts`, `catalog-load.ts`) |
|---|---|---|---|
| Unit of listing | Product + **variants only** | Every leaf unit (sub-variant if any) | Every leaf unit |
| Family | Parent + children, theme **always `SIZE_NAME`** | None: Listing API needs an FSN; new products go by template, no group column | No style grouping: `style_id` is typed by hand per unit |
| Sub-variants | **Dropped**: never listed | Listed as separate SKUs, family lost | Separate rows, family lost |
| Axis meaning | `size` = variant name, even when the axis is length or colour | size/colour guessed from the label by regex | same regex |
| Category | Hard-coded name → product type map, fallback `HARDWARE_HANDLE` | Template category typed per export | Template category typed per export |
| Weight / size | `products.weight` (kg) or **0.05 kg invented**; l×w parsed from free text or **25×10 mm invented** | Package l/b/h + weight from unit | Unit columns |
| Images | Product gallery only, variant images ignored | Pack builder resizes to 1500² | Pack builder: Myntra 1080×1440, AJIO ≥1000 |
| GTIN | Product/variant GTIN else **exemption claimed** | Not sent | Column if mapped |
| Compliance | Store contact text, else a **hard-coded Jeffi Stores address** | Manufacturer/packer/importer from product | Same |
| Fixed values | `batteries_required=false`, `dg_hz=not_applicable`, `included_components='Handle'`, `country_of_origin='IN'` when blank | dispatch SLA 2, NON_FBF | — |
| Checks before push | Live VALIDATION_PREVIEW + product-type schema advice (dry run only) | Brand gate, SKU present | Blank-column count after the fill |
| Brand gate | Yes; brandless products pass | Yes | Yes |
| The store's choice (since 26 Dec) | Yes, `lib/channels/product-choice.ts`; what is off gets stock 0 | Yes; what is off gets stock 0 and is set inactive | Yes; what is off gets stock 0 |

### 2.4 Gap matrix

`ok` maps cleanly · `lossy` maps but loses meaning · `free` only free text where the channel wants a value from a list ·
`missing` we have no field · `invented` a made-up default is sent.

| Our field | Amazon | Flipkart | Myntra | AJIO | Gap |
|---|---|---|---|---|---|
| Variation axes (`variant_type`, `sub_variant_type`) | `variation_theme` from a fixed list per product type | Vertical attributes (size, colour…) drive the listing family | Style per colour, SKU per size | Style per colour, SKU per size | **free**: no axis kind; Amazon always SIZE_NAME; Flipkart/Myntra/AJIO no grouping |
| Sub-variants | Child SKUs | Child SKUs | Size SKUs | Size SKUs | **missing on Amazon** (dropped) |
| Axis values ("10 mm", "M10 x 50") | `size_name` free; some themes need numbers + unit | Size from a vertical list | Standard size list + size chart | Standard size list | **free**: no number/unit |
| Category | `productType` | Vertical | Article type | Category / sub-category | **lossy**: name map, fallback type; no per-category mapping a store can edit |
| Category-specific attributes (voltage, power source, pieces, head type, handle material…) | Required per product type | Required per vertical | Required per article type | Required per category | **missing**: nowhere to store them |
| Brand | `brand` | Brand (approved per vertical) | Brand | Brand | ok; brandless products pass the gate |
| GTIN / EAN | GTIN or exemption | EAN optional | — | EAN usually required | **missing** on 99.9%; none on sub-variants |
| HSN / GST | `external_product_information` | `tax.hsn`, `tax_code` | HSN column | HSN column | ok |
| MRP / price | `maximum_retail_price`, `our_price` | `mrp`, `selling_price` | MRP | MRP | ok |
| Weight, package size | item/package weight + dims with units | Package l/b/h + weight | Package weight | Package dims | **invented** on Amazon; placeholders on 4,490 variants |
| Country of origin | `country_of_origin` | `countries_of_origin` | Column | Column | **invented** `IN` on Amazon when blank |
| Manufacturer / packer / importer | Contact text blocks | `address_label` | Columns | Columns | **invented** flagship address fallback on Amazon |
| Images per variant | Child images | Per listing | Per style | Per style | **missing**: 2 variants have images |
| Image size | ≥1000 px for zoom | ≥500, 1500² advised | 1080×1440, 3:4 | ≥1000 short edge | lossy: 1,031 images under 500 px |
| Title | `item_name` (product + variant) | Template title | Product display name | Name | lossy: no length limit, no axis order |
| Bullets / description | `bullet_point` ×5, description | Key features, description | Description | Description | ok (highlights) |
| Colour | `color` + `color_map` (fixed list) | Colour + base colour | Base colour (fixed list) | Colour family | **free**: no colour family |
| Size chart | Size map / size chart | Size chart (fashion) | Brand size chart | Size chart | missing (fashion only; we sell little fashion) |
| Batteries / dangerous goods | `batteries_required`, `supplier_declared_dg_hz_regulation` | — | — | — | **invented** "no batteries" even for cordless tools |
| In the box | `included_components` | Sales package | — | — | **invented** "Handle" when blank |

## 3. The standard

One canonical product. Every channel converter reads only this, never the raw tables.

### 3.1 Family, axes and units

- A **family** is a product. Its **sellable units** are its leaves: a sub-variant, a variant with no sub-variants, or the
  product itself when it has no variants (as `catalog-load.ts` already defines).
- A family has 0, 1 or 2 **axes** (variant level, sub-variant level). Two is enough: the research shows no marketplace
  takes more than two dimensions in one family for our categories, and Amazon's three-axis themes are fashion-only.
- Each axis has a **kind** from one fixed list, plus the store's own label for the storefront:

| Kind | Examples of today's labels | Amazon theme part | Flipkart | Myntra / AJIO |
|---|---|---|---|---|
| `size` | Size, size, Size range, Main Size, Gland Size | SIZE_NAME | Size | Size (SKU) |
| `colour` | Colour, Shade | COLOR_NAME | Colour | Colour (style) |
| `length`, `diameter`, `width`, `thickness` | Length, Diameter, Cable OD, Large End, Small End | SIZE_NAME (labelled "Length 50 mm") | Size or the vertical's own field | Size |
| `pack` | unit, Pack, Pack of | ITEM_PACKAGE_QUANTITY / NUMBER_OF_ITEMS | Pack of | Pack of |
| `capacity`, `volume`, `weight` | Capacity, Volume | SIZE_NAME or the type's own (e.g. CAPACITY) | Capacity | — |
| `model`, `style`, `configuration` | Model, Type, Option, Stem / option, Valve type, Cores | STYLE_NAME (or MODEL where the type has it) | Model / Type | not expressible |
| `material`, `finish`, `grade`, `thread`, `pattern` | Grade, Thread, Finish, Trim material | MATERIAL / STYLE_NAME / PATTERN_NAME | vertical field | not expressible |
| `voltage`, `power` | Rating, Wattage | VOLTAGE / WATTAGE where offered, else STYLE_NAME | vertical field | not expressible |

- The kind is stored on the product (`variant_axis`, `sub_variant_axis`). Left empty, it is inferred from the label
  with the table above, so the 22,854 existing variants need no edit to start with. The form shows the inferred kind
  and lets the store change it.
- Axis **values** stay as typed. Where the kind is a measure, the value is also parsed into number + unit
  ("10 mm" → 10, mm; "M10 x 50" → thread M10, length 50) for channels that want numbers.
- The Amazon theme used for a family is the one the product type's schema offers for its axis kinds
  (`variation_theme` enum from the Product Type Definitions API, cached 6 h). With no live schema, a built-in
  default list is used.

### 3.2 Attributes

- **Canonical attributes**: one registry in code (`lib/channel-standard/attributes.ts`). Each has a key, label, type
  (text, number, measure with unit list, list of values, yes/no), help text, and the level it lives at (family or unit).
- Existing columns are canonical attributes already (brand, HSN, GTIN, MRP, weight, size, origin, maker, packer,
  importer, colour, material, model, warranty, in the box, safety warnings, net quantity). They keep their columns.
- New family-level attributes go in a new `products.standard_attributes` jsonb with registry keys only:
  power source, batteries included/required, battery type, voltage, wattage, number of pieces, head/tip type, handle
  material, blade material, measuring range, accuracy, colour family, special feature, item type keyword, and so on.
  Unit-level values (a size's own diameter, a pack's piece count) go in the unit's existing `attributes` jsonb under
  the same keys.
- **Category schemas**: each category resolves to a product **kind** (hand tool, power tool, fastener, measuring tool,
  valve/fitting, electrical, bearing/belt, apparel, footwear, general). A kind lists the attributes each channel
  requires or recommends, with allowed values. Kinds and lists are code (generic for every tenant); a store maps its
  categories in the Conversions tab, and may add defaults per category.
- **Channel-only fields** with no canonical meaning (a Flipkart vertical's own column) are set as category defaults or
  per-product overrides in the Conversions tab, keyed by the channel's field name.

### 3.3 Identifiers, compliance, media

- **GTIN** per unit: product, variant and (new column) sub-variant. Checked digit-by-digit (GS1 check digit, 8/12/13/14
  digits). Where there is none, the channel's rule applies: Amazon claims the exemption only when the Conversions tab
  allows it; Flipkart sends none; AJIO flags it.
- **HSN** 4/6/8 digits; **GST** rate on Flipkart's slabs; **MRP ≥ selling price**.
- **Legal Metrology**: manufacturer, packer, importer (when origin is not India), net quantity, country of origin.
  Blank means blank: no store address and no `IN` are invented. The store's business address is offered as a
  one-click fill in the form, not used silently.
- **Weights and parcels**: grams and centimetres on every unit, read from the unit then the variant then the product.
  The 500 g / 10 cm defaults are flagged as "placeholder": allowed with a warning by default (the Conversions tab can
  make them block), and Amazon gets no package size from them.
- **Images**: unit images first (`product_media` at sub-variant, then variant scope), then the family's. Size is
  checked against each channel's minimum where `product_media` knows the size.
- **Batteries and dangerous goods**: from the new attributes; a power tool must answer them before Amazon.

## 4. Conversions (the new tab on every channel page)

One rule table, three levels: channel default → category (nearest ancestor wins) → product.

| Setting | Values | Default |
|---|---|---|
| **Family mode** | **As a family** (parent + variants + sub-variants, as far as the channel allows) · **Split by variant** (each variant becomes its own family of sub-variants) · **Standalone** (every sellable unit its own product) · **Don't list** (category/product only) | Amazon, Flipkart: family. Myntra, AJIO: a style per colour (linked), sizes inside it; a variation that isn't a size lists each value on its own |
| **When axes don't fit** (more axes than the channel's theme, or a kind it can't express) | **Merge** into one axis ("M10 · 50 mm") · **Split** · **Standalone** | Merge |
| **Axis mapping** | Per axis kind, the channel attribute it becomes (e.g. Amazon: configuration → STYLE_NAME) | Table in 3.1 |
| **Channel category** | Amazon product type · Flipkart vertical · Myntra article type · AJIO category, with inline search (Amazon: live product-type search) | From the category name |
| **Category defaults** | Values for required attributes the whole category shares (power source, pieces…) | none |
| **Titles** | Pattern for unit titles: `{brand} {product} {axis1} {axis2}`, trimmed to the channel's limit | brand + product + axes |
| **Images** | Unit images first · Family images only | Unit first |
| **Missing GTIN** | Block · Claim exemption for brands marked exempt on Brand approvals | Exempt brands only |
| **Placeholder parcels** | Block · Allow with a warning | Allow with a warning |

The tab also shows:
- **Readiness**: how many families and units are ready, and the most common missing fields across the catalogue, each
  with a count and a link to the products.
- **Preview**: pick a product and see exactly what this channel would receive (families, children, standalone rows,
  every field) and every issue. Read-only; nothing is sent.
- **Per-product overrides**: the products with their own rule, and an inline search to add one.

## 5. Converters and validation

- `lib/channel-standard/` (store-core): `axes.ts`, `attributes.ts`, `kinds.ts` (category schemas), `load.ts`
  (canonical families from the DB), `rules.ts` (conversion rules), `plan.ts` (family mode → groups), `validate.ts`,
  and one converter per channel: `amazon.ts`, `flipkart.ts`, `myntra.ts`, `ajio.ts`.
- Converters and validators are pure functions of a canonical family plus its rule, so the product form runs the same
  checks in the browser while the store types.
- Each issue names the unit, the field, the channel, whether it blocks, and where to fix it (form tab and field).
- **Replaces**: `productToAmazonListings` (now covers sub-variants, picks the theme, sends unit images, no invented
  values), the size/colour regex in `catalog-load.ts`, `listingRowFor` for Flipkart (adds the family group and
  category attributes), and the template-fill sources for Myntra/AJIO (style per colour group, SKU per size).
  `productToAmazonOfferListing` (offer on an existing ASIN) stays, fed from canonical units so sub-variants can attach.
- **Gating**: pushes and template fills skip units with blocking issues and say why. Amazon still runs
  VALIDATION_PREVIEW and the product-type schema check in the dry run. Nothing is published by this work.

## 6. Product form

- A new **Channels** tab: for each channel the product is meant for (all four unless the product or its category says
  "Don't list"), a checklist of what that channel still needs, computed live from the form.
- Each missing item has a one-line why ("Amazon needs the battery type for cordless tools") and either the input right
  there (new attributes, axis kinds, channel category) or a link that opens the tab and field where it lives (HSN on
  Pricing, weight on Shipping…).
- Kit controls only: AdminSelect for lists, FormField, SegmentedControl for yes/no/unknown and family mode, inline
  dropdowns for search. No modals.
- The Variants and Sub-variants tabs show the axis kind next to the label, and a GTIN field on sub-variants.

## 7. Database (no migrations: new columns and one new table)

- `products`: `variant_axis varchar(24)`, `sub_variant_axis varchar(24)`, `standard_attributes jsonb DEFAULT '{}' NOT NULL`.
- `product_sub_variants`: `gtin varchar(50)`, `mpn varchar(100)`, `asin varchar(20)`, `asin_match varchar(16)`.
- `channel_brand_approvals`: `gtin_exempt boolean DEFAULT false NOT NULL` (the channel granted this brand a GTIN exemption).
- New `channel_conversion_rules` (admin-service, tenant set): channel, scope (`channel` | `category` | `product`),
  category_id, product_id, mode, channel_category, settings jsonb, updated_by, updated_at. One row per scope; FKs cascade.

## 8. Routes and scopes

- `GET/PUT/DELETE /api/admin/channels/{amazon,flipkart,myntra,ajio}/conversions`: rules; `?productId=` preview,
  `?readiness=1`, `?search=` products, `?productTypes=` (Amazon). Read needs the channel's read scope and plan; writes
  `<channel>:write`, logged in the channel change log.
- `GET /api/admin/products/{id}/channel-check[?channel=]`: the saved product against each channel, plus the store's
  business name and address for the deliberate fill (`products:read`).
- `PUT /api/admin/channels/amazon/brand-approvals` with `{ brandId, gtinExempt }`: the per-brand GTIN exemption.
- Product save accepts the new columns (`products:write`, unchanged); sub-variant routes take `gtin` and `mpn`.

## 9. Verification

- Run every converter over the local catalogue: counts of families, children, standalone units and issues per channel,
  plus a sample of real products per category (Taparia, Dowells, Kristeel, Bosch, valves, fasteners).
- Amazon: VALIDATION_PREVIEW on a handful of sample listings, only if the local Amazon credentials resolve; never a PUT.
- Flipkart/Myntra/AJIO: fill a blank template from the local catalogue and read it back. No upload.
- Unit tests for axes, validation, each converter; route and component tests for the new routes and panels.

### 9.1 Results on the local catalogue (14 Dec)

2,592 active products, 44,774 sellable units; no converter threw on any product for any channel (13 s for all four).

| | Amazon | Flipkart | Myntra | AJIO |
|---|---|---|---|---|
| Families / standalone groups | 2,042 / 550 | 2,062 / 556 | 39,450 / 1,991 (one MRP per style splits most size runs) | 5,683 / 1,991 |
| Listings or sheet rows | 44,232 | 44,774 | 44,774 | 44,774 |
| Ready today | 0 | 0 | 0 | 0 |

Every product is held back, for reasons the store can fix in the form or on the channel page:

- brand not approved (2,590 products, every channel): the Brand approvals tab;
- packer missing (2,590, Amazon and Myntra): "use my business address" in the form;
- GTIN missing (2,587, Amazon and AJIO): see decision 2;
- manufacturer missing (1,198): fill it on the brand once;
- country of origin missing (390); MRP below price (197); kind attributes (in the box, material, power source…).

Amazon VALIDATION_PREVIEW on three products (simple, size family, size + configuration with 81 units) agreed with the
standard (packer, GTIN, origin, in the box, brand approval) and showed two gaps the standard leaves to Amazon's
schema at push time: `color` and importer contact required by HARDWARE_HANDLE. It also found three product types in
the old mapper that amazon.in doesn't have (POWER_TOOL, POWER_TRANSMISSION_BELT, WIRE_TERMINAL_AND_CONNECTOR); the
map now uses MECHANICAL_BELT, ELECTRONIC_COMPONENT_TERMINAL, DRILL, DISC_GRINDER_TOOL and SAW.

## 10. Founder's decisions (14 Dec)

1. **Defaults approved**: family for Amazon/Flipkart, split by colour else standalone for Myntra/AJIO, merge when axes
   don't fit.
2. **GTIN**: GTINs come from the brand owner (GS1); a reseller cannot make them for Taparia or Bosch. So:
   - every unit (sub-variants too) takes a GTIN, check-digit validated;
   - Amazon grants the exemption per brand and category, so it is recorded per brand on the channel's Brand
     approvals tab ("GTIN exemption approved"), not claimed for everything;
   - a unit with neither is held back with that reason. Flipkart and Myntra do not block on it.
   - Where to get them: the EAN on the pack (the product form's barcode scanner), the distributor's EAN price list,
     Bosch product pages (they publish `gtin13`), GS1 India only for our own brand.
3. **Placeholder parcels** (500 g / 10 cm): allowed, with a warning in readiness, preview and the form.
4. **Compliance**: fixed. No hard-coded store address and no invented `IN`. Blank falls back to the brand's own
   profile (manufacturer, origin), then blocks; the form offers "use my business address" as a deliberate fill.
