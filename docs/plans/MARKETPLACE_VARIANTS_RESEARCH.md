# Marketplace variant models: Amazon.in, Flipkart, Myntra, AJIO

Research for a canonical product standard (product → variant → sub-variant) that converts to each channel. Researched 2026-12-14, read-only web research.

Conventions:

- **Confirmed** means an official page from the marketplace (developer docs, seller blog, staff forum announcement, public API reference) or a law firm's summary of the statute.
- **Unconfirmed** means the source is an integrator's docs (Fynd/JioCommerce, Streamoid, kua.ai, variationfix), a search excerpt from a page that would not render, or our own reading of a live product page. These are marked *(unconfirmed)* inline.
- Bracketed tags such as [A-guide] point to the Sources list at the end.
- Amazon's SP-API docs host `developer-docs.amazon.com` now 301-redirects to `developer-docs.amazon`. The links below use the redirect target, which is what loaded.

Our shape, for reference: **product** (family) → **variant** (axis 1, e.g. size) → **sub-variant** (axis 2 under each variant, e.g. pack qty or colour). The sub-variant is the sellable SKU.

---

## 1. Amazon.in (SP-API Listings Items, marketplace A21TJRUUN4KGV)

### 1.1 Variant model and depth

| Aspect | Rule | Source |
|---|---|---|
| Family shape | One **parent** with N **children**. The parent "is a non-buyable entity used to relate child products". | [A-guide] |
| Depth | Two levels only: parent and leaf child. No intermediate "variant" node. You create one child per unique combination of variation attributes. | [A-guide] |
| Parent attributes | `parentage_level.value = "parent"`, `child_parent_sku_relationship.child_relationship_type = "variation"`, `variation_theme.name = <theme>` | [A-guide] |
| Child attributes | `parentage_level.value = "child"`, `child_parent_sku_relationship` with `child_relationship_type = "variation"` and `parent_sku = <parent SKU>`, `variation_theme.name` equal to the parent's | [A-guide], [A-feed] |
| Theme-driven requirements | The theme makes its axis attributes required on children. Amazon's example: `SIZE/COLOR/NUMBER_OF_ITEMS` requires `shirt_size`, `color` and `number_of_items`. | [A-guide] |
| Schema per level | `getDefinitionsProductType` takes `parentageLevel` = `PARENT`, `CHILD` or `NONE`. `NONE` is for standalone listings and leaves the variation attributes out. If you omit it, theme conditions come back as `allOf` blocks. | [A-guide], [A-ptdget] |
| Replicated facts | "Most product facts must be replicated across the family" (children carry full product data). | [A-guide] |
| Re-parenting | Remove the child from its current parent before relating it to a new one. Deleting the parent removes every relationship. Deleting a child removes only that child's link. | [A-guide] |
| Reading families | `searchListingsItems` with `variationParentSku`, or Catalog Items `includedData=relationships`. | [A-guide] |
| Deprecated themes | Themes with no sales in 12 months were removed between 2025-09-15 and 2025-11-30. They are flagged as `enumDeprecated` under `$lifecycle` on `variation_theme`. New listings must not use a deprecated value. If a theme is dropped, its children stay live as standalone listings. Size, colour and style themes are kept. | [A-themes], [A-guide], [A-faq] |
| No theme fits | List each SKU standalone (`parentageLevel=NONE`). A Seller Central help excerpt (seen in search results, page did not render) says variations are mandatory when an appropriate theme exists, and that not every category supports them *(unconfirmed)*. | [A-guide], [A-help-var] |

**Axis count and theme names.**

- Themes are an enum per product type and marketplace. Amazon publishes no universal list. The only way to get the amazon.in values for SCREWDRIVER, WRENCH and the rest is `getDefinitionsProductType` for A21TJRUUN4KGV [A-ptdget], [T-varfix].
- JSON-schema themes are uppercase tokens joined by `/`. The official example `SIZE/COLOR/NUMBER_OF_ITEMS` confirms that **3-axis themes exist** and that `SIZE`, `COLOR` and `NUMBER_OF_ITEMS` are valid tokens [A-guide].
- Legacy flat-file theme names (`SizeName-ColorName`, `SizeColor`, `color-size`) differ in spelling across templates *(unconfirmed, forum/third-party)* [T-varfix].
- Whether `ITEM_PACKAGE_QUANTITY`, `STYLE_NAME`, `PATTERN_NAME` or `MATERIAL` themes exist for our product types is **unconfirmed**. One integrator table lists `StyleName` for Tools and Home Improvement and `PackageQuantity` for Industrial [T-varfix]. A summary of Amazon's older Tools style guide says to use only size, color or size-color [T-kua]. The two conflict, so resolve it with a schema call.
- The JSON attribute names (`color`, `number_of_items`, product-type-specific size names such as `shirt_size`) differ from the legacy flat-file names (`color_name`, `size_name`) [A-guide].
- Multipacks: the summary of the old Tools style guide says multipacks not created by the manufacturer cannot be variations of a manufacturer-created multipack ASIN *(unconfirmed)* [T-kua].

**Mapping our model.** A 2-axis family maps to a 2-token theme (e.g. `SIZE/NUMBER_OF_ITEMS` or `SIZE/COLOR`) with one child per sub-variant. A 1-axis family maps to a 1-token theme. The variant level has no Amazon entity of its own.

### 1.2 Required and conditional attributes

- **Product Type Definitions API.** It returns JSON Schema 2019-09 plus an Amazon meta-schema vocabulary [A-ptd]. Custom keywords: `editable`, `hidden`, `enumNames`, `minUniqueItems`/`maxUniqueItems`, `minUtf8ByteLength`/`maxUtf8ByteLength`, `selectors`, `$lifecycle` (`replacedBy`, `replaces`, `enumDeprecated`) [A-meta].
  - Parameters: `marketplaceIds`, `requirements` (`LISTING`, `LISTING_PRODUCT_ONLY`, `LISTING_OFFER_ONLY`), `requirementsEnforced` (`ENFORCED`), `locale`, `parentageLevel`, `sellerId` (seller-specific schema) [A-ptdget], [A-put].
  - The response carries links to the meta-schema and the product-type schema. The links are valid for 7 days. Validators must load the meta-schema locally because it cannot be resolved over the web [A-ptdget].
  - Conditional rules use standard `allOf`/`if`/`then`. Pass `parentageLevel=CHILD` to get them pre-flattened into `required` [A-guide].
  - Definitions always describe the latest requirements unless you pin `productTypeVersion` [A-ptd].
- **Finding product types.** `searchDefinitionsProductTypes` takes `keywords` or `itemName` (a recommendation from the title) [A-search].
  - Verified against the amazon.in definitions API on 2026-12-14: BOLTS, SCREWS, WASHER, SCREWDRIVER, DRILL, WRENCH, NUTS, LEVEL, HARDWARE_HANDLE, MECHANICAL_BELT, TERMINAL_BLOCK and SAW exist; ELECTRONIC_COMPONENT_TERMINAL (cable lugs) and DISC_GRINDER_TOOL (angle grinders) come from its keyword search. POWER_TOOL, POWER_TRANSMISSION_BELT and WIRE_TERMINAL_AND_CONNECTOR do **not** exist (404), and the old mapper sent them. A power tool needs its own type (DRILL, DISC_GRINDER_TOOL, SAW…), set on the Conversions tab.
  - `PRODUCT` is the generic type for offer-only listings on existing ASINs [A-guide].
- **VALIDATION_PREVIEW.**
  - Call `putListingsItem` (or `patchListingsItem`) with `?mode=VALIDATION_PREVIEW`. It "synchronously performs the same checks that are done on production submissions" without saving [A-faq], [A-put].
  - The response `status` is `VALID` or `INVALID` (`VALID` only appears in this mode). `issues[]` carry `code`, `message`, `severity` (ERROR/WARNING/INFO), `attributeNames` and `categories`. `includedData=identifiers` (allowed only in this mode) returns the `asin` Amazon would match [A-put].
  - The tutorial pages also say it returns pricing validation issues when price attributes are sent [A-prev], [A-prevpatch].
- **Full replace.** `putListingsItem` replaces the whole listing, so attributes you omit are dropped [A-put], [A-guide]. Use `patchListingsItem` for partial updates.
- **India compliance attributes** *(unconfirmed, integrator list)* [T-fynd-amz-attr]:
  - `country_of_origin`
  - `manufacturer`
  - `manufacturer_contact_information`
  - `packer_contact_information`
  - `importer_contact_information`
  - `item_type_name`
  - `unit_count` + `unit_count_type`
  - item dimensions and weight with units
  - net content, item form and number of items (now mandatory)
  - HSN code ("mandatory attribute")
- **Country of origin.** Amazon.in made it mandatory from 21 July 2020, with a deadline of 10 August 2020, citing the Legal Metrology Act. Listings missing it were liable to suppression [A-coo].
- **Brand / category gating.** `getListingsRestrictions` reports per ASIN and condition whether listing is blocked and returns next-step links when approval is required. It does not describe brand gating explicitly [A-restr]. Brand approval for gated brands needs invoices from authorised distributors or a letter of authorisation from the brand *(unconfirmed, seller forums)* [T-gating].

### 1.3 Allowed values

- Enums arrive as `enum` + `enumNames`, with labels in the same order [A-meta]. Read them from the schema per marketplace and locale. Do not hard-code them.
- Units are object-valued. Amazon's guide shows `item_weight` as `{value: 107.6, unit: "pounds"}` [A-manage]. The allowed unit enum is per attribute in the schema. An integrator example uses `kilograms` *(unconfirmed)*.
- Size and colour: legacy flat files paired free-text `size_name`/`color_name` with enum `size_map`/`color_map` *(unconfirmed)*. The integrator notes size_name and size_map nomenclature must match across all SKUs of a family (footwear) [T-fynd-amz-attr]. Apparel and footwear sizes use structured attributes (size system, class, value) with catalog-wide rules [A-complex]. For tools, read the `size`/`color` sub-properties from the schema.

### 1.4 Images

| Rule | Value | Source |
|---|---|---|
| Slots | `main_product_image_locator` (MAIN), `other_product_image_locator_1`…`_8` (PT01–PT08), `swatch_product_image_locator` (SWCH), each `{media_location: <url>}` | [A-media], [A-manage] |
| Hosting | Public HTTPS URL, public S3/CloudFront, or private `s3://` with a bucket policy granting `Media-Download-Role`. Private S3 objects are immutable, so a changed image needs a new key. | [A-media] |
| Scope | Images map to the ASIN globally, even when `marketplace_id` is sent | [A-faq] |
| Pixel size | 500–10,000 px on the longest side. ≥1,000 px preferred to enable zoom. | [A-img] (Amazon moderator post) |
| Formats | JPEG (preferred), TIFF, PNG, non-animated GIF | [A-img] |
| Count | Minimum 1. At least 6 images and 1 video preferred. | [A-img] |
| Main image | White background, front view, only what the buyer receives | [A-photo] (2017 blog) |
| Background / fill | Pure white, product fills 85% of the frame *(unconfirmed)*. Old Tools style guide: ≥80% *(unconfirmed)*. | [T-fynd-amz-img], [T-kua] |
| Per variant | Each child ASIN carries its own images. Swatch images feed the variation selector. | [A-media] |

### 1.5 Identifiers and compliance

- **Product identity attributes:** `externally_assigned_product_identifier` (types such as EAN, GTIN, UPC), `merchant_suggested_asin`, `supplier_declared_has_product_identifier_exemption` [A-manage].
- **GTIN exemption.**
  - Request it manually in Seller Central. Once approved, submit the approved brand name with `supplier_declared_has_product_identifier_exemption: true` [A-faq].
  - Scope is per brand and category. The sell.amazon.in blog ties it to Brand Registry and to products that have no barcode [A-blogid].
  - A help excerpt says it is unavailable for brands that already carry GS1 barcodes, which likely applies to Taparia, Bosch and SKF *(unconfirmed, search excerpt)* [A-gtin-help].
- **GS1 India.** Amazon accepts UPC/EAN only from GS1 India and checks IDs against GS1, suppressing listings that do not match [A-blogid].
- **Unique per item.** Each item in a package hierarchy needs its own external ID. If two share one, only one is sellable [A-guide]. Each child needs a unique product ID. The parent has none [A-blogvar].
- **HSN.** E-invoice and e-waybill need a 6/8-digit HSN above ₹5 crore turnover and 4 digits below, from 2023-10-01 [A-hsn]. Where HSN sits on the listing is unconfirmed (integrator says it is a mandatory listing attribute [T-fynd-amz-attr]).
- **Country of origin, manufacturer, packer, importer:** see 1.2 and section 5 (Legal Metrology).

### 1.6 Pricing per variant

- **Price is per child.** The parent carries no price or quantity [A-blogvar].
- **Offer shape:** `purchasable_offer[{currency, audience, marketplace_id, our_price[{schedule[{value_with_tax}]}], minimum_seller_allowed_price, maximum_seller_allowed_price}]`. The prices are tax-inclusive (`value_with_tax`) [A-offer].
- **MRP:** `maximum_retail_price` uses the same `schedule[{value_with_tax}]` shape and exists **only in the Amazon IN store** [A-offer].
- **Other prices:** `discounted_price` adds `start_at`/`end_at`. `map_price` also exists [A-offer].

### 1.7 Parent vs child content

| Field | Parent | Child | Source |
|---|---|---|---|
| Title | Same family title without size/colour *(unconfirmed)* | Includes its variant values *(unconfirmed)* | [T-kua] |
| Brand, product type | Same across the family | Same | [A-guide] |
| Bullets, description, specs | Filled like the children | Full product facts, replicated | [A-blogvar], [A-guide] |
| Product ID, price, qty, package qty, weight, axis values | Blank | Required, unique per child | [A-blogvar] |
| Images | Allowed *(unconfirmed)* | Own images and swatch | [A-media] |

### 1.8 Text limits

- **Title (amazon.in, from 2025-01-21):** ≤200 characters including spaces for most categories. `! $ ? _ { } ^ ¬ ¦` are banned unless part of the brand. No word may appear more than twice, except articles, prepositions and conjunctions [A-title].
  - The old Tools style guide gave a 50-character title and a formula *(unconfirmed, likely superseded)* [T-kua].
- **Bullets:** from 2024-08-15, special characters, emojis and some phrases (refund guarantees) are restricted [A-bullets]. Counts and lengths are unconfirmed: commonly 5 bullets of ~500 characters, ≤1,000 total (forum excerpts) [A-bullets2]. Read `bullet_point` `maxItems`/`maxUtf8ByteLength` from the schema.
- **Description:** limited to 2,000 characters including HTML *(Amazon-hosted PDF seen in search; not fetched)* [A-desc].

---

## 2. Flipkart (Seller API v3 + vertical XLS templates)

### 2.1 Variant model and depth

- **Catalog vs listing.**
  - The Listing API v3 creates **listings** against a `product_id` (13–16 characters, "the product's identifier in the Flipkart Marketplace"), with batches of up to 10 SKUs [F-create], [F-ref].
  - It does not document creating new catalog products [F-overview].
  - FSN is "Flipkart Serial Number used to identify system objects such as Products". `listingId` is the internal listing ID for a seller `skuId` [F-gloss].
  - New products go through category → vertical → sub-vertical template download, upload, then auto-validation ("AV Failed") and manual QC (about 48 hours). Products already on Flipkart are "latched" to the existing catalog *(unconfirmed)* [T-fynd-fk-bulk], [T-fynd-fk-cat].
- **Grouping (fashion verticals)** *(unconfirmed)* [T-fynd-fk-faq], [T-fynd-fk-attr]:
  - Variants are built on **size and colour**.
  - `Style Code` is the same for all size variants and changes per colour.
  - `Group ID` is the same across all size and colour variants of one design. It is described as a "seller given identifier to group products of the same design".
  - So fashion supports 2 axes (size inside style code, colour across style codes, joined by Group ID).
- **Tools verticals use other axes** *(observed on live pages, unconfirmed as a rule)*:
  - Pliers show a `Length` selector, with values mixing units ("8 mm", "6.49 inch") [F-pdp-plier].
  - Hand tool kits and power-and-hand tool kits show `Number of Tools` [F-pdp-kit], [F-pdp-drill].
  - Single-sided wrenches show no selector. Each size is its own page, with `Size` as a plain attribute [F-pdp-wrench].
  - So the axis is a vertical attribute, and grouping looks like **one axis per page** in tools.
- **Depth.** One FSN per sellable product. A size or colour variant is its own product row in the template (one row per SKU, no style row) *(unconfirmed)* [T-fynd-fk-faq].
- **Lifecycle limits** *(unconfirmed)* [T-fynd-fk-faq]:
  - Variants cannot be added to an existing product later. All variants go in the original catalog sheet.
  - Variants cannot be deleted, only deactivated.
  - SKU IDs cannot change.
  - Duplicate listings are not allowed.
  - Changing colour or size attributes needs seller support.
- **No fitting axis.** Each SKU is a standalone FSN.

### 2.2 Required attributes

- **API (official)** [F-create], [F-ref]. Mandatory fields:
  - `product_id`
  - `price.mrp`, `price.selling_price`
  - `tax.hsn`, `tax.tax_code`
  - `listing_status` (ACTIVE/INACTIVE)
  - `fulfillment_profile` (NON_FBF, FBF_LITE, FBF, FBF_AND_FBF_LITE, FBF_AND_NON_FBF)
  - `fulfillment.shipping_provider` (FLIPKART/SELLER/FLIPKART_SELLER)
  - `fulfillment.procurement_type` (REGULAR, EXPRESS, INTERNATIONAL, MADE_TO_ORDER, DOMESTIC)
  - `locations[]{id, status, inventory}`
  - `address_label.manufacturer_details`
  - `address_label.packer_details` (when the packer is not the manufacturer)
  - `address_label.importer_details` (when the country of origin ≠ IN)
  - `address_label.countries_of_origin` (ISO-2)

  Conditional fields:
  - `packages[]`: `name` ≤64 characters, dimensions in cm, `weight`, `description` ≤4,000 characters
  - `dating_label.mfg_date` (epoch seconds), `dating_label.shelf_life` (≤60 months)
  - shipping fees (local/zonal/national)
- **Template mandatory (blue)** *(unconfirmed)* [T-fynd-fk-attr]:
  - Seller SKU ID, Listing Status, MRP, Selling Price, Fulfillment, HSN, Stock, Country of Origin, Tax Code, Brand, Size, Color
  - Package Weight (kg), Package L/B/H (cm), Suitable For, Image URL, Other Image URL, Pack of
  - Vertical-specific conditional fields
  - Manufacturer, packer and importer addresses are mandatory for new and existing listings
- **Template optional (green)** *(unconfirmed)*: Group ID, EAN/UPC, Description, Search Keywords, Key Features, Product Title, Video URL. "Filling them with incorrect information will lead to quality check rejection". You cannot add new attributes once the listing is verified [T-fynd-fk-attr].
- **Tools verticals, attributes seen on live pages** *(unconfirmed)*:

| Vertical (breadcrumb) | Attributes seen | Source |
|---|---|---|
| Hand Tools › Screwdrivers | Sales Package, Brand, Model Number, Tip Size, Color, Net Quantity, Magnetic Tip, Type, Product Type, Tool Usage Type, Model Name, Tip Type; Warranty; Generic Name, Country of Origin, Importer name/address | [F-pdp-sd] |
| Hand Tools › Wrench Sets | Sales Package, Brand, Combination Type, Material, Color, Net Quantity, Wrench Type, Rust Resistant, Adjustable, Sided, Jaw Size Scale, Flexible Head, Type, Size, Tool Usage Type, Model Number/Name, Weight; Generic Name, Country of Origin, Manufacturer and Packer name/address | [F-pdp-wrench] |
| Hand Tools › Pliers | Brand, Model Number, Type, Tool Usage Type, Overall Length; selector `Length` | [F-pdp-plier] |
| Hand Tools › Hand Tool Kits | Sales Package, Brand, Model Number/Name, Weight, Net Quantity; selector `Number of Tools` | [F-pdp-kit] |
| Power Tools › Power and Hand Tool Kits | Sales Package, Brand, Model Number, Color, Weight, Other Dimensions, Net Quantity, No Load Speed; selector `Number of Tools` | [F-pdp-drill] |

Crimping tools and measuring tools were not checked. Each vertical's template carries its own list.

### 2.3 Allowed values

- **API enums.** These are official [F-ref]:
  - `tax_code`: GST_0, GST_3, GST_5, GST_12, GST_18, GST_28, GST_40, GST_APPAREL, GST_Footwear, plus transition codes such as GST_Old_18_New_5
  - `listing_status`, `fulfillment_profile`, `shipping_provider` and `procurement_type` enums as listed in 2.2
  - `countries_of_origin` as ISO-2 codes
- **Templates.** Dropdown values are fixed per vertical. Fill sheets with acceptable values and use "Fast Validate" before uploading *(unconfirmed)* [T-fynd-fk-attr].
- **Units.** Package dimensions in cm and weight in kg (API and template) [F-create], [T-fynd-fk-attr]. Product-level axis values are vertical text (e.g. plier `Length` mixing mm and inch) [F-pdp-plier].
- **Sizes.** Apparel uses letter or number sizes. Footwear uses UK/India 2–16, Euro 15–50 or US. Custom size charts can be added per listing *(unconfirmed)* [T-fynd-fk-size].

### 2.4 Images *(all unconfirmed; no official Flipkart page found)*

- Primary image: white background, front view [T-fynd-fk-faq], [T-fynd-fk-attr].
- JPEG only.
- Minimum 2 and maximum 5 images.
- "Minimum resolution of 200x1000" (as written; probably a typo). 1000×1000 recommended.
- No text, watermarks, price tags, stickers or props. No cropped, stretched or blurred images [T-fynd-fk-faq].
- Images are supplied as URLs in the template, one row per SKU, so they are per variant [T-fynd-fk-bulk].

### 2.5 Identifiers and compliance

- **FSN.** Flipkart's identifier [F-gloss]. The listing API needs `product_id` (13–16 characters) [F-ref].
- **EAN/UPC.** Optional (green) in templates *(unconfirmed)* [T-fynd-fk-attr].
- **HSN.** Mandatory on the API listing (`tax.hsn`) [F-create]. GST comes from `tax_code`, not from HSN [F-create].
- **Brand approval.** Needs a trademark certificate or brand authorisation letter, the logo, MRP product images and, for resellers, a purchase invoice. Approval takes about 24–48 hours *(unconfirmed)* [T-fynd-fk-faq].
- **Manufacturer / packer / importer / country of origin.** Mandatory (API `address_label`) [F-create]. Live pages also show "Generic Name" [F-pdp-wrench].

### 2.6 Pricing per variant

- `price.mrp` and `price.selling_price` are **non-negative integers**, i.e. whole rupees with no paise. They are set per SKU/listing [F-create], [F-ref].
- The API does not document the selling price ≤ MRP rule. A third-party checklist says the selling price must be ≤ MRP and within a discount threshold *(unconfirmed)* [T-increff].
- MRP is inclusive of all taxes under Legal Metrology (section 5).

### 2.7 Per variant vs per family

There is no family-level record. Every SKU row carries the full title, attributes, images, price, HSN and compliance fields. Grouping is purely by Style Code/Group ID or the vertical's selector attribute [T-fynd-fk-faq], [T-fynd-fk-attr]. On tools pages, product titles look generated from attributes (brand + model + type, e.g. "TAPARIA 1173N-12 … Single Sided Open End Wrench") *(observation)* [F-pdp-wrench].

---

## 3. Myntra (Partner Portal DIY catalogue sheets)

The official portal (partners.myntrainfo.com) is a login-gated single-page app. Only "Loading…" rendered, so **everything in this section is unconfirmed** (integrator docs).

### 3.1 Variant model and depth

- **Style vs SKU.** The style is the product page. Seller SKUs are the size variations within a style [T-myntra-search].
- **One colour per style.** `styleGroupId` is described as "a number to identify all sizes of a product with same MRP and colour" (search excerpt of [T-fynd-my-attr]).
  - A different colour **or a different MRP** therefore means a different style.
  - An optional `Color Variant GroupId` links a style to its colour siblings by VAN.
- **VAN.** `vendorArticleNumber` uniquely identifies the product. ≤40 characters including spaces, e.g. `INTR000142-Chambray` [T-fynd-my-attr].
- **Axis count.** One axis per style (size). Colour is a link between styles, not an axis.
- **Mapping our model.**
  - A pack-qty or colour sub-axis must become separate styles.
  - Myntra has no pack-qty axis. Packs are separate articles.
- **Lifecycle.** Draft lot → `PARTNER_DRAFT` → `CATALOG_IN_PROGRESS` → QC → live (status P) → seller approval. An article-type change needs a new lot [T-fynd-my-cat].

### 3.2 Required attributes [T-fynd-my-attr]

- **Mandatory (yellow columns, except GTIN):**
  - `styleGroupId`, `vendorArticleNumber`, `vendorArticleName`, `brand` (dropdown)
  - Manufacturer name and address with pincode
  - Packer name and address with pincode
  - Country Of Origin (must match the manufacturer; if it differs, the address starts with "Imported by:")
  - `articleType` (must match the sheet name)
  - HSN, MRP
  - AgeGroup, Prominent Colour (dropdown), Brand Size, Standard Size, "is Standard Size present on Label", Brand Colour
  - FashionType, Year, season, materialCareDescription, Fabric, Fit
- These are fashion attributes. **No tools or hardware article type was found.** Myntra's categories seen were Apparel, Footwear, Beauty, Home and Accessories [T-streamoid-my]. Myntra may not accept our core catalogue; confirm before building a mapping.

### 3.3 Allowed values

- **Sizes.** Brand Size (from the tag) maps to a Myntra Standard Size (dropdown) [T-fynd-my-attr].
- **Size chart.** Mandatory for apparel. Missing size charts are a common rejection [T-streamoid-my].
- **Colour.** Prominent Colour comes from a dropdown. Brand Colour is free text [T-fynd-my-attr].

### 3.4 Images

- 5 to 7 images per VAN (per style, not per size). Bulk upload uses a folder named per VAN [T-fynd-my-cat].
- At least 1080×1440 px, **3:4** aspect, JPEG only, about 500 KB–1 MB, ≥72 dpi (search excerpt of [T-fynd-my-faq]). Streamoid gives a 1500×2000 px minimum on a white or light background [T-streamoid-my]. The two conflict.

### 3.5 Identifiers and compliance

- **Style ID** is Myntra-assigned ("product identifier", optional in the sheet). **VAN** is the seller's key [T-fynd-my-attr].
- **GTIN** is optional [T-fynd-my-attr].
- **HSN** is mandatory, e.g. 8-digit `61044300` [T-fynd-my-attr].
- **Brand.** Needs a letter of authorisation or ownership documents plus a trademark certificate or application [T-streamoid-my].

### 3.6 Pricing

- MRP sits on the style row. Because `styleGroupId` groups sizes with the same MRP, **all sizes in a style share one MRP** [T-fynd-my-attr].
- Selling price is also required [T-streamoid-my]. Where it is set (sheet or pricing upload) is unconfirmed.

### 3.7 Per style vs per SKU

| Field | Level | Source |
|---|---|---|
| Name (`vendorArticleName`), images, attributes, MRP, HSN, compliance | Style (VAN) | [T-fynd-my-attr], [T-fynd-my-cat] |
| Size, seller SKU, GTIN, inventory | SKU | [T-myntra-search], [T-fynd-my-attr] |

---

## 4. AJIO (Reliance seller central catalogue sheets)

Official pages give no catalogue specs: seller.ajio.com resources only lists titles, descriptions, images, pricing and variations [J-seller], and sellers.relianceretail.com says "700+ categories" [J-rr]. The rules below come from **AJIO's QC error-resolution sheet hosted on a Fynd CDN** [T-ajio-err] and integrator docs, so they are **unconfirmed**.

### 4.1 Variant model and depth

- **Style code.** Groups all size variants of one style. Rejection 331 reads: "capture same style code against all size variants of one style code, else it will show duplicate products on website" [T-ajio-err].
  - At most 18 characters.
  - A style code already used under another brick is rejected. The brick (category) is fixed per style code [T-ajio-err].
- **Colour per style.** The hierarchy is parent style → colour variants → size variants. Each colour has its own images [T-streamoid-ajio]. Colour on a style must be consistent across images [T-ajio-err]. That a new colour means a new style code is likely but unconfirmed.
- **Size per SKU.** Standard size must be unique per style. Size values come from an AJIO size master; a missing value means asking support to add it [T-ajio-err].
- **Sheet layout.** No style row; one row per variant SKU [T-fynd-ajio-faq].
- **Lifecycle limits.** Variants cannot be added to an existing product later. Deleting variants goes through the account manager [T-fynd-ajio-faq].
- **Packs.** Handled by `component count` and `Net Quantity`, not as variants. The pack image must be staged when the count is above 1 [T-ajio-err].
- **Axis count.** One per style (size). The second axis becomes separate style codes.

### 4.2 Required attributes

- **Seen as mandatory in error rows** [T-ajio-err]:
  - EAN, Style Code, Size/Standard Size
  - MODEL image URL
  - Primary Color, Color Family, Secondary Color (with the pack rules below)
  - MRP (non-negative), HSN (validated against the product)
  - Country of Origin, Manufactured By, Marketed By, Net Quantity
  - Article/package dimensions with units, Style Type
  - Size chart (for sized bricks)
- **Other rules** [T-ajio-err]:
  - "Legal Mandatory attributes" are checked at content QC.
  - Brand must be authorised on the seller account ("not authorised to sell this brand").
  - Dropdown values must be picked, not pasted.
- **Category fit.** Integrator guides list Apparel, Footwear, Beauty and Home & Lifestyle. **No tools or hardware brick was found** [T-streamoid-ajio]. Confirm before mapping.

### 4.3 Allowed values

- All attribute values come from dropdowns. Sizes come from a size master [T-ajio-err].
- **Colour rules** [T-ajio-err]:
  - Primary colour in proper case, with "&" for two colours.
  - More than two colours: "Multicoloured", family "Multi".
  - Pack of 2: Primary "A & B", Family A, Secondary B.
  - Pack of 3+: Multicoloured/Multi.
- **Measurements.** Must include units ("Height: 45 cm") and match the scale images [T-ajio-err].

### 4.4 Images

- **First image.** The `MODEL` URL field is mandatory and becomes the search image [T-ajio-err].
- **File size.** Each image file must be >120 KB [T-ajio-err].
- **Content rules** [T-ajio-err]:
  - Light background, preferably RGB 200–255. No dark or lifestyle backgrounds.
  - Only one view and one product on the first image, with no inset, text, logo, watermark or border.
  - Package views only as secondary images.
  - No size-chart image among product images.
  - No duplicate images.
- **Hosting.** URLs must be Amazon S3, Google Drive or Dropbox, or a zip whose file names match the sheet [T-ajio-err].
- **Count and size.** 1–14 images; more than 1,000 px on both sides [T-fynd-ajio-faq]. Aspect ratio 1:1.25, JPEG/PNG, 200 KB–1 MB (search excerpt; page 404 on fetch) [T-jio-ajio-img]. Streamoid recommends 1500×2000 px with the product at 75–85% of the frame [T-streamoid-ajio].

### 4.5 Identifiers

- **EAN mandatory** for every row: "EAN should be a unique 13 digit numeric code without any special characters" [T-ajio-err].
  - No duplicates in an upload.
  - An EAN already registered to a different commercial model is rejected [T-ajio-err].
- HSN, brand authorisation, country of origin, manufacturer and marketer details: see 4.2.

### 4.6 Pricing

MRP is required per row [T-ajio-err]. Selling price is listed as required by one guide [T-streamoid-ajio]. GST inclusion follows MRP law (section 5).

### 4.7 Per style vs per SKU

Images and descriptive attributes are per style code. EAN, size and inventory are per SKU row [T-ajio-err], [T-fynd-ajio-faq].

---

## 5. India-wide compliance (applies to every channel)

Legal Metrology (Packaged Commodities) Rules 2011, Rule 6(10) (2017 amendment, in force 2018-01-01). An e-commerce entity must show the Rule 6(1) declarations on its platform [L-lks]:

- name and address of the manufacturer, packer or importer
- country of origin for imports
- common or generic name
- net quantity, unit or number of units
- best-before date where relevant
- **MRP "inclusive of all taxes"**
- dimensions where relevant

Month and year of manufacture may be omitted online, but the physical pack still needs every declaration. A manufacturer cannot declare different MRPs on identical packages [L-lks]. The PIB release on the amendment (PRID 1494121) returned 403 [L-pib].

---

## 6. Cross-marketplace: strictest requirement wins

| Dimension | Amazon.in | Flipkart | Myntra | AJIO | Strictest / canonical must… |
|---|---|---|---|---|---|
| Axes per family | 1–3 per theme; enum per product type [A-guide] | Fashion: size within style + colour across styles via Group ID. Tools: one vertical selector per page *(obs.)* | 1 (size); colour = separate style; different MRP = separate style | 1 (size); colour = separate style *(likely)* | Store ≤2 axes, but be able to **explode axis 2 into separate families/styles** (Myntra, AJIO, probably Flipkart tools) and to pick a 1-, 2- or 3-token theme (Amazon) |
| Axis vocabulary | Theme tokens + typed attributes (`color`, `number_of_items`, size attrs) | Vertical attribute (Size, Color, Length, Number of Tools) | Standard Size from a master list | Size master; colour dropdowns | Store each axis as a **typed attribute key + value + unit**, not free text; map to channel enums per vertical |
| Add variants later | Yes (add a child) | No *(unconf.)* | New lot | No *(unconf.)* | Treat Flipkart/AJIO families as frozen once pushed; new sub-variant = new family there |
| Identifier per SKU | GTIN (GS1 India) unless exempt; unique per child [A-blogid], [A-guide] | Optional EAN | GTIN optional | **EAN-13 mandatory, unique** | Require an **EAN-13 per sub-variant** (nullable only with an Amazon exemption flag, which blocks AJIO) |
| HSN | 4 or 6/8 digits by turnover [A-hsn] | Mandatory (API) [F-create] | Mandatory | Mandatory, validated | HSN per SKU (8 digits recommended), plus a separate **GST rate → channel tax code** map (Flipkart `tax_code`) |
| MRP | `maximum_retail_price` (IN only), tax-incl. [A-offer] | Integer rupees [F-ref] | One MRP per style group | Required | MRP per SKU, **whole rupees**, tax-inclusive; Myntra needs MRP equal across sizes in one style |
| Selling price | `our_price.value_with_tax` [A-offer] | Integer, ≤ MRP *(unconf.)* | Required | Required | Selling price per SKU, ≤ MRP, whole rupees, GST-inclusive |
| Main image size | 500–10,000 px longest side; ≥1,000 for zoom [A-img] | 1000×1000 rec. *(unconf.)* | ≥1080×1440, 3:4 *(unconf.)* | >1000 px both sides, 1:1.25, >120 KB [T-ajio-err] | Keep a **master ≥2000 px** and derive per-channel crops (1:1 vs 3:4 vs 4:5 cannot be one file) |
| Background | White, 85% fill *(unconf.)* | White primary *(unconf.)* | White/light *(unconf.)* | RGB 200–255 | Pure white (255) satisfies all |
| Image count | 1 main + 8 + swatch [A-media] | 2–5 *(unconf.)* | 5–7 per style | 1–14 | Store ≥5, export ≤5 for Flipkart and ≤9 for Amazon; order matters (first = front/model) |
| Image level | Per child ASIN | Per SKU row | Per style (VAN) | Per style | Images at **variant (colour/style) level**, optionally overridden per sub-variant |
| Title | ≤200 chars, banned chars, word ≤2× [A-title] | Generated from attributes *(obs.)* | `vendorArticleName` | — | Canonical title ≤200 chars with no `!$?_{}^¬¦`; keep structured brand/model/type so Flipkart-style titles can be generated |
| Bullets | ~5 × ~500 chars *(unconf.)*; no emojis/special chars [A-bullets] | Key Features *(limits unknown)* | — | — | ≤5 bullets, plain text, no emojis; truncate per channel |
| Description | ≤2,000 chars incl. HTML *(unconf.)* [A-desc] | Description field (package description ≤4,000 in API) | Care/description fields | — | ≤2,000 chars, plain text or minimal HTML |
| Compliance | COO, manufacturer, packer, importer (+ unit count, net content) *(unconf. names)* | `address_label` manufacturer/packer/importer/COO mandatory [F-create] | Manufacturer, packer (pincode), COO, "Imported by" | COO, Manufactured By, Marketed By, Net Quantity | Store a **structured** manufacturer, packer, importer and marketer (name, address, pincode, country), COO (ISO-2), generic name, net quantity + unit |
| Brand gate | Approval for gated brands [A-restr] | Brand approval docs | Brand from master + LOA | Brand must be authorised | Per brand × channel approval status; block pushes until approved |

### Hard limits the canonical model must cover

1. **Two axes in our model, but 1-axis families on Myntra/AJIO.** The converter must split one product into N styles keyed by the axis-2 value (or by MRP for Myntra) and link them (Myntra `Color Variant GroupId`, Flipkart `Group ID`).
2. **Amazon themes are a per-product-type enum** fetched from `getDefinitionsProductType` (A21TJRUUN4KGV, `parentageLevel=CHILD`). Each family needs a resolved theme or falls back to standalone (`NONE`). Watch `$lifecycle.enumDeprecated`.
3. **Only leaves are sellable everywhere.** Price, stock, identifier, MRP and HSN live on the sub-variant (or the variant when there is no sub-axis). Amazon's parent has no price, ID or quantity.
4. **EAN-13 per sellable SKU, unique, GS1 India-issued.** Mandatory for AJIO and for Amazon without an exemption. Exemption is per brand and category and is not available for brands that already barcode.
5. **Whole-rupee MRP and selling price, tax-inclusive, selling ≤ MRP.** Myntra additionally needs one MRP per style.
6. **HSN (8 digits) plus a GST rate on every SKU,** with a channel tax-code map (Flipkart enum incl. GST_40 and transition codes).
7. **Structured Legal Metrology block:** manufacturer, packer, importer (required when COO ≠ IN), marketer, COO (ISO-2), generic name, net quantity + unit. Every channel rejects listings without it.
8. **Units on every measured attribute** (Amazon unit enums per attribute; Flipkart cm/kg for packages; AJIO wants units written into measurement values). Store value + unit and convert on export.
9. **Image master ≥2000 px on white,** with per-channel aspect crops (Amazon/Flipkart square, Myntra 3:4, AJIO 1:1.25), files >120 KB, JPEG. The first image is a single front view with no text.
10. **Axis values must map to channel vocabularies:** Myntra Standard Size and AJIO size master (unknown values are rejected until support adds them), Flipkart vertical dropdowns, Amazon enums. Keep a per-channel value map with a "needs mapping" state.
11. **Freeze after push** on Flipkart/AJIO (no adding or deleting variants, SKU ID immutable). Adding a sub-variant later must create a new family there.
12. **Title ≤200 chars, banned characters, ≤2 repeats per word; ≤5 bullets with no emojis; description ≤2,000 chars.** Validate at authoring time, then use Amazon `VALIDATION_PREVIEW` before any real push.
13. **Category fit.** Myntra and AJIO showed no tools or hardware categories in any source. Confirm that a brick or article type exists for our catalogue before building those converters.

---

## 7. Gaps and pages that failed

- Seller Central help pages (`sellercentral.amazon.*/gp/help/...`, `/help/hub/reference/...`) render via JavaScript. Fetches returned only navigation (image requirements G1881/G9FUUH87RBNXGKB7, parent-child 8841). The figures above come from an Amazon moderator forum post and search excerpts.
- `partners.myntrainfo.com` showed only "Loading…" (SPA, login). No public Myntra spec was found.
- AJIO: `seller.ajio.com` resources has no specs. `sellers.relianceretail.com` is marketing only. The JioCommerce image and attribute pages return 404, and the docs.fynd.com mirrors return 403.
- Flipkart publishes no public listing, image or variant guidelines. The `/api-docs` cover listing (offer) fields only, not catalogue creation.
- The PIB release on the Legal Metrology amendment returned 403.
- Not verified: amazon.in product type names for our categories, and the theme enums per product type. Next step: one `searchDefinitionsProductTypes` call plus `getDefinitionsProductType` calls (read-only) on our SP-API app.

---

## Sources

Amazon (official):

- [A-guide] Building Listings Management Workflows Guide: https://developer-docs.amazon/sp-api/docs/building-listings-management-workflows-guide.md
- [A-put] putListingsItem reference: https://developer-docs.amazon/sp-api/reference/putlistingsitem.md
- [A-prev] Preview errors before creating a listing: https://developer-docs.amazon/sp-api/docs/preview-errors-before-creating-a-listing.md
- [A-prevpatch] Preview errors before partially updating: https://developer-docs.amazon/sp-api/docs/preview-errors-before-partially-updating-a-listing.md
- [A-ptd] Product Type Definitions API: https://developer-docs.amazon/sp-api/docs/product-type-definitions-api.md
- [A-ptdget] Retrieve a product type definition: https://developer-docs.amazon/sp-api/docs/retrieve-a-product-type-definition.md
- [A-meta] Product Type Definition Meta-Schema: https://developer-docs.amazon/sp-api/docs/product-type-definition-meta-schema.md
- [A-search] Search available product type definitions: https://developer-docs.amazon/sp-api/docs/search-available-product-type-definitions.md (reference: https://developer-docs.amazon.com/sp-api/reference/searchdefinitionsproducttypes)
- [A-faq] Listings APIs FAQ: https://developer-docs.amazon/sp-api/docs/listings-apis-faq.md
- [A-media] Submit media: https://developer-docs.amazon/sp-api/docs/submit-media.md
- [A-offer] Manage purchasable offer: https://developer-docs.amazon/sp-api/docs/manage-purchasable-offer.md
- [A-feed] Submit listings data (JSON_LISTINGS_FEED): https://developer-docs.amazon/sp-api/docs/submit-listings-data.md
- [A-manage] Manage Product Listings guide: https://developer-docs.amazon/sp-api/docs/manage-product-listings-guide.md
- [A-complex] Guidance for complex attributes: https://developer-docs.amazon/sp-api/docs/listings-items-guidance-for-complex-attributes.md
- [A-themes] Removal of unused variation themes (changelog): https://developer-docs.amazon/sp-api/changelog/upcoming-removal-of-unused-variation-themes-in-the-listings-items-api
- [A-restr] Listings Restrictions API: https://developer-docs.amazon/sp-api/docs/listings-restrictions-api.md
- [A-blogvar] sell.amazon.in, create variations using templates: https://sell.amazon.in/seller-blog/how-to-create-variations-using-templates
- [A-blogid] sell.amazon.in, how to get a product ID: https://sell.amazon.in/seller-blog/how-to-get-a-product-id-for-selling-on-amazon
- [A-photo] sell.amazon.in, product photography (2017): https://sell.amazon.in/seller-blog/how-to-do-product-photography-for-amazon
- [A-title] Amazon.in forum announcement, title requirements from 2025-01-21: https://sellercentral.amazon.in/seller-forums/discussions/t/6cae8579-d09f-484d-98ca-a2b057c175a2
- [A-bullets] Bullet point update, 2024-08-15: https://sellercentral.amazon.com/seller-forums/discussions/t/65f8e647-977d-49ac-9036-2049b96720b2
- [A-bullets2] Forum excerpts on bullet lengths (search only, unconfirmed): https://sellercentral.amazon.com/seller-forums/discussions/t/5f971917-ffa0-4f45-a0b1-648e093470d0
- [A-img] Amazon moderator post, product image requirements: https://sellercentral-europe.amazon.com/seller-forums/discussions/t/4b3c4c39-6f8c-4312-aa0e-99982eb8f5e1
- [A-hsn] Amazon.in forum, HSN for e-invoice/e-waybill: https://sellercentral.amazon.in/seller-forums/discussions/t/a8c9f72a-8255-43dd-9241-4c7b0dca2439
- [A-desc] Amazon-hosted PDF, 2,000-character description (search excerpt, not fetched): https://m.media-amazon.com/images/G/31/02/RW32A65AJD._CB467907754_.pdf
- [A-help-var] Seller Central, parent-child relationships (did not render): https://sellercentral.amazon.com/gp/help/external/8841
- [A-gtin-help] Seller Central GTIN exemption help (search excerpt, did not render): https://sellercentral.amazon.com/help/hub/reference/external/200426310
- [A-coo] Inc42, Amazon.in country-of-origin deadline (news): https://inc42.com/buzz/amazon-sets-august-10-deadline-for-sellers-to-display-country-of-origin

Flipkart (official):

- [F-create] POST /listings/v3: https://seller.flipkart.com/api-docs/listing-api-docs/v3/CreateListingsAPI.html
- [F-ref] Listing Management API reference: https://seller.flipkart.com/api-docs/listing-api-docs/LMAPIRef.html
- [F-overview] Listing Management API overview: https://seller.flipkart.com/api-docs/listing-api-docs/LMAPIOverview.html
- [F-gloss] Glossary: https://seller.flipkart.com/api-docs/glossary.html
- [F-pdp-wrench] Live page, Taparia 1173N-12 wrench: https://www.flipkart.com/taparia-1173n-12-single-sided-open-end-wrench/p/itmd3a7cc2aa5106
- [F-pdp-plier] Live page, Taparia 1621-8 plier: https://www.flipkart.com/taparia-1621-8-1621-8n-combination-snap-ring-plier-lineman/p/itmd0212cd62739c
- [F-pdp-kit] Live page, Taparia home tool kit: https://www.flipkart.com/taparia-home-tool-kit-hand/p/itmedf739be4f5ef
- [F-pdp-drill] Live page, Bosch GSB 500 RE kit: https://flipkart.com/bosch-gsb-500-re-power-hand-tool-kit/p/itmc5e2661991bc8
- [F-pdp-sd] Live page, Stanley screwdriver set: https://www.flipkart.com/stanley-na-combination-screwdriver-set/p/itm452be865788f2

Myntra / AJIO (official, little content):

- [M-portal] Myntra partner portal (SPA, login): https://partners.myntrainfo.com/
- [J-seller] AJIO seller resources: http://seller.ajio.com/ajiocommerce/resources/
- [J-rr] Reliance Retail seller central: https://sellers.relianceretail.com/

Third-party (unconfirmed):

- [T-fynd-amz-attr] Fynd, Amazon attributes: https://documentation.fynd.com/commerce/docs/openapi/listings-management/amazon/attribute-amazon.md
- [T-fynd-amz-img] Fynd, Amazon image guidelines: https://documentation.fynd.com/commerce/docs/openapi/listings-management/amazon/image-guidelines-amazon.md
- [T-kua] kua.ai, summary of Amazon Tools & Home Improvement style guide: https://kua.ai/blog/selling-on-amazon-category-style-guide-for-tools-home-improvement
- [T-varfix] variationfix, Amazon variation themes guide: https://variationfix.pages.dev/blog/amazon-variation-themes-guide
- [T-gating] Seller forum, brand approval invoices/LOA: https://sellercentral-europe.amazon.com/seller-forums/discussions/t/0e55b84f-323e-4c18-ae6d-bf18ac66f7d2
- [T-fynd-fk-faq] Fynd, Flipkart FAQ: https://documentation.fynd.com/commerce/docs/openapi/listings-management/flipkart/faq-flipkart.md
- [T-fynd-fk-attr] Fynd, Flipkart attributes: https://documentation.fynd.com/commerce/docs/openapi/listings-management/flipkart/attribute-flipkart.md
- [T-fynd-fk-cat] Fynd, Flipkart cataloging: https://documentation.fynd.com/commerce/docs/openapi/listings-management/flipkart/cataloging-flipkart
- [T-fynd-fk-bulk] Fynd, Flipkart bulk listing: https://documentation.fynd.com/commerce/docs/openapi/listings-management/flipkart/bulk-listing.md
- [T-fynd-fk-size] Fynd, Flipkart sizing: https://documentation.fynd.com/commerce/docs/openapi/listings-management/flipkart/sizing-flipkart
- [T-increff] Increff, Flipkart listing checklist (search excerpt): https://support.increff.com/support/solutions/articles/36000429630-flipkart-listing-checklist
- [T-fynd-my-attr] Fynd, Myntra attributes: https://documentation.fynd.com/commerce/docs/openapi/listings-management/myntra/attribute-myntra.md
- [T-fynd-my-cat] Fynd, Myntra cataloging: https://documentation.fynd.com/commerce/docs/openapi/listings-management/myntra/cataloging-myntra.md
- [T-fynd-my-faq] Fynd, Myntra FAQ (403 on fetch; figures from search excerpt): https://platform.fynd.com/help/docs/openapi/listings-management/myntra/faq-myntra
- [T-myntra-search] Fynd Myntra listing report (style ID / seller SKU definitions, search excerpt): https://documentation.fynd.com/commerce/docs/openapi/listings-management/myntra/listing-report-myntra
- [T-streamoid-my] Streamoid, Myntra seller guide: https://streamoid.com/resources/guide/myntra-seller-guide
- [T-ajio-err] AJIO error resolution guidelines (Fynd-hosted PDF): https://cdn.pixelbin.io/v2/noisy-leaf-04a452/original/Marketplace-Content-University/MCU-Images/Listing-Management/Ajio/Ajio-Error-resolution-guidelines.pdf
- [T-fynd-ajio-faq] Fynd, AJIO FAQ: https://documentation.fynd.com/commerce/docs/openapi/listings-management/ajio/faq-ajio.md
- [T-jio-ajio-img] JioCommerce, AJIO image guidelines (404 on fetch; figures from search excerpt): https://platform.jiocommerce.io/help/docs/openapi/listings-management/ajio/image-guidelines-ajio
- [T-streamoid-ajio] Streamoid, AJIO seller guide: https://streamoid.com/resources/guide/ajio-seller-guide

Law:

- [L-lks] Lakshmikumaran & Sridharan, LM (Packaged Commodities) Amendment Rules 2017: https://www.lkslaw.com/insights/articles/aiming-greater-transparency-on-sale-of-packaged-commodity-online
- [L-pib] PIB release on the 2017 amendment (403 on fetch): https://pib.gov.in/PressReleasePage.aspx?PRID=1494121
