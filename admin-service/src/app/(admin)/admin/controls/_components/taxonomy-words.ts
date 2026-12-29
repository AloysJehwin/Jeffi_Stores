import { taxonomyOp, type TaxonomyOpDef, type TaxonomyTarget } from './taxonomy-operations'

type T = (key: string, values?: Record<string, string | number>) => string

// i18n-keys: admin.core.controls.options.set_tax_class.*
// i18n-keys: admin.core.controls.options.set_shipping_class.*
// i18n-keys: admin.core.controls.options.set_warranty_type.*
// i18n-keys: admin.core.controls.taxonomy.layout.*
/** A choice of a category or brand list operation in words. */
export function taxonomyOptionLabel(t: T, def: TaxonomyOpDef, option: string): string {
  switch (def.column) {
    case 'default_gst_rate':
      return `${option}%`
    case 'default_tax_class':
      return t(`controls.options.set_tax_class.${option}`)
    case 'default_shipping_class':
      return option === 'cold_chain' ? t('controls.taxonomy.coldChain') : t(`controls.options.set_shipping_class.${option}`)
    case 'default_warranty_type':
      return t(`controls.options.set_warranty_type.${option}`)
    case 'listing_layout':
      return t(`controls.taxonomy.layout.${option}`)
    default:
      return option
  }
}

/** The value of a category or brand change in words, as History shows it. */
export function taxonomyValueWords(t: T, tc: T, target: TaxonomyTarget, operation: string, value: unknown): string | null {
  const def = taxonomyOp(target, operation)
  if (!def) return null
  if (def.input === 'policy') {
    const v = (value && typeof value === 'object' ? value : {}) as { allowed?: string; days?: string | number }
    if (v.allowed === 'true') return t('controls.taxonomy.allowedDays', { days: Number(v.days) || 0 })
    if (v.allowed === 'false') return t('controls.taxonomy.notAllowed')
    return v.allowed === 'inherit' ? t('controls.taxonomy.storeDefault') : null
  }
  const s = value == null ? '' : String(value)
  if (s === '') return def.clearable ? t('controls.history.cleared') : null
  if (def.input === 'switch') {
    if (operation === 'set_active') return tc(s === 'true' ? 'status.active' : 'status.inactive')
    return t(s === 'true' ? 'controls.taxonomy.yes' : 'controls.taxonomy.no')
  }
  if (def.input === 'tristate') return s === 'inherit' ? t('controls.taxonomy.storeDefault') : t(s === 'true' ? 'controls.options.set_cod_allowed.true' : 'controls.options.set_cod_allowed.false')
  if (def.input === 'select') return def.options?.includes(s) ? taxonomyOptionLabel(t, def, s) : s
  return s
}
