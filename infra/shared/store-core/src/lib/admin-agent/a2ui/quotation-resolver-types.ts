// Data shape of the quotation_resolver block, shared by the component and the A2UI builders.

/** factor = pieces per unit (count only); [] = sold in plain pieces. */
export interface SellUnitOption {
  unit: string
  label: string
  factor: number
  dimension: string
  minQty: number
  maxQty: number | null
  qtyStep: number
  isDefault: boolean
}

export interface ResolverSubVariant {
  id: string
  name: string
  sku: string | null
  price: number
  units?: SellUnitOption[]
}
export interface ResolverVariant {
  id: string
  name: string
  sku: string | null
  price: number
  subVariants?: ResolverSubVariant[]
  units?: SellUnitOption[]
}
export interface ResolverCandidate {
  productId: string
  name: string
  sku: string | null
  price: number
  sim?: number
  score?: number
  imageUrl?: string | null
  variants?: ResolverVariant[]
  units?: SellUnitOption[]
}
export interface ResolverLine {
  requestedText: string
  qty: number
  requestedUnit?: string | null
  status: 'matched' | 'ambiguous' | 'unmatched'
  candidates: ResolverCandidate[]
}
export interface QuotationResolverBlock {
  type: 'quotation_resolver'
  lines: ResolverLine[]
  counts: { matched: number; ambiguous: number; unmatched: number }
}
