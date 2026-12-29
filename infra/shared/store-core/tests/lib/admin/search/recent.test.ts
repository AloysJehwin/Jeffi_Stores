import { describe, it, expect, beforeEach } from 'vitest'
import { ENTITY_LIST_PAGES, RECENT_LIMIT, clearRecent, loadRecent, pushRecent, visibleRecent, type RecentItem } from '@/lib/admin/search/recent'
import type { AdminSearchEntry } from '@/lib/admin/search/types'

const KEY = 'jeffi.admin.search.recent.a1'
const item = (n: number): RecentItem => ({ id: `page:${n}`, kind: 'page', label: `Page ${n}`, href: `/admin/p${n}` })

beforeEach(() => {
  localStorage.clear()
})

describe('pushRecent', () => {
  it('puts the newest first and dedupes by id', () => {
    pushRecent('a1', item(1))
    pushRecent('a1', item(2))
    const next = pushRecent('a1', { ...item(1), label: 'Renamed' })
    expect(next.map(r => r.id)).toEqual(['page:1', 'page:2'])
    expect(next[0].label).toBe('Renamed')
    expect(loadRecent('a1')).toEqual(next)
  })

  it('caps at RECENT_LIMIT', () => {
    for (let i = 0; i < RECENT_LIMIT + 4; i++) pushRecent('a1', item(i))
    const list = loadRecent('a1')
    expect(list).toHaveLength(RECENT_LIMIT)
    expect(list[0].id).toBe(`page:${RECENT_LIMIT + 3}`)
  })

  it('keeps each admin separate', () => {
    pushRecent('a1', item(1))
    expect(loadRecent('a2')).toEqual([])
  })
})

describe('loadRecent', () => {
  it('survives bad JSON and non-arrays', () => {
    localStorage.setItem(KEY, '{nope')
    expect(loadRecent('a1')).toEqual([])
    localStorage.setItem(KEY, '{"a":1}')
    expect(loadRecent('a1')).toEqual([])
  })

  it('drops malformed rows', () => {
    localStorage.setItem(KEY, JSON.stringify([item(1), { id: 5 }, null]))
    expect(loadRecent('a1')).toEqual([item(1)])
  })
})

describe('clearRecent', () => {
  it('removes the stored list', () => {
    pushRecent('a1', item(1))
    clearRecent('a1')
    expect(loadRecent('a1')).toEqual([])
    expect(localStorage.getItem(KEY)).toBeNull()
  })
})

describe('visibleRecent', () => {
  const entries: AdminSearchEntry[] = [
    { id: 'page:/admin/orders', kind: 'page', label: 'Orders', href: '/admin/orders' },
    { id: 'page:/admin/products', kind: 'page', label: 'Products', href: '/admin/products' },
  ]

  it('drops nav recents not in the index and refreshes the rest', () => {
    const recent: RecentItem[] = [
      { id: 'page:/admin/orders', kind: 'page', label: 'Old name', href: '/admin/old' },
      { id: 'page:/admin/gone', kind: 'page', label: 'Gone', href: '/admin/gone' },
    ]
    expect(visibleRecent(recent, entries)).toEqual([{ id: 'page:/admin/orders', kind: 'page', label: 'Orders', href: '/admin/orders' }])
  })

  it('keeps entity recents only when their list page is a page entry', () => {
    const recent: RecentItem[] = [
      { id: 'entity:orders:1', kind: 'entity', label: 'JS-1', href: '/admin/orders/1/view', type: 'orders' },
      { id: 'entity:customers:2', kind: 'entity', label: 'Asha', href: '/admin/customers/2/view', type: 'customers' },
      { id: 'entity:nope:3', kind: 'entity', label: 'X', href: '/x', type: 'nope' },
      { id: 'entity:none:4', kind: 'entity', label: 'Y', href: '/y' },
    ]
    expect(ENTITY_LIST_PAGES.orders.href).toBe('/admin/orders')
    expect(visibleRecent(recent, entries).map(r => r.id)).toEqual(['entity:orders:1'])
  })

  it('does not count a tab as the list page', () => {
    const tabOnly: AdminSearchEntry[] = [{ id: 'tab:x', kind: 'tab', label: 'T', href: '/admin/orders' }]
    const recent: RecentItem[] = [{ id: 'entity:orders:1', kind: 'entity', label: 'JS-1', href: '/h', type: 'orders' }]
    expect(visibleRecent(recent, tabOnly)).toEqual([])
  })
})
