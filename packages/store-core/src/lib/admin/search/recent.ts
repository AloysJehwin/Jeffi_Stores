import type { AdminSearchEntry } from './types'

// Recently opened search results, per admin, in this browser only.
export interface RecentItem {
  id: string
  kind: AdminSearchEntry['kind'] | 'entity'
  label: string
  href: string
  /** Entity type (orders, products …) for entity hits. */
  type?: string
}

export const RECENT_LIMIT = 8

/** List page per entity type: gates recents and the "Search orders for …" shortcuts. */
export const ENTITY_LIST_PAGES: Record<string, { href: string; noun: string; searchable?: boolean }> = {
  orders: { href: '/admin/orders', noun: 'orders', searchable: true },
  products: { href: '/admin/products', noun: 'products', searchable: true },
  customers: { href: '/admin/customers', noun: 'customers', searchable: true },
  invoices: { href: '/admin/invoices', noun: 'invoices', searchable: true },
  quotations: { href: '/admin/quotations', noun: 'quotations', searchable: true },
  purchase_orders: { href: '/admin/purchase-orders', noun: 'purchase orders' },
  suppliers: { href: '/admin/suppliers', noun: 'suppliers' },
  categories: { href: '/admin/categories', noun: 'categories' },
  brands: { href: '/admin/brands', noun: 'brands' },
  coupons: { href: '/admin/coupons', noun: 'coupons' },
}

const key = (adminId: string) => `jeffi.admin.search.recent.${adminId}`

export function loadRecent(adminId: string): RecentItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key(adminId)) || '[]')
    return Array.isArray(raw) ? raw.filter(r => r && typeof r.id === 'string' && typeof r.href === 'string').slice(0, RECENT_LIMIT) : []
  } catch {
    return []
  }
}

export function pushRecent(adminId: string, item: RecentItem): RecentItem[] {
  const next = [item, ...loadRecent(adminId).filter(r => r.id !== item.id)].slice(0, RECENT_LIMIT)
  try {
    localStorage.setItem(key(adminId), JSON.stringify(next))
  } catch {
    /* storage full or blocked */
  }
  return next
}

export function clearRecent(adminId: string) {
  try {
    localStorage.removeItem(key(adminId))
  } catch {
    /* blocked */
  }
}

/** Drops recents the admin can no longer open and refreshes nav ones from the current index. */
export function visibleRecent(recent: RecentItem[], entries: AdminSearchEntry[]): RecentItem[] {
  const byId = new Map(entries.map(e => [e.id, e]))
  const pages = new Set(entries.filter(e => e.kind === 'page').map(e => e.href))
  const out: RecentItem[] = []
  for (const r of recent) {
    if (r.kind === 'entity') {
      const list = r.type ? ENTITY_LIST_PAGES[r.type] : undefined
      if (list && pages.has(list.href)) out.push(r)
      continue
    }
    const e = byId.get(r.id)
    if (e) out.push({ id: e.id, kind: e.kind, label: e.label, href: e.href })
  }
  return out
}
