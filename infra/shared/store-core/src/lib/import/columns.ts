import { SUBSCRIPTION_INTERVALS, type SubscriptionInterval } from '@/lib/subscriptions/intervals'
import { EXTRA_FIELDS, type ExtraField, type ExtraGroup } from '@/lib/catalog/product-extra-fields'

export type RowType = 'product' | 'variant' | 'sub_variant'
export type Coercer = 'text' | 'number' | 'int' | 'bool' | 'date' | 'csv' | 'json'

// Which worksheet a column lives on in the multi-sheet template. Core sheets carry the identity +
// pricing of each level; attribute sheets segregate the many optional product fields so no sheet is
// unwieldy. Attribute sheets are keyed back to their level's SKU.
export type SheetName =
  | 'Products'
  | 'Product · Details'
  | 'Variants'
  | 'Sub-variants'
  | 'Product · Shipping'
  | 'Product · Compliance'
  | 'Product · Digital'
  | 'Product · SEO & Audience'

// Blank-cell policy for OPTIONAL columns (#492). A blank optional cell is coerced to `undefined`
// and its key is omitted from the draft (coerce.ts). The documented default for every optional
// field is therefore: on UPDATE keep the product's existing live value (backfillBlankOptionalFields
// in to-draft.ts carries it back so the shared publish SQL cannot NULL it out), and on CREATE take
// the DB column default (admin-service/database/tables/catalog.sql, e.g. inventory_quantity 0 / stock_status 'In Stock' /
// currency 'INR' / return_window_days 7). Identical for Google Sheets and CSV — both coerce here.
// `required` columns (sku/name/row_type/variant_name/sub_variant_name) are never defaulted.
export interface ImportColumn {
  key: string
  header: string
  coerce: Coercer
  rowTypes: RowType[]
  required?: boolean
  help?: string
  // Key into ENUMS (src/lib/import/enums.ts) → renders a dropdown in the template.
  // bool columns get the TRUE/FALSE list automatically; no need to set this.
  enumKey?: string
  // Which worksheet this column belongs to in the multi-sheet template. Defaults are derived in
  // sheetFor() from rowTypes + key when not set explicitly here.
  sheet?: SheetName
}

// Grouping columns that structure a product + its variants + sub-variants across
// consecutive rows. Not product fields — they wire the hierarchy together.
export const STRUCTURE_COLUMNS: ImportColumn[] = [
  {
    key: 'row_type',
    header: 'row_type',
    coerce: 'text',
    rowTypes: ['product', 'variant', 'sub_variant'],
    required: true,
    help: 'product | variant | sub_variant',
  },
  {
    key: 'parent_sku',
    header: 'parent_sku',
    coerce: 'text',
    rowTypes: ['variant', 'sub_variant'],
    help: 'SKU of the product this row belongs to',
  },
  {
    key: 'variant_sku',
    header: 'variant_sku',
    coerce: 'text',
    rowTypes: ['sub_variant'],
    help: 'SKU of the variant this sub-variant belongs to',
  },
  {
    key: 'image_urls',
    header: 'image_urls',
    coerce: 'text',
    rowTypes: ['product'],
    help: 'Pipe-delimited image URLs: a.jpg|b.jpg — fetched and uploaded on import',
  },
]

// Product columns — the exact set the publish path writes (product-draft.ts UPDATE
// products SET ...). category/brand/supplier are given by NAME here and resolved to
// ids by the engine; category & brand must already exist or the row errors.
/** Per-interval subscription price column key, e.g. subscription_price_monthly. */
export const subscriptionPriceKey = (interval: SubscriptionInterval) => `subscription_price_${interval}`

function intervalPriceColumns(prefix: string, rowTypes: RowType[], note?: string): ImportColumn[] {
  return SUBSCRIPTION_INTERVALS.map(iv => ({
    key: subscriptionPriceKey(iv),
    header: `${prefix}${subscriptionPriceKey(iv)}`,
    coerce: 'number' as const,
    rowTypes,
    help: `${iv} price per cycle (incl. GST); blank = subscription_price${note ? `. ${note}` : ''}`,
  }))
}

export const PRODUCT_COLUMNS: ImportColumn[] = [
  {
    key: 'sku',
    header: 'sku',
    coerce: 'text',
    rowTypes: ['product'],
    required: true,
    help: 'Unique product SKU — matches an existing product to update, else creates',
  },
  { key: 'name', header: 'name', coerce: 'text', rowTypes: ['product'], required: true },
  { key: 'slug', header: 'slug', coerce: 'text', rowTypes: ['product'], help: 'Optional — kept/derived if blank' },
  {
    key: 'category',
    header: 'category',
    coerce: 'text',
    rowTypes: ['product'],
    help: 'Existing category name (resolved to id)',
  },
  {
    key: 'brand',
    header: 'brand',
    coerce: 'text',
    rowTypes: ['product'],
    help: 'Existing brand name (resolved to id)',
  },
  {
    key: 'supplier',
    header: 'supplier',
    coerce: 'text',
    rowTypes: ['product'],
    help: 'Existing supplier name (resolved to id)',
  },
  { key: 'description', header: 'description', coerce: 'text', rowTypes: ['product'] },
  { key: 'short_description', header: 'short_description', coerce: 'text', rowTypes: ['product'] },
  { key: 'base_price', header: 'base_price', coerce: 'number', rowTypes: ['product'] },
  { key: 'price_ex_gst', header: 'price_ex_gst', coerce: 'number', rowTypes: ['product'] },
  { key: 'currency', header: 'currency', coerce: 'text', rowTypes: ['product'] },
  { key: 'mrp', header: 'mrp', coerce: 'number', rowTypes: ['product'] },
  { key: 'mrp_ex_gst', header: 'mrp_ex_gst', coerce: 'number', rowTypes: ['product'] },
  {
    key: 'gst_percentage',
    header: 'gst_percentage',
    coerce: 'number',
    rowTypes: ['product'],
    enumKey: 'gst_percentage',
  },
  { key: 'hsn_code', header: 'hsn_code', coerce: 'text', rowTypes: ['product'] },
  { key: 'cost_price', header: 'cost_price', coerce: 'number', rowTypes: ['product'] },
  { key: 'made_by_us', header: 'made_by_us', coerce: 'bool', rowTypes: ['product'], help: 'true when the store makes it itself: no supplier, and no cost in the profit' },
  { key: 'discount_pct', header: 'discount_pct', coerce: 'number', rowTypes: ['product'] },
  { key: 'weight', header: 'weight', coerce: 'number', rowTypes: ['product'] },
  { key: 'dimensions', header: 'dimensions', coerce: 'text', rowTypes: ['product'] },
  { key: 'material', header: 'material', coerce: 'text', rowTypes: ['product'] },
  { key: 'finish', header: 'finish', coerce: 'text', rowTypes: ['product'] },
  { key: 'size', header: 'size', coerce: 'text', rowTypes: ['product'] },
  { key: 'color', header: 'color', coerce: 'text', rowTypes: ['product'] },
  { key: 'color_hex', header: 'color_hex', coerce: 'text', rowTypes: ['product'] },
  { key: 'is_featured', header: 'is_featured', coerce: 'bool', rowTypes: ['product'] },
  {
    key: 'has_variants',
    header: 'has_variants',
    coerce: 'bool',
    rowTypes: ['product'],
    help: 'true when the product has variant rows below it',
  },
  { key: 'variant_type', header: 'variant_type', coerce: 'text', rowTypes: ['product'] },
  { key: 'sub_variant_type', header: 'sub_variant_type', coerce: 'text', rowTypes: ['product'] },
  { key: 'mpn', header: 'mpn', coerce: 'text', rowTypes: ['product'] },
  { key: 'gtin', header: 'gtin', coerce: 'text', rowTypes: ['product'] },
  { key: 'barcode', header: 'barcode', coerce: 'text', rowTypes: ['product'] },
  { key: 'isbn', header: 'isbn', coerce: 'text', rowTypes: ['product'] },
  { key: 'asin', header: 'asin', coerce: 'text', rowTypes: ['product'] },
  { key: 'brand_part_number', header: 'brand_part_number', coerce: 'text', rowTypes: ['product'] },
  { key: 'weight_grams', header: 'weight_grams', coerce: 'int', rowTypes: ['product'] },
  { key: 'net_weight_grams', header: 'net_weight_grams', coerce: 'int', rowTypes: ['product'] },
  { key: 'volume_ml', header: 'volume_ml', coerce: 'number', rowTypes: ['product'] },
  { key: 'length_cm', header: 'length_cm', coerce: 'number', rowTypes: ['product'] },
  { key: 'breadth_cm', header: 'breadth_cm', coerce: 'number', rowTypes: ['product'] },
  { key: 'height_cm', header: 'height_cm', coerce: 'number', rowTypes: ['product'] },
  { key: 'package_type', header: 'package_type', coerce: 'text', rowTypes: ['product'], enumKey: 'package_type' },
  { key: 'country_of_origin', header: 'country_of_origin', coerce: 'text', rowTypes: ['product'] },
  {
    key: 'inventory_quantity',
    header: 'inventory_quantity',
    coerce: 'number',
    rowTypes: ['product'],
    help: 'Ignored for variant products (rolled up from children)',
  },
  { key: 'inventory_sync', header: 'inventory_sync', coerce: 'bool', rowTypes: ['product'] },
  { key: 'low_stock_threshold', header: 'low_stock_threshold', coerce: 'number', rowTypes: ['product'] },
  { key: 'stock_status', header: 'stock_status', coerce: 'text', rowTypes: ['product'], enumKey: 'stock_status' },
  { key: 'extra_delivery_days', header: 'extra_delivery_days', coerce: 'int', rowTypes: ['product'] },
  { key: 'handling_days', header: 'handling_days', coerce: 'int', rowTypes: ['product'] },
  { key: 'shipping_class', header: 'shipping_class', coerce: 'text', rowTypes: ['product'], enumKey: 'shipping_class' },
  { key: 'is_oversized', header: 'is_oversized', coerce: 'bool', rowTypes: ['product'] },
  { key: 'volumetric_weight_grams', header: 'volumetric_weight_grams', coerce: 'int', rowTypes: ['product'] },
  { key: 'fragile', header: 'fragile', coerce: 'bool', rowTypes: ['product'] },
  { key: 'hazardous', header: 'hazardous', coerce: 'bool', rowTypes: ['product'] },
  { key: 'flammable', header: 'flammable', coerce: 'bool', rowTypes: ['product'] },
  { key: 'perishable', header: 'perishable', coerce: 'bool', rowTypes: ['product'] },
  { key: 'shelf_life_days', header: 'shelf_life_days', coerce: 'int', rowTypes: ['product'] },
  { key: 'serialized', header: 'serialized', coerce: 'bool', rowTypes: ['product'] },
  { key: 'certifications', header: 'certifications', coerce: 'csv', rowTypes: ['product'] },
  { key: 'compliance_standard', header: 'compliance_standard', coerce: 'text', rowTypes: ['product'] },
  { key: 'safety_rating', header: 'safety_rating', coerce: 'text', rowTypes: ['product'] },
  { key: 'warranty_months', header: 'warranty_months', coerce: 'int', rowTypes: ['product'] },
  { key: 'warranty_type', header: 'warranty_type', coerce: 'text', rowTypes: ['product'], enumKey: 'warranty_type' },
  { key: 'condition', header: 'condition', coerce: 'text', rowTypes: ['product'], enumKey: 'condition' },
  { key: 'grade', header: 'grade', coerce: 'text', rowTypes: ['product'] },
  { key: 'is_cod_allowed', header: 'is_cod_allowed', coerce: 'bool', rowTypes: ['product'] },
  { key: 'launch_date', header: 'launch_date', coerce: 'date', rowTypes: ['product'] },
  { key: 'discontinue_date', header: 'discontinue_date', coerce: 'date', rowTypes: ['product'] },
  { key: 'sort_order', header: 'sort_order', coerce: 'int', rowTypes: ['product'] },
  { key: 'is_digital', header: 'is_digital', coerce: 'bool', rowTypes: ['product'] },
  { key: 'download_url', header: 'download_url', coerce: 'text', rowTypes: ['product'] },
  { key: 'license_type', header: 'license_type', coerce: 'text', rowTypes: ['product'] },
  { key: 'file_format', header: 'file_format', coerce: 'text', rowTypes: ['product'] },
  { key: 'platform_compatibility', header: 'platform_compatibility', coerce: 'csv', rowTypes: ['product'] },
  { key: 'is_subscription', header: 'is_subscription', coerce: 'bool', rowTypes: ['product'] },
  {
    key: 'subscription_interval',
    header: 'subscription_interval',
    coerce: 'text',
    rowTypes: ['product'],
    enumKey: 'subscription_interval',
  },
  {
    key: 'subscription_intervals',
    header: 'subscription_intervals',
    coerce: 'text',
    rowTypes: ['product'],
    help: 'weekly|monthly|quarterly|yearly (pipe or comma separated)',
  },
  {
    key: 'subscription_price',
    header: 'subscription_price',
    coerce: 'number',
    rowTypes: ['product'],
    help: 'Simple products only (incl. GST); blank = one-time price',
  },
  ...intervalPriceColumns('', ['product'], 'Simple products only'),
  {
    key: 'subscription_total_cycles',
    header: 'subscription_total_cycles',
    coerce: 'int',
    rowTypes: ['product'],
    help: '1-520; blank = until cancelled',
  },
  {
    key: 'subscription_min_cycles',
    header: 'subscription_min_cycles',
    coerce: 'int',
    rowTypes: ['product'],
    help: 'Minimum commitment; cannot exceed subscription_total_cycles',
  },
  { key: 'is_bundle', header: 'is_bundle', coerce: 'bool', rowTypes: ['product'] },
  { key: 'meta_title', header: 'meta_title', coerce: 'text', rowTypes: ['product'] },
  { key: 'meta_description', header: 'meta_description', coerce: 'text', rowTypes: ['product'] },
  { key: 'meta_keywords', header: 'meta_keywords', coerce: 'csv', rowTypes: ['product'] },
  { key: 'is_searchable', header: 'is_searchable', coerce: 'bool', rowTypes: ['product'] },
  { key: 'tax_class', header: 'tax_class', coerce: 'text', rowTypes: ['product'], enumKey: 'tax_class' },
  { key: 'inclusive_tax', header: 'inclusive_tax', coerce: 'bool', rowTypes: ['product'] },
  { key: 'age_min', header: 'age_min', coerce: 'int', rowTypes: ['product'] },
  { key: 'age_max', header: 'age_max', coerce: 'int', rowTypes: ['product'] },
  { key: 'target_gender', header: 'target_gender', coerce: 'text', rowTypes: ['product'], enumKey: 'target_gender' },
  { key: 'target_audience', header: 'target_audience', coerce: 'csv', rowTypes: ['product'] },
]

// The product form's detail fields (product-extra-fields.ts) join the template automatically, so a
// field added to the editor is importable and syncable without being listed here too.
const EXTRA_COERCE: Record<ExtraField['type'], Coercer> = {
  text: 'text',
  textarea: 'text',
  url: 'text',
  select: 'text',
  month: 'text',
  int: 'int',
  numeric: 'number',
  bool: 'bool',
  list: 'csv',
}
const EXTRA_SHEET: Record<ExtraGroup, SheetName> = {
  overview: 'Product · Details',
  commercial: 'Product · Details',
  usage: 'Product · Details',
  internal: 'Product · Details',
  legal: 'Product · Compliance',
  shipping: 'Product · Shipping',
  digital: 'Product · Digital',
  subscription: 'Product · Digital',
  seo: 'Product · SEO & Audience',
}
export const extraEnumKey = (key: string) => `extra_${key}`
const known = new Set(PRODUCT_COLUMNS.map(c => c.key))
for (const f of EXTRA_FIELDS) {
  if (known.has(f.key)) continue
  PRODUCT_COLUMNS.push({
    key: f.key,
    header: f.key,
    coerce: EXTRA_COERCE[f.type],
    rowTypes: ['product'],
    sheet: EXTRA_SHEET[f.group],
    help:
      [f.label, f.type === 'month' ? 'YYYY-MM' : f.type === 'list' ? 'comma separated' : f.type === 'url' ? 'https://…' : '', f.hint]
        .filter(Boolean)
        .join(' — '),
    ...(f.type === 'select' && f.options ? { enumKey: extraEnumKey(f.key) } : {}),
  })
}

// Variant columns — the product_variants INSERT list in the publish path.
export const VARIANT_COLUMNS: ImportColumn[] = [
  { key: 'sku', header: 'variant.sku', coerce: 'text', rowTypes: ['variant'], required: true },
  { key: 'variant_name', header: 'variant.variant_name', coerce: 'text', rowTypes: ['variant'], required: true },
  {
    key: 'image_urls',
    header: 'variant.image_urls',
    coerce: 'text',
    rowTypes: ['variant'],
    help: 'Pipe-delimited image URLs for this variant: a.jpg|b.jpg — matches the product-edit variant images',
  },
  { key: 'price', header: 'variant.price', coerce: 'number', rowTypes: ['variant'] },
  { key: 'mrp', header: 'variant.mrp', coerce: 'number', rowTypes: ['variant'] },
  { key: 'price_ex_gst', header: 'variant.price_ex_gst', coerce: 'number', rowTypes: ['variant'] },
  { key: 'mrp_ex_gst', header: 'variant.mrp_ex_gst', coerce: 'number', rowTypes: ['variant'] },
  { key: 'inventory_quantity', header: 'variant.inventory_quantity', coerce: 'number', rowTypes: ['variant'] },
  {
    key: 'stock_status',
    header: 'variant.stock_status',
    coerce: 'text',
    rowTypes: ['variant'],
    enumKey: 'stock_status',
  },
  { key: 'mpn', header: 'variant.mpn', coerce: 'text', rowTypes: ['variant'] },
  { key: 'gtin', header: 'variant.gtin', coerce: 'text', rowTypes: ['variant'] },
  { key: 'asin', header: 'variant.asin', coerce: 'text', rowTypes: ['variant'] },
  { key: 'isbn', header: 'variant.isbn', coerce: 'text', rowTypes: ['variant'] },
  { key: 'unit', header: 'variant.unit', coerce: 'text', rowTypes: ['variant'], enumKey: 'unit' },
  { key: 'numeric_value', header: 'variant.numeric_value', coerce: 'number', rowTypes: ['variant'] },
  { key: 'weight_grams', header: 'variant.weight_grams', coerce: 'int', rowTypes: ['variant'] },
  {
    key: 'package_type',
    header: 'variant.package_type',
    coerce: 'text',
    rowTypes: ['variant'],
    enumKey: 'package_type',
  },
  { key: 'length_cm', header: 'variant.length_cm', coerce: 'number', rowTypes: ['variant'] },
  { key: 'breadth_cm', header: 'variant.breadth_cm', coerce: 'number', rowTypes: ['variant'] },
  { key: 'height_cm', header: 'variant.height_cm', coerce: 'number', rowTypes: ['variant'] },
  { key: 'cost_price', header: 'variant.cost_price', coerce: 'number', rowTypes: ['variant'] },
  { key: 'made_by_us', header: 'variant.made_by_us', coerce: 'bool', rowTypes: ['variant'], help: 'Only for this variant; true on the product covers them all' },
  {
    key: 'subscription_price',
    header: 'variant.subscription_price',
    coerce: 'number',
    rowTypes: ['variant'],
    help: 'Ignored when the variant has sub-variants',
  },
  ...intervalPriceColumns('variant.', ['variant'], 'Ignored when the variant has sub-variants'),
  { key: 'extra_delivery_days', header: 'variant.extra_delivery_days', coerce: 'int', rowTypes: ['variant'], help: 'Days added to delivery for this variant (0-365)' },
  { key: 'extra_delivery_charge', header: 'variant.extra_delivery_charge', coerce: 'number', rowTypes: ['variant'], help: 'Extra delivery charge, once per order line' },
  {
    key: 'sub_variant_type_on',
    header: 'variant.sub_variant_type_on',
    coerce: 'bool',
    rowTypes: ['variant'],
    help: 'true when this variant has sub-variant rows',
  },
]

// Sub-variant columns — the product_sub_variants INSERT list in the publish path.
export const SUB_VARIANT_COLUMNS: ImportColumn[] = [
  { key: 'sku', header: 'sub_variant.sku', coerce: 'text', rowTypes: ['sub_variant'] },
  {
    key: 'sub_variant_name',
    header: 'sub_variant.sub_variant_name',
    coerce: 'text',
    rowTypes: ['sub_variant'],
    required: true,
  },
  { key: 'price', header: 'sub_variant.price', coerce: 'number', rowTypes: ['sub_variant'] },
  { key: 'mrp', header: 'sub_variant.mrp', coerce: 'number', rowTypes: ['sub_variant'] },
  { key: 'price_ex_gst', header: 'sub_variant.price_ex_gst', coerce: 'number', rowTypes: ['sub_variant'] },
  { key: 'mrp_ex_gst', header: 'sub_variant.mrp_ex_gst', coerce: 'number', rowTypes: ['sub_variant'] },
  { key: 'subscription_price', header: 'sub_variant.subscription_price', coerce: 'number', rowTypes: ['sub_variant'] },
  ...intervalPriceColumns('sub_variant.', ['sub_variant']),
  { key: 'made_by_us', header: 'sub_variant.made_by_us', coerce: 'bool', rowTypes: ['sub_variant'], help: 'Only for this sub-variant; true on the product or variant covers it' },
  {
    key: 'stock_status',
    header: 'sub_variant.stock_status',
    coerce: 'text',
    rowTypes: ['sub_variant'],
    enumKey: 'stock_status',
  },
  { key: 'extra_delivery_days', header: 'sub_variant.extra_delivery_days', coerce: 'int', rowTypes: ['sub_variant'], help: 'Blank uses the variant\'s' },
  { key: 'extra_delivery_charge', header: 'sub_variant.extra_delivery_charge', coerce: 'number', rowTypes: ['sub_variant'], help: 'Blank uses the variant\'s' },
]

/** A column's note for a store outside India: tax where it says GST. Headers stay, so either sheet imports anywhere. */
export const helpAbroad = (help: string): string => help.replace(/\bincl\. GST\b/g, 'incl. tax').replace(/\bex GST\b/g, 'before tax')

// Every column, in template order. Header labels are unique across the whole set,
// so a parsed row maps unambiguously back to (section, key).
export const ALL_COLUMNS: ImportColumn[] = [
  ...STRUCTURE_COLUMNS,
  ...PRODUCT_COLUMNS,
  ...VARIANT_COLUMNS,
  ...SUB_VARIANT_COLUMNS,
]

export const HEADER_ROW: string[] = ALL_COLUMNS.map(c => c.header)

export function columnByHeader(header: string): ImportColumn | undefined {
  return ALL_COLUMNS.find(c => c.header === header)
}

// ── Multi-sheet layout ────────────────────────────────────────────────────────
// The template is a workbook of several sheets instead of one flat grid. Core sheets hold each
// level's identity + pricing; attribute sheets segregate the many optional PRODUCT fields, keyed
// back by `sku`. Variant/sub-variant stay on their own single sheets (their column counts are small).

// Product-attribute sheet membership by column key. Anything not listed stays on the Products sheet.
const PRODUCT_ATTR_SHEET: Record<string, SheetName> = {}
const assign = (sheet: SheetName, keys: string[]) =>
  keys.forEach(k => {
    PRODUCT_ATTR_SHEET[k] = sheet
  })

// Physical / shipping: dimensions, weights, handling, delivery, hazmat flags.
assign('Product · Shipping', [
  'weight',
  'dimensions',
  'weight_grams',
  'net_weight_grams',
  'volume_ml',
  'length_cm',
  'breadth_cm',
  'height_cm',
  'package_type',
  'volumetric_weight_grams',
  'extra_delivery_days',
  'handling_days',
  'shipping_class',
  'is_oversized',
  'fragile',
  'hazardous',
  'flammable',
  'perishable',
  'shelf_life_days',
])
// Compliance / regulatory / warranty / condition.
assign('Product · Compliance', [
  'hsn_code',
  'country_of_origin',
  'serialized',
  'certifications',
  'compliance_standard',
  'safety_rating',
  'warranty_months',
  'warranty_type',
  'condition',
  'grade',
  'tax_class',
  'inclusive_tax',
])
// Digital / subscription / bundle.
assign('Product · Digital', [
  'is_digital',
  'download_url',
  'license_type',
  'file_format',
  'platform_compatibility',
  'is_subscription',
  'subscription_interval',
  'subscription_intervals',
  'subscription_price',
  ...SUBSCRIPTION_INTERVALS.map(subscriptionPriceKey),
  'subscription_total_cycles',
  'subscription_min_cycles',
  'is_bundle',
])
// SEO + audience targeting.
assign('Product · SEO & Audience', [
  'meta_title',
  'meta_description',
  'meta_keywords',
  'is_searchable',
  'age_min',
  'age_max',
  'target_gender',
  'target_audience',
])

// The worksheet a column belongs on. Explicit `col.sheet` wins; else by level, with product
// attributes routed to their attribute sheet.
export function sheetFor(col: ImportColumn): SheetName {
  if (col.sheet) return col.sheet
  if (col.rowTypes.includes('sub_variant') && !col.rowTypes.includes('product')) return 'Sub-variants'
  if (col.rowTypes.includes('variant') && !col.rowTypes.includes('product')) return 'Variants'
  return PRODUCT_ATTR_SHEET[col.key] ?? 'Products'
}

// Sheets in workbook order (after the README sheet, which the template builder adds first).
export const SHEET_ORDER: SheetName[] = [
  'Products',
  'Product · Details',
  'Product · Shipping',
  'Product · Compliance',
  'Product · Digital',
  'Product · SEO & Audience',
  'Variants',
  'Sub-variants',
]

// The key column(s) that link an attribute/child sheet back to its parent, prepended to that
// sheet so a row can be matched on sync. Products/attribute sheets key on `sku`; Variants add
// `parent_sku`; Sub-variants add `parent_sku` + `variant_sku`.
export function keyColumnsFor(sheet: SheetName): { header: string; help: string }[] {
  if (sheet === 'Variants')
    return [{ header: 'parent_sku', help: 'Product SKU this variant belongs to (from the Products sheet)' }]
  if (sheet === 'Sub-variants')
    return [
      { header: 'parent_sku', help: 'Product SKU (from the Products sheet)' },
      { header: 'variant_sku', help: 'Variant SKU (from the Variants sheet)' },
    ]
  if (sheet === 'Products') return [] // sku is already a Products column
  // attribute sheets key on the product sku
  return [{ header: 'sku', help: 'Product SKU this row extends (from the Products sheet)' }]
}

// Columns for one sheet, in catalog order. Products excludes attribute-sheet columns. The
// structural link columns (row_type / parent_sku / variant_sku) never appear here: a sheet's
// identity is its tab, and the links are the key columns keyColumnsFor() prepends.
export function columnsForSheet(sheet: SheetName): ImportColumn[] {
  return ALL_COLUMNS.filter(c => !LINK_KEYS.has(c.key) && sheetFor(c) === sheet)
}
const LINK_KEYS = new Set(['row_type', 'parent_sku', 'variant_sku'])

export const CORE_SHEETS: readonly SheetName[] = ['Products', 'Variants', 'Sub-variants']
export const ATTRIBUTE_SHEETS: readonly SheetName[] = SHEET_ORDER.filter(s => !CORE_SHEETS.includes(s))

// The worked example the template ships on every sheet. Uploading the template with it left in
// must not create a demo product, so the parser drops rows that are exactly this example.
export const TEMPLATE_EXAMPLE = { sku: 'TSHIRT-001', name: 'Cotton T-Shirt' } as const
