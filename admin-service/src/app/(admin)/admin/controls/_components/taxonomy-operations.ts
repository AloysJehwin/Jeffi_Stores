// The bulk changes Controls makes to categories and brands. Client-safe: the page and the API read the same list
// and the same value rules.
import { ENUMS } from '@/lib/import/enums'
import { ALLOWED_GST_RATES } from '@/lib/catalog/gst-rates'

export type TaxonomyTarget = 'categories' | 'brands'
export type TaxonomyInput = 'switch' | 'whole' | 'select' | 'tristate' | 'code' | 'country' | 'policy'

export interface TaxonomyOpDef {
  key: string
  targets: readonly TaxonomyTarget[]
  /** The column it writes; set_returns and set_replacement write the *_allowed / *_window_days pair. */
  column: string
  input: TaxonomyInput
  min?: number
  max?: number
  /** An empty value clears it: the parent category's or the store's value applies again. */
  clearable?: true
  options?: readonly string[]
  indiaOnly?: true
}

const BOTH = ['categories', 'brands'] as const
const CATS = ['categories'] as const
const BRANDS = ['brands'] as const

export const TAXONOMY_OPS: readonly TaxonomyOpDef[] = [
  { key: 'set_active', targets: BOTH, column: 'is_active', input: 'switch' },
  { key: 'set_featured', targets: BOTH, column: 'is_featured', input: 'switch' },
  { key: 'set_seo_noindex', targets: BOTH, column: 'seo_noindex', input: 'switch' },
  { key: 'set_display_order', targets: BOTH, column: 'display_order', input: 'whole', min: 0, max: 100000 },
  { key: 'set_returns', targets: BOTH, column: 'return_allowed', input: 'policy' },
  { key: 'set_replacement', targets: BOTH, column: 'replacement_allowed', input: 'policy' },
  { key: 'set_show_in_nav', targets: CATS, column: 'show_in_nav', input: 'switch' },
  { key: 'set_listing_layout', targets: CATS, column: 'listing_layout', input: 'select', options: ['grid', 'table'] },
  { key: 'set_default_tax_class', targets: CATS, column: 'default_tax_class', input: 'select', options: ENUMS.tax_class, clearable: true },
  { key: 'set_default_shipping_class', targets: CATS, column: 'default_shipping_class', input: 'select', options: ENUMS.shipping_class, clearable: true },
  { key: 'set_default_handling_days', targets: CATS, column: 'default_handling_days', input: 'whole', min: 0, max: 60, clearable: true },
  {
    key: 'set_default_gst_rate',
    targets: CATS,
    column: 'default_gst_rate',
    input: 'select',
    options: ALLOWED_GST_RATES.map(String),
    clearable: true,
    indiaOnly: true,
  },
  { key: 'set_default_hsn_code', targets: CATS, column: 'default_hsn_code', input: 'code', clearable: true, indiaOnly: true },
  { key: 'set_cod_allowed', targets: CATS, column: 'cod_allowed', input: 'tristate', indiaOnly: true },
  { key: 'set_country_of_origin', targets: BRANDS, column: 'country_of_origin', input: 'country', clearable: true },
  { key: 'set_default_warranty_months', targets: BRANDS, column: 'default_warranty_months', input: 'whole', min: 0, max: 600, clearable: true },
  {
    key: 'set_default_warranty_type',
    targets: BRANDS,
    column: 'default_warranty_type',
    input: 'select',
    options: ENUMS.warranty_type.filter(Boolean),
    clearable: true,
  },
  { key: 'set_default_lead_time_days', targets: BRANDS, column: 'default_lead_time_days', input: 'whole', min: 0, max: 365, clearable: true },
]

export function taxonomyOp(target: TaxonomyTarget, key: string): TaxonomyOpDef | undefined {
  return TAXONOMY_OPS.find(o => o.key === key && o.targets.includes(target))
}

export function taxonomyOpsFor(target: TaxonomyTarget, india: boolean): TaxonomyOpDef[] {
  return TAXONOMY_OPS.filter(o => o.targets.includes(target) && (india || !o.indiaOnly))
}

export type PolicyValue = { allowed?: string; days?: string | number }

// Brands always carry a policy; a category may leave it to the store ('inherit').
function policyColumns(def: TaxonomyOpDef, target: TaxonomyTarget, raw: unknown): Record<string, unknown> | null {
  const v = (raw && typeof raw === 'object' ? raw : {}) as PolicyValue
  const kind = def.column === 'return_allowed' ? 'return' : 'replacement'
  const allowed = String(v.allowed ?? '')
  if (allowed === 'inherit') return target === 'categories' ? { [`${kind}_allowed`]: null, [`${kind}_window_days`]: null } : null
  if (allowed === 'false') return { [`${kind}_allowed`]: false }
  if (allowed !== 'true') return null
  const days = Number(v.days)
  return Number.isInteger(days) && days >= 1 && days <= 365 ? { [`${kind}_allowed`]: true, [`${kind}_window_days`]: days } : null
}

/** The columns a value writes, or null when the operation doesn't take it. */
export function taxonomyColumns(def: TaxonomyOpDef, target: TaxonomyTarget, raw: unknown): Record<string, unknown> | null {
  if (def.input === 'policy') return policyColumns(def, target, raw)
  const s = typeof raw === 'string' ? raw.trim() : typeof raw === 'number' || typeof raw === 'boolean' ? String(raw) : ''
  const one = (v: unknown) => ({ [def.column]: v })
  if (def.clearable && s === '') return one(null)
  switch (def.input) {
    case 'switch':
      return s === 'true' || s === 'false' ? one(s === 'true') : null
    case 'tristate':
      return s === 'true' || s === 'false' ? one(s === 'true') : s === 'inherit' ? one(null) : null
    case 'whole': {
      const n = Number(s)
      return s !== '' && Number.isInteger(n) && n >= (def.min ?? 0) && n <= (def.max ?? Number.MAX_SAFE_INTEGER) ? one(n) : null
    }
    case 'select':
      return def.options?.includes(s) ? one(def.column === 'default_gst_rate' ? Number(s) : s) : null
    case 'code':
      return /^\d{2,8}$/.test(s) ? one(s) : null
    case 'country':
      return /^[a-z]{2}$/i.test(s) ? one(s.toUpperCase()) : null
  }
}
