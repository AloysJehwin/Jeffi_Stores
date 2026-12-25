import { DEFAULT_CURRENCY, currencySymbol } from '@jeffi/i18n'
import { MONEY_UNIT, type FilterField } from '@jeffi/list-filters/client'
import type { StoreRegion } from '@/lib/region/store-region'
import { choicesAbroad, indianLabel, regionLabel, type ReturnsRegion } from '@/lib/export/region'

// A list's filters in the store's money and words (client-safe). A range over money carries MONEY_UNIT and shows the
// store's currency sign. Outside India the Indian filters (GST rate, HSN code, IGST, the marketplaces), the ways to pay
// only India has and the rupee-sized choices go, and the rest read as an export abroad does (Tax ID, List price, the
// country's postcode word).

export { MONEY_UNIT }

const INDIA_SIGN = currencySymbol(DEFAULT_CURRENCY)

/** A search box's hint in the store's words ("Name, tax ID, contact..."). */
export const regionPlaceholder = (text: string, region?: StoreRegion) =>
  !region || region.isIndia ? text : regionLabel(text, region).replace(/\bGST\b/g, 'tax ID')

/** Fields whose ranges are store prices written with the rupee sign (the product list's), as money fields. */
export const priceUnits = <F extends FilterField>(fields: F[]): F[] => fields.map(f => (f.unit === INDIA_SIGN ? { ...f, unit: MONEY_UNIT } : f))

export function regionFields<F extends FilterField>(fields: F[], region?: ReturnsRegion): F[] {
  const sign = currencySymbol(region?.currency ?? DEFAULT_CURRENCY)
  const signed = (f: F): F => (f.unit === MONEY_UNIT ? { ...f, unit: sign } : f)
  if (!region || region.isIndia) return fields.some(f => f.unit === MONEY_UNIT) ? fields.map(signed) : fields
  return fields
    .filter(f => !indianLabel(f.label, region) && f.section !== 'Marketplace' && (region.returnLegs || f.name !== 'rto'))
    .map(f =>
      signed({
        ...f,
        label: regionLabel(f.label, region),
        placeholder: f.placeholder && regionPlaceholder(f.placeholder, region),
        options: f.options && choicesAbroad(String(f.name), f.options, !!region.returnLegs).filter(o => !o.label.includes(INDIA_SIGN)).map(o => ({ ...o, label: regionLabel(o.label, region) })),
      })
    )
}
