# Channel field maps and GTIN sync

Status: approved by the founder 14 Dec (products with no brand are held back; barcodes live with the products;
the packer picks the item for a scanned barcode). Extends [CHANNEL_PRODUCT_STANDARD.md](CHANNEL_PRODUCT_STANDARD.md): the standard makes one
canonical family per product; this adds (A) a per-channel field map from that family to each marketplace's real
fields, and (B) a sync that fills barcodes (GTIN/EAN) and ASINs from Amazon's catalogue.

## 0. The case: Amazon push, 14 Dec

Three live SKUs (`…-ALUMINIUM-END-CLAMP`, `…-ALUMINIUM-DOUBLE-HOLE`, `…-ALUMINIUM-MID-CLAMP`) were rejected with
"'Color', 'Manufacturer', 'Brand Name' is required but missing". In the old mapper:

- **Brand** came only from `products.brands.name`. These products have no brand.
- **Manufacturer** was `manufacturer_name || brand`: blank when both are blank.
- **Color** came only from `products.color`. A colour in a variant axis, a spec ("Finish", "Colour") or the
  description was never read.
- **Why the brand gate let them through**: `loadBrandGate().allows(id)` returns true for `id = null`
  (`lib/channels/brand-approvals.ts`). The gate decides approvals; a product with no brand has nothing to approve,
  so it passed and the push sent no brand.

What the standard (built, on `claude/channel-variants-f232dd`) already changes: a missing brand is an error for
Amazon and Flipkart (`brand_missing`, "use Generic for unbranded goods"), a missing manufacturer is an error
(`manufacturer_missing`, brand profile fallback), and colour comes from the colour axis or the product's colour
attribute. So these three SKUs are now held back with the reason instead of failing at Amazon. What it does not do:
read colour from specs, let the store decide where a field comes from, or know every field each Amazon product
type requires. That is part A. VALIDATION_PREVIEW on local products confirms the gap: HARDWARE_HANDLE also requires
`color` and importer contact, which only the product type's schema tells us.

## A. Field maps

### A.1 What the store sees

Every channel's **Listings & push** tab gets a settings icon (Amazon, Flipkart, Myntra, AJIO). It opens the field
map: a two-column mapper in one popup, no nested dialogs.

- **Top bar**: channel category (inline search: Amazon product types in use + live product-type search; for
  Flipkart/Myntra/AJIO the template categories the store has uploaded), our category (All, or one category for
  category-specific defaults), filter (Required · Missing · All), search.
- **Right column, one row per marketplace field**: name and description from the marketplace, badges for
  Required / Required when… (conditional) / Fixed list (enum).
- **Left column, per row**: where the value comes from:
  - **Source chain**: our fields in order, first non-blank wins (chips; add with an inline search dropdown of our
    fields; drag or arrows to reorder). Example: Manufacturer = manufacturer name → brand.
  - **Default**: a fixed value when the chain is blank. Example: Color = "Silver" for Solar Clamps.
  - **Translate values** (enum fields only): our distinct values in this category on the left, the channel's
    allowed values on the right (inline search), auto-matched by name; unmatched values are listed.
  - **Coverage**: "filled for 212 of 230 products" for this category, so the store sees what is still missing.
- **Suggestions**: rows with no saved map show the suggested source greyed, with "Use suggestions" for all of them.
  Kit controls only (AdminSelect, FormField, TextInput, IconButton, Badge, SegmentedControl).

### A.2 Our fields (left list)

Everything the standard resolves for a unit, with a label and type:

| Group | Keys |
|---|---|
| Identity | `brand`, `title`, `name`, `description`, `bullets`, `model_number`, `mpn`, `gtin`, `hsn`, `sku` |
| Price | `price`, `mrp`, `gst_rate` |
| Compliance | `manufacturer.name`, `manufacturer.address`, `packer.*`, `importer.*`, `origin`, `net_quantity` |
| Size and parcel | `weight_g`, `length_cm`, `breadth_cm`, `height_cm` |
| Standard attributes | every key in `channel-standard/kinds.ts` (colour, material, finish, power_source, voltage…) |
| Variations | `axis:<kind>` (size, colour, length…) and `axis:any` (the unit's own value) |
| Specs and attributes | `spec:<name>` (product specifications), `attr:<name>` (variant attributes), found in the catalogue |
| Store | `business.name`, `business.address` (the deliberate fill, never a silent default) |

### A.3 Marketplace fields (right list)

- **Amazon**: the product type's JSON schema (`productTypeSchema(type, 'LISTING')`, already cached). Required =
  `required`; conditional = `allOf`/`if…then` requirements; enums from `enum`/`anyOf`. Nested attributes are shown
  by their leaf (e.g. `item_package_dimensions.length`).
- **Flipkart, Myntra, AJIO**: the headers of the category template the store uploaded (already stored per
  marketplace category by the template export). Required columns are read from the template's mandatory marks when
  it has them, otherwise from our profile's required list. Enums from the template's dropdown lists (Excel data
  validation).

### A.4 Stored maps

- New table `channel_field_maps` (admin-service, tenant set): `channel`, `channel_category`, `category_id`
  (nullable: all our categories), `field`, `sources text[]`, `fixed_value text`, `translations jsonb`,
  `updated_by`, `updated_at`. One row per (channel, channel category, our category, field).
- **Resolution** for a unit: our category chain, nearest first → channel-category-wide row → platform default.
- **Platform defaults** are shipped in code (`channel-standard/field-maps/<channel>.ts`): today's converter
  behaviour plus the known fallbacks (Color ← colour axis → colour attribute → spec Colour → spec Finish;
  Manufacturer ← manufacturer → brand; Brand ← brand; Part number ← mpn; Model ← model number → mpn). Every store
  starts mapped and overrides only what differs; there is no flagship special case.
- **Suggestions**: name and synonym match between the marketplace field (name + title) and our field labels
  (Brand Name ↔ brand, Color ↔ colour/finish, Item Weight ↔ weight, Country of Origin ↔ origin, Part Number ↔ mpn…).

### A.5 How it runs

- The converters keep producing the listing. The map is applied as an overlay per unit: a store's saved row
  replaces the converter's value for that field; a default or suggested row fills only a field the converter left
  blank. Values are written in the channel's shape (Amazon attribute objects, template cells), translated through
  the row's value table.
- **Pre-push check**: after mapping, every required (and triggered conditional) field that is still blank is an
  error `field_missing` on that unit: "Missing for Amazon: Color, Manufacturer". It shows in the Conversions
  readiness and preview, the sync dry run, and the product form's Channels tab, with a link to the field map. A
  translated value that is not in the enum is an error too, before Amazon rejects it.
- Routes: `GET/PUT/DELETE /api/admin/channels/[channel]/field-maps?channelCategory=&categoryId=` returns the
  marketplace fields, our fields, saved rows, defaults, suggestions and coverage. Read: the channel's read scope;
  write: `<channel>:write`, logged in the channel change log.

## B. GTIN sync

### B.1 Where the catalogue stands (local copy)

2,592 active products, 3 with a GTIN; 22,854 variants, none with a GTIN or ASIN; part numbers (`mpn`) on 365
products and 4,905 variants (Bosch, Leader Valves, Qinn, Dowells, Kristeel, SKF). Every product is another brand's
(Taparia, Bosch, TVS, Leader Valves, UNBRAKO…), so the right GTIN is the maker's EAN, never a GS1 number of ours.

### B.2 Matching, per sellable unit (simple product, variant, sub-variant)

Read-only against Amazon: `searchCatalogItems` with `includedData=identifiers,summaries,attributes` (the store's
own Amazon connection, ~2 requests a second).

1. **Has a GTIN, no ASIN**: look it up by EAN → ASIN. Safe.
2. **Has brand + part number**: search by the part number within the brand. Safe when exactly one result has the
   same brand and its `part_number` or `model_number` equals our `mpn` (normalised: case, spaces, dashes). Its EAN
   (valid check digit) and ASIN are saved.
3. **Otherwise** (no part number, or several results): search by brand + name + variation values; the best
   candidates (up to 3) go to the review list. Never saved on their own.

Never overwrite a GTIN already set; when Amazon's differs, it goes to review as a conflict. One EAN may not land on
two of our units: if it would, both go to review. When the part number is blank, our SKU without its leading brand
segment (`TAP-1415` → `1415`) is tried as a part number, but such a match only ranks first in review.

**Amazon's EAN is not always the maker's** (probe, 14 Dec): Bosch's GSR 120-LI came back with EAN 3165140990554
(Bosch's own prefix), but Taparia listings carry `0840203…` codes, a company prefix registered outside India, most
likely a reseller's. So a safe match always saves the **ASIN** (Amazon lists an offer against an existing ASIN with
no GTIN at all), while its **EAN** is saved only when its company prefix is trusted for that brand. The first time
a brand shows a new prefix, the store decides once ("Amazon lists 120 Taparia items with codes starting
0840203 – trust it for Taparia?", with samples); trusted prefixes then auto-save, rejected ones never do. Prefixes
from brand sheets, scans and confirmed reviews are trusted automatically. Table `brand_gtin_prefixes` (brand,
prefix, trusted/rejected, decided by/at).

### B.3 Schema

- `products`, `product_variants`, `product_sub_variants` gain `gtin_source` (`amazon` · `brand_sheet` · `scan` ·
  `manual`), `gtin_confidence` (`exact` · `part_number` · `reviewed`) and `gtin_updated_at`. Product form edits set
  `manual`.
- `gtin_candidates` (admin-service, tenant set): unit level and id, ASIN, EAN, Amazon title, image, brand, part
  number, score, reason (`name_match` · `conflict` · `duplicate`), status (`pending` · `confirmed` · `rejected`),
  decided by/at. Unique per unit and ASIN.
- `gtin_sync_runs`: mode (`dry_run` · `apply`), brand filter, cursor, counts, status, heartbeat, who started it.

### B.4 The job

- A run is started from the Amazon page and processed by a cron worker (`gtin_sync_worker`, every minute, fanned
  out per store like the other tenant jobs): each tick claims the store's active run, processes up to ~100 units
  at 2 requests a second with 429 backoff, saves the cursor, and stops. A restart or a crash resumes from the
  cursor; a run with a stale heartbeat is picked up again.
- **Dry run** writes nothing (no GTINs, no candidates): it reports per brand units, safe matches, needs review,
  not found and errors, with sample rows.

### B.5 Screens

Founder's choice (14 Dec): barcodes live with the products, not on the Amazon page.

- **Product details page** (the product form): a Barcodes section lists every unit (variation, SKU, part number,
  GTIN with its source, ASIN) with its pending Amazon candidates side by side (title, image, brand, part number, the
  EAN it would set) and Confirm / Reject, inline; "Find on Amazon" matches this product's units now (larger
  products are queued to the job).
- **Products page**: a Barcodes panel under the toolbar for the whole catalogue: coverage per brand (units, with
  GTIN, with ASIN, by source), run controls (brand filter, Dry run, Run, Pause, live progress), the per-brand prefix
  decisions, and the **brand EAN sheet import**: upload a distributor or brand price list (xlsx/csv), pick the
  part-number (or SKU) and EAN columns (suggested from the headers), preview the matches, apply. Source
  `brand_sheet`. Never overwrites.

At the **packing station**: when a scanned code is a valid GTIN that matches no product, the bench offers "Save
this barcode to…" for the open lines whose unit has no GTIN; the packer picks the line. Source `scan`.

### B.6 Pre-push

`gtin_missing` stays an error for Amazon and AJIO, now pointing to the fix: "Find it on Amazon (Barcodes on the
product),
import the brand's EAN sheet, scan the pack, or mark the brand GTIN-exempt if its goods carry no barcode."

## C. Verification

- Field maps: unit tests for resolution, overlay, translation and suggestions; Amazon VALIDATION_PREVIEW on the
  same three local products before and after mapping (no PUT).
- GTIN sync: dry run on Bosch and Taparia against the store's Amazon connection, reporting safe / review / not
  found; an apply run writes only to the local database.
