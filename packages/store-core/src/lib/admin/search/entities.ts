import { getScopeForPath, hasScope } from '@/lib/auth/scopes'
import { queryOne } from '@/lib/shared/db'
import {
  suggestBrands,
  suggestBusinessRfqs,
  suggestCashSales,
  suggestCategories,
  suggestCoupons,
  suggestCustomers,
  suggestEnquiries,
  suggestInvoices,
  suggestOrders,
  suggestProducts,
  suggestPurchaseOrders,
  suggestQuotations,
  suggestSuppliers,
  type SuggestItem,
  type SuggestOpts,
} from '@/lib/admin/suggest-queries'
import type { AdminEntityGroup, AdminEntityHit } from './types'

interface EntitySource {
  type: string
  label: string
  /** The entity's own read scope; its detail page needs it too. */
  scope: string
  run: (q: string, o?: SuggestOpts) => Promise<SuggestItem[]>
  href: (item: SuggestItem) => string
}

const view = (base: string) => (item: SuggestItem) => `${base}/${encodeURIComponent(item.id)}/view`

// Reuses the typeahead queries (lib/admin/suggest-queries). Order here is the order groups are shown in.
export const ENTITY_SOURCES: EntitySource[] = [
  { type: 'orders', label: 'Orders', scope: 'orders:read', run: suggestOrders, href: view('/admin/orders') },
  { type: 'products', label: 'Products', scope: 'products:read', run: suggestProducts, href: view('/admin/products') },
  { type: 'customers', label: 'Customers', scope: 'customers:read', run: suggestCustomers, href: view('/admin/customers') },
  { type: 'invoices', label: 'Invoices', scope: 'invoices:read', run: suggestInvoices, href: view('/admin/invoices') },
  { type: 'cash_sales', label: 'Cash sales', scope: 'invoices:read', run: suggestCashSales, href: view('/admin/cash-sale') },
  { type: 'quotations', label: 'Quotations', scope: 'quotations:read', run: suggestQuotations, href: view('/admin/quotations') },
  { type: 'business_rfqs', label: 'Business RFQs', scope: 'business_rfqs:read', run: suggestBusinessRfqs, href: view('/admin/business/rfqs') },
  { type: 'enquiries', label: 'Enquiries', scope: 'enquiries:read', run: suggestEnquiries, href: view('/admin/enquiries') },
  {
    type: 'purchase_orders',
    label: 'Purchase orders',
    scope: 'inventory:read',
    run: suggestPurchaseOrders,
    href: item => `/admin/purchase-orders?search=${encodeURIComponent(item.label)}`,
  },
  { type: 'suppliers', label: 'Suppliers', scope: 'inventory:read', run: suggestSuppliers, href: view('/admin/suppliers') },
  { type: 'categories', label: 'Categories', scope: 'categories:read', run: suggestCategories, href: view('/admin/categories') },
  { type: 'brands', label: 'Brands', scope: 'brands:read', run: suggestBrands, href: view('/admin/brands') },
  { type: 'coupons', label: 'Coupons', scope: 'coupons:read', run: suggestCoupons, href: view('/admin/coupons') },
]

const PER_GROUP = 5

export function entitySourcesFor(role: string, scopes: string[]): EntitySource[] {
  return ENTITY_SOURCES.filter(s => {
    if (!hasScope(role, scopes, s.scope)) return false
    const routeScope = getScopeForPath(s.href({ id: 'x', label: 'x' }).split('?')[0])
    return !routeScope || hasScope(role, scopes, routeScope)
  })
}

/** An exact order number goes first, so "JS-1042" + Enter opens that order. */
async function exactOrder(q: string): Promise<AdminEntityHit | null> {
  if (!/\d/.test(q) || /\s/.test(q)) return null
  const row = await queryOne<{ id: string; order_number: string; customer_name: string | null }>(
    'SELECT id, order_number, customer_name FROM orders WHERE order_number = $1 OR order_number = upper($1) LIMIT 1',
    [q]
  )
  if (!row) return null
  return { id: row.id, label: row.order_number, sublabel: row.customer_name || undefined, href: `/admin/orders/${encodeURIComponent(row.id)}/view` }
}

export async function searchAdminEntities(q: string, role: string, scopes: string[]): Promise<AdminEntityGroup[]> {
  const query = q.trim()
  if (query.length < 2) return []
  const sources = entitySourcesFor(role, scopes)
  const wantsOrders = sources.some(s => s.type === 'orders')
  const [exact, ...results] = await Promise.all([
    wantsOrders ? exactOrder(query).catch(() => null) : Promise.resolve(null),
    ...sources.map(s => s.run(query, { limit: PER_GROUP + 1, offset: 0 }).catch(() => [] as SuggestItem[])),
  ])
  const groups: AdminEntityGroup[] = []
  sources.forEach((s, i) => {
    let items: AdminEntityHit[] = results[i].map(item => ({ id: item.id, label: item.label, sublabel: item.sublabel, href: s.href(item) }))
    if (s.type === 'orders' && exact) items = [exact, ...items.filter(it => it.id !== exact.id)]
    items = items.slice(0, PER_GROUP)
    if (items.length) groups.push({ type: s.type, label: s.label, items })
  })
  return groups
}
