// The channel product standard: one canonical family per product, converted to each marketplace.
// infra/docs/plans/CHANNEL_PRODUCT_STANDARD.md

export type StandardChannel = 'amazon' | 'flipkart' | 'myntra' | 'ajio'
export const STANDARD_CHANNELS: readonly StandardChannel[] = ['amazon', 'flipkart', 'myntra', 'ajio']
export const isStandardChannel = (c: unknown): c is StandardChannel => typeof c === 'string' && (STANDARD_CHANNELS as readonly string[]).includes(c)

export const AXIS_KINDS = [
  'size', 'colour', 'length', 'diameter', 'width', 'thickness', 'pack', 'capacity', 'volume', 'weight',
  'model', 'style', 'configuration', 'material', 'finish', 'grade', 'thread', 'pattern', 'voltage', 'power', 'other',
] as const
export type AxisKind = (typeof AXIS_KINDS)[number]

export interface Axis {
  level: 1 | 2
  /** The store's own label ("Cable OD"). */
  label: string
  kind: AxisKind
  /** No kind was set on the product: read from the label. */
  inferred: boolean
}

export interface StandardImage {
  url: string
  width: number | null
  height: number | null
}

export interface Party {
  name: string | null
  address: string | null
}

export type UnitLevel = 'product' | 'variant' | 'sub_variant'

export interface CanonicalUnit {
  key: string
  level: UnitLevel
  productId: string
  variantId: string | null
  subVariantId: string | null
  sku: string | null
  /** Axis values in axis order. */
  values: string[]
  price: number | null
  mrp: number | null
  gtin: string | null
  /** The row the barcode was read from: the unit's own, or its parent when the unit is the only child. */
  gtinLevel: UnitLevel | null
  mpn: string | null
  asin: string | null
  asinMatch: string | null
  weightGrams: number | null
  lengthCm: number | null
  breadthCm: number | null
  heightCm: number | null
  /** Still the 500 g / 10 cm default every new row gets. */
  placeholderParcel: boolean
  quantity: number | null
  stockStatus: string | null
  active: boolean
  /** Unit-level attribute values (variant attributes, then the sub-variant's). */
  attributes: Record<string, string>
  /** The unit's own images (sub-variant, then variant scope). */
  images: StandardImage[]
}

export type ProductKind =
  | 'hand_tool' | 'power_tool' | 'fastener' | 'measuring_tool' | 'valve_fitting' | 'electrical' | 'bearing_belt'
  | 'apparel' | 'footwear' | 'general'

export interface CanonicalFamily {
  productId: string
  sku: string
  name: string
  slug: string | null
  brandId: string | null
  brand: string | null
  categoryId: string | null
  /** Root first. */
  categoryPath: string[]
  /** The category and its ancestors, nearest first. */
  categoryIds: string[]
  description: string | null
  shortDescription: string | null
  highlights: string[]
  keywords: string[]
  hsn: string | null
  gstRate: number | null
  countryOfOrigin: string | null
  manufacturer: Party
  packer: Party
  importer: Party
  consumerCare: string | null
  netQuantity: number | null
  netQuantityUnit: string | null
  itemWeightKg: number | null
  /** Free-text item dimensions ("150 x 20 mm"). */
  dimensions: string | null
  partNumber: string | null
  modelNumber: string | null
  warrantyMonths: number | null
  warrantyType: string | null
  safetyWarnings: string | null
  /** Stock is tracked: send the count, not a fixed in-stock quantity. */
  inventorySync: boolean
  condition: string
  isDigital: boolean
  active: boolean
  /** Canonical attribute values at family level (registry keys). */
  attributes: Record<string, string>
  /** Where a family value came from when it isn't the product's own field. */
  sources: Record<string, 'brand' | 'specs' | 'category'>
  axes: Axis[]
  images: StandardImage[]
  units: CanonicalUnit[]
  /** The product's specifications as written (name -> value), for field maps. */
  specs: Record<string, string>
  /** Barcodes on a product or variant with several children: they name no unit, so they are never sent. */
  strayGtins: Array<{ level: 'product' | 'variant'; id: string; gtin: string; children: number }>
}

export type FamilyMode = 'family' | 'split' | 'standalone' | 'exclude'
export type OverflowMode = 'merge' | 'split' | 'standalone'

export interface RuleSettings {
  overflow?: OverflowMode
  /** Axis kind -> channel axis attribute, over the built-in map. */
  axisMap?: Partial<Record<AxisKind, string>>
  /** Product kind for the category, over the one read from its name. */
  kind?: ProductKind
  /** Attribute values the whole category shares. */
  defaults?: Record<string, string>
  title?: string
  images?: 'unit_first' | 'family'
  gtin?: 'block' | 'exempt_brands'
  placeholderParcel?: 'block' | 'warn'
  /** Channel-only fields, by the channel's own field name. */
  fields?: Record<string, string>
}

export interface ConversionRule {
  id: string
  channel: StandardChannel
  scope: 'channel' | 'category' | 'product'
  categoryId: string | null
  productId: string | null
  mode: FamilyMode | null
  channelCategory: string | null
  settings: RuleSettings
  updatedBy: string | null
  updatedAt: string | null
}

/** The rule that applies to one product after channel -> category -> product. */
export interface ResolvedRule {
  mode: FamilyMode
  overflow: OverflowMode
  axisMap: Partial<Record<AxisKind, string>>
  kind: ProductKind | null
  defaults: Record<string, string>
  title: string
  images: 'unit_first' | 'family'
  gtin: 'block' | 'exempt_brands'
  placeholderParcel: 'block' | 'warn'
  channelCategory: string | null
  fields: Record<string, string>
  /** Which scope set each value, for the preview. */
  from: Partial<Record<'mode' | 'channelCategory', 'default' | 'channel' | 'category' | 'product'>>
}

export interface PlannedAxis {
  kind: AxisKind
  /** Channel attribute (Amazon theme part, Flipkart/Myntra column). */
  attr: string
  label: string
}

export interface PlannedUnit {
  unit: CanonicalUnit
  title: string
  /** Value per planned axis, same order. */
  values: string[]
}

export interface PlannedGroup {
  /** The family's code on the channel (Amazon parent SKU part, Flipkart style code, Myntra/AJIO style). */
  id: string
  /** Joins the groups one product became (Flipkart Group ID, Myntra colour group); null when it is one group. */
  linkId: string | null
  /** One unit listed on its own, with no variation. */
  standalone: boolean
  axes: PlannedAxis[]
  /** Values fixed for the whole group (a style's colour). */
  fixed: { kind: AxisKind; attr: string; value: string }[]
  units: PlannedUnit[]
}

export interface ChannelPlan {
  channel: StandardChannel
  mode: FamilyMode
  groups: PlannedGroup[]
  /** How axes were folded to fit, for the preview and as warnings. */
  notes: string[]
}

export type IssueSeverity = 'error' | 'warning'

/** Where the product form shows the field. */
export type FormPlace = 'basics' | 'pricing' | 'media' | 'details' | 'variants' | 'subvariants' | 'channels' | 'brand' | 'category'

export interface StandardIssue {
  channel: StandardChannel
  /** Missing for a family-wide issue. */
  unitKey?: string
  field: string
  code: string
  severity: IssueSeverity
  message: string
  place: FormPlace
}
