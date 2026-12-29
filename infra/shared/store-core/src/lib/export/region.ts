import { DEFAULT_CURRENCY, currencySymbol } from '@jeffi/i18n'
import { postcodeLabel } from '@/lib/shared/address-formats'
import type { StoreRegion } from '@/lib/region/store-region'
import { salesChannels } from '@/lib/marketplace/channels'
import type { ExportSection } from './define'
import { DEFAULT_CELLS, type CellFormat } from './format'
import type { ExportColumn, ExportFilter, ExportFilterOption } from './types'

// An export for a store outside India: the columns only an Indian business keeps (the GST rate and its split, HSN
// and SAC codes, the taxable value, the e-invoice IRN, UPI and IFSC, the marketplaces) are left out, and Indian words in the
// rest become the store's own. Every GST rate is 0 there, so a price written "ex-GST" is simply the price. A store that
// charges its own tax keeps the taxable value, as the net amount its papers print. An Indian store's export keeps every
// column and label.

// The postcode's name opening a label, and inside one.
const POSTCODE: Record<ReturnType<typeof postcodeLabel>, [string, string]> = {
  zip: ['ZIP code', 'ZIP code'],
  postal: ['Postal code', 'postal code'],
  postcode: ['Postcode', 'postcode'],
  eircode: ['Eircode', 'Eircode'],
}

const QUALIFIER = String.raw`\s*\(?\b(?:ex|excl\.?|excluding|incl\.?|including)[- ]GST\b\)?`
const INDIAN = /\b(?:[CSI]?GST|HSN|SAC|Taxable|IRN|E-way|COD|UPI|IFSC|Razorpay|Delhivery|Marketplace|Amazon)\b/i
const TAXABLE = /\bTaxable(?: value| amount)?\b/gi
// What the store charged in a period: abroad its own tax.
const COLLECTED = /\bGST collected\b/gi
const INDIA_SIGN = currencySymbol(DEFAULT_CURRENCY)

const qualified = (label: string) => new RegExp(QUALIFIER, 'i').test(label)
const unqualified = (label: string) => label.replace(new RegExp(QUALIFIER, 'gi'), '')

/** The store's money and clock for the cells of its export; India's while no region is known. */
export const cellsOf = (region?: StoreRegion): CellFormat => (region ? { currency: region.currency, timeZone: region.timeZone } : DEFAULT_CELLS)

/** "Berlin time" for Europe/Berlin. */
export const zoneWords = (timeZone: string) => `${(timeZone.split('/').pop() || timeZone).replace(/_/g, ' ')} time`

// A parcel on its way back, as its own timeline says it: RTO is the Indian couriers' word.
const WAY_BACK: Record<string, string> = {
  'RTO initiated': 'Return initiated',
  'RTO in transit': 'Returning to origin',
  'RTO out for return': 'Out for return',
  'RTO delivered': 'Returned to origin',
}

// A word opening a label keeps its capital ("Tracking number"), inside one it doesn't ("Pickup tracking number").
function swap(label: string, re: RegExp, opening: string, inner = opening.toLowerCase()): string {
  return label.replace(re, (_m: string, at: number) => (at === 0 ? opening : inner))
}

/** Whether a store abroad has its own tax inside its prices. */
export const pricesHoldTax = (region?: Pick<StoreRegion, 'taxRegime' | 'pricesIncludeTax'>): boolean =>
  region?.taxRegime === 'simple' && region.pricesIncludeTax !== false

// The valuation takes the selling price less GST, abroad less the store's own tax: without its "ex-GST" it would pass for a cost.
const STOCK_AT_PRICE = 'Stock value (ex-GST)'

/** A column, section or summary label in the store's words; a filter's hint too, which has its label in lower case ("Any pincode"). */
export function regionLabel(label: string, region: StoreRegion): string {
  if (region.isIndia) return label
  if (WAY_BACK[label]) return WAY_BACK[label]
  if (label === STOCK_AT_PRICE) return `Stock value at price${pricesHoldTax(region) ? ' (excl. tax)' : ''}`
  let out = unqualified(label).split(INDIA_SIGN).join(currencySymbol(region.currency))
  out = swap(out, /\bGSTIN\b/gi, 'Tax ID', 'tax ID')
  out = swap(out, /\bMRP\b/gi, 'List price')
  out = swap(out, TAXABLE, 'Net amount')
  out = swap(out, COLLECTED, 'Tax collected')
  out = swap(out, /\bAWB numbers\b/gi, 'Tracking numbers')
  out = swap(out, /\bAWB(?: no\.| number| \/ tracking no\.)?(?!\w)/gi, 'Tracking number')
  out = swap(out, /\b[Pp]in ?code\b|\bPIN(?: code)?\b/g, ...POSTCODE[postcodeLabel(region.country)])
  return out.replace(/\bIST\b/g, zoneWords(region.timeZone))
}

/** True for a label that only an Indian store needs: its taxes, its ways to pay, the marketplaces it sells on. */
export const indianLabel = (label: string, region?: Pick<StoreRegion, 'taxRegime'>) =>
  INDIAN.test(region?.taxRegime === 'simple' ? unqualified(label).replace(TAXABLE, '').replace(COLLECTED, '') : unqualified(label))

// Read in the payment and channel filters only: a brand or a tag may well be called "Amazon".
const TRADE_FILTERS = new Set(['payment_mode', 'payment_status', 'payment_type', 'methods', 'source', 'sources', 'channels', 'marketplaces'])
const INDIAN_CHOICES = new Set([
  'cod', 'cod_pending', 'cod_collected', 'upi', 'upi_qr', 'razorpay',
  ...salesChannels().filter(c => c.countries === 'IN').map(c => c.id),
  'marketplace',
])

// A parcel's way back to the store, which the Indian courier integration reports, and abroad only Ship24.
export const isReturnLeg = (value: string) => value.startsWith('rto_')

/** A store's region with whether it hears of parcels on their way back (abroad: Ship24 connected). */
export type ReturnsRegion = StoreRegion & { returnLegs?: boolean }

/** A filter's choices without the payments, marketplaces and courier statuses a store abroad never has (the way-back
 *  statuses stay when the store hears of them). */
export const choicesAbroad = <O extends ExportFilterOption>(filter: string, options: O[], returnLegs = false): O[] =>
  options.filter(o => (returnLegs || !isReturnLeg(o.value)) && !(TRADE_FILTERS.has(filter) && INDIAN_CHOICES.has(o.value)))

/**
 * The columns a store abroad exports: Indian tax columns dropped, the rest relabelled. A column written as the
 * "ex-GST" twin of another ("Price (ex-GST)" beside "Price") goes too, so no two columns share a label.
 */
export function regionColumns<C extends Pick<ExportColumn, 'label'>>(cols: C[], region: StoreRegion): C[] {
  if (region.isIndia) return cols
  const kept = cols.filter(c => !indianLabel(c.label, region)).map(c => ({ col: { ...c, label: regionLabel(c.label, region) }, twin: qualified(c.label) }))
  const owner = new Map<string, (typeof kept)[number]>()
  for (const k of kept) {
    const prev = owner.get(k.col.label)
    if (!prev || (prev.twin && !k.twin)) owner.set(k.col.label, k)
  }
  return kept.filter(k => owner.get(k.col.label) === k).map(k => k.col)
}

export function regionFilters(filters: ExportFilter[], region: ReturnsRegion): ExportFilter[] {
  if (region.isIndia) return filters
  return filters.map(f => {
    const options = f.options && choicesAbroad(f.key, f.options, !!region.returnLegs).map(o => ({ ...o, label: regionLabel(o.label, region) }))
    return {
      ...f,
      label: regionLabel(f.label, region),
      help: f.help && regionLabel(f.help, region).replace(/\bGST\b/g, 'tax'),
      options,
      ...(Array.isArray(f.default) ? { default: f.default.filter(v => options?.some(o => o.value === v)) } : {}),
    }
  })
}

/** A section's title, own columns and key figures in the store's words. */
export function regionSection(s: ExportSection, region: StoreRegion): ExportSection {
  if (region.isIndia) return s
  return {
    ...s,
    title: s.title && regionLabel(s.title, region),
    columns: s.columns && regionColumns(s.columns, region),
    summary: s.summary?.filter(m => !indianLabel(m.label, region)).map(m => ({ ...m, label: regionLabel(m.label, region) })),
  }
}
