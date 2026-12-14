export type UnitLevel = 'product' | 'variant' | 'sub_variant'
export type GtinSource = 'amazon' | 'brand_sheet' | 'scan' | 'manual'
export type GtinConfidence = 'exact' | 'part_number' | 'reviewed'
export type CandidateReason = 'name_match' | 'sku_part' | 'conflict' | 'duplicate' | 'prefix'

/** A sellable unit: a simple product, a variant without sub-variants, or a sub-variant. */
export interface Unit {
  key: string
  level: UnitLevel
  unitId: string
  productId: string
  variantId: string | null
  subVariantId: string | null
  sku: string | null
  productName: string
  /** Variation values ("Red / XL"); empty for a simple product. */
  label: string
  brandId: string | null
  brand: string | null
  part: string | null
  gtin: string | null
  gtinSource: GtinSource | null
  asin: string | null
}

export interface UnitRef {
  level: UnitLevel
  unitId: string
  productId: string
}

/** One catalogue item as read from Amazon's search answer. */
export interface AmazonHit {
  asin: string
  title: string | null
  brand: string | null
  part: string | null
  model: string | null
  /** The first identifier of type EAN/UPC/GTIN with a valid check digit. */
  ean: string | null
  image: string | null
}

export interface CandidateInput {
  unit: UnitRef
  hit: AmazonHit
  reason: CandidateReason
  score: number
}

export interface Decision {
  outcome: 'safe' | 'review' | 'notFound' | 'skip'
  save: { asin?: string; asinMatch?: 'gtin' | 'part_number'; gtin?: string; confidence?: 'exact' | 'part_number' }
  candidates: CandidateInput[]
  /** An EAN under a prefix the brand has not decided on yet (nothing saved for the EAN). */
  prefix?: { prefix: string; ean: string; asin: string }
}

export interface BrandCounts {
  brand: string | null
  units: number
  safe: number
  review: number
  notFound: number
  errors: number
  prefixes: Record<string, number>
}
export type RunCounts = Record<string, BrandCounts>

export interface RunSample {
  outcome: 'safe' | 'review' | 'notFound' | 'error' | 'prefix'
  sku: string | null
  name: string
  brandId: string | null
  brand: string | null
  asin?: string | null
  ean?: string | null
  prefix?: string
  note?: string
}

export interface RunRow {
  id: string
  mode: 'dry_run' | 'apply'
  brandId: string | null
  productId: string | null
  status: 'queued' | 'running' | 'paused' | 'done' | 'failed'
  cursor: string | null
  total: number
  processed: number
  counts: RunCounts
  samples: RunSample[]
  error: string | null
  heartbeatAt: string | null
  createdAt: string
  finishedAt: string | null
}

export class BarcodeError extends Error {
  constructor(message: string, public status = 400) {
    super(message)
  }
}
