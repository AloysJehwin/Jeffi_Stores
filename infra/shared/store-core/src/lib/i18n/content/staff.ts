// Staff screens: store content laid over in the signed-in staff member's language, so an order or a stock list reads
// in the language they work in. Only read-only lists and details use it; edit forms keep the source text (the
// TranslationsPanel shows the translation next to it). The storefront's counterpart is contentLocaleForRequest.
import { getLocale } from 'next-intl/server'
import { isLocale, type Locale } from '@jeffi/i18n'
import { localizeRows, type LocalizeSpec } from './overlay'
import { getContentLocales } from './source'

/** A row naming a product by `product_id` and `product_name` (order lines, batches, stock movements). */
export const STAFF_PRODUCT_LINE: LocalizeSpec[] = [{ entity: 'product', id: 'product_id', columns: { name: 'product_name' }, fields: ['name'] }]
/** A row that is itself a product: id and name. */
export const STAFF_PRODUCT_ROW: LocalizeSpec[] = [{ entity: 'product', fields: ['name'] }]
/** A row with product_id and name (stock movements and expiring batches in the inventory overview). */
export const STAFF_PRODUCT_NAMED: LocalizeSpec[] = [{ entity: 'product', id: 'product_id', fields: ['name'] }]
/** A row holding its product as `products: { id, name }` (reviews). */
export const STAFF_PRODUCT_NESTED: LocalizeSpec[] = [{ entity: 'product', at: 'products', fields: ['name'] }]
/** A stock valuation row: the product and its category name. */
export const STAFF_VALUATION_ROW: LocalizeSpec[] = [
  ...STAFF_PRODUCT_ROW,
  { entity: 'category', id: 'category_id', columns: { name: 'category_name' }, fields: ['name'] },
]

/** The staff member's language when the store translates content into it; null reads the source text. */
export async function contentLocaleForStaff(): Promise<Locale | null> {
  try {
    const [locale, { targets }] = await Promise.all([getLocale(), getContentLocales()])
    return isLocale(locale) && targets.includes(locale) ? locale : null
  } catch {
    return null
  }
}

/** Copies of `rows` with the translated text of this request's staff language; the rows as they are when none applies. */
export async function localizeForStaff<T extends Record<string, any>>(rows: readonly T[], specs: readonly LocalizeSpec[]): Promise<T[]> {
  return localizeRows(rows, await contentLocaleForStaff(), specs)
}

/** Several lists of rows in one lookup: the same keys back, each list translated. */
export async function localizeListsForStaff<K extends string, T extends Record<string, any>>(
  lists: Record<K, readonly T[]>,
  specs: readonly LocalizeSpec[],
): Promise<Record<K, T[]>> {
  const keys = Object.keys(lists) as K[]
  const all = await localizeForStaff(keys.flatMap(k => lists[k]), specs)
  let at = 0
  return Object.fromEntries(keys.map(k => [k, all.slice(at, (at += lists[k].length))])) as Record<K, T[]>
}
