// More staff screens over staff.ts: catalog views and analytics lists in the staff member's language. Display only:
// exports, receipts, AI prompts and anything a form saves or forwards keep the source.
import type { LocalizeSpec } from './overlay'
import { localizeForStaff, localizeListsForStaff, STAFF_PRODUCT_ROW } from './staff'

type Named = { id: string; name: string }
type Rows = Record<string, any>[]

/** A product list row (p.* with categories { id, name }): names only. */
export const STAFF_PRODUCT_LIST: LocalizeSpec[] = [{ entity: 'product', fields: ['name'] }, { entity: 'category', at: 'categories', fields: ['name'] }]
/** The read-only product view: its texts and its category's name. */
export const STAFF_PRODUCT_VIEW: LocalizeSpec[] = [
  { entity: 'product', fields: ['name', 'short_description', 'description'] },
  { entity: 'category', at: 'categories', fields: ['name'] },
]
/** A row naming its product by productId (traffic, returns). */
export const STAFF_PRODUCT_REF: LocalizeSpec[] = [{ entity: 'product', id: 'productId', fields: ['name'] }]
/** A row naming its product by productId and productName (CRM low reviews). */
export const STAFF_PRODUCT_REF_NAMED: LocalizeSpec[] = [{ entity: 'product', id: 'productId', columns: { name: 'productName' }, fields: ['name'] }]
/** A category row: name and description. */
export const STAFF_CATEGORY_ROW: LocalizeSpec[] = [{ entity: 'category', fields: ['name', 'description'] }]
/** A category named in a list (parents, subcategories). */
export const STAFF_CATEGORY_NAME: LocalizeSpec[] = [{ entity: 'category', fields: ['name'] }]

/** Dashboard analytics: top categories, the most viewed and margin-by-product lists. */
export async function staffDashboardAnalytics<T extends { topCategories: Named[]; insights: { topViewed: Named[]; marginByProduct: Named[] } }>(
  a: T,
): Promise<T> {
  const [lists, topCategories] = await Promise.all([
    localizeListsForStaff({ topViewed: a.insights.topViewed, marginByProduct: a.insights.marginByProduct }, STAFF_PRODUCT_ROW),
    localizeForStaff(a.topCategories, STAFF_CATEGORY_NAME),
  ])
  return { ...a, topCategories, insights: { ...a.insights, ...lists } }
}

/** Dashboard metrics or activity: their top products. */
export async function staffTopProducts<T extends { topProducts: Named[] } | null>(data: T): Promise<T> {
  if (!data?.topProducts?.length) return data
  return { ...data, topProducts: await localizeForStaff(data.topProducts, STAFF_PRODUCT_ROW) }
}

const PRODUCT_REF_LISTS = ['topProducts', 'products', 'opportunities', 'promote', 'wishlisted', 'backInStock']

/** A traffic or returns report: every product list keyed by productId. Rows without one stay as they are. */
export async function staffProductRefs<T extends object>(data: T): Promise<T> {
  const d = data as Record<string, unknown>
  const lists: Record<string, Rows> = {}
  for (const key of PRODUCT_REF_LISTS) if (Array.isArray(d[key]) && (d[key] as Rows).length) lists[key] = d[key] as Rows
  if (!Object.keys(lists).length) return data
  return { ...data, ...(await localizeListsForStaff(lists, STAFF_PRODUCT_REF)) }
}
