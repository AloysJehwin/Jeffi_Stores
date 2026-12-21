import { describe, it, expect } from 'vitest'
import { fuzzyMatch, rankEntries } from '@/lib/admin/search/match'
import type { AdminSearchEntry } from '@/lib/admin/search/types'

describe('fuzzyMatch', () => {
  it('scores a start-of-text substring above a mid-word one', () => {
    const start = fuzzyMatch('ord', 'Orders')!
    const mid = fuzzyMatch('ord', 'Recorders')!
    expect(start.indices).toEqual([0, 1, 2])
    expect(mid.indices).toEqual([3, 4, 5])
    expect(start.score).toBeGreaterThan(mid.score)
  })

  it('matches word-start subsequences with their indices', () => {
    expect(fuzzyMatch('pl', 'P&L')!.indices).toEqual([0, 2])
    expect(fuzzyMatch('po', 'Purchase orders')!.indices).toEqual([0, 9])
  })

  it('returns null when a character is missing', () => {
    expect(fuzzyMatch('xyz', 'Orders')).toBeNull()
    expect(fuzzyMatch('zq', 'Orders')).toBeNull()
  })

  it('matches everything with a zero score for an empty query', () => {
    expect(fuzzyMatch('', 'Orders')).toEqual({ score: 0, indices: [] })
  })
})

const entry = (over: Partial<AdminSearchEntry> & { id: string; label: string }): AdminSearchEntry => ({
  kind: 'page',
  href: '/admin/x',
  ...over,
})

describe('rankEntries', () => {
  const inventory = entry({ id: 'page:/admin/inventory', label: 'Inventory', keywords: ['stock', 'warehouse'] })
  const orders = entry({ id: 'page:/admin/orders', label: 'Orders' })
  const pl = entry({ id: 'tab:/admin/financial:pl', kind: 'tab', label: 'P&L', parent: 'Financial', group: 'Finance' })
  const entries = [inventory, orders, pl]

  it('returns nothing for a blank query', () => {
    expect(rankEntries('  ', entries)).toEqual([])
  })

  it('finds an entry through its keywords', () => {
    const r = rankEntries('stock', entries)
    expect(r.map(x => x.entry.id)).toEqual([inventory.id])
  })

  it('matches a tab by parent page plus label', () => {
    const r = rankEntries('fin pl', entries)
    expect(r.map(x => x.entry.id)).toEqual([pl.id])
  })

  it('ranks a recent id first among equal matches', () => {
    const a = entry({ id: 'page:a', label: 'Reports' })
    const b = entry({ id: 'page:b', label: 'Reports' })
    expect(rankEntries('reports', [a, b])[0].entry.id).toBe('page:a')
    expect(rankEntries('reports', [a, b], ['page:b'])[0].entry.id).toBe('page:b')
  })

  it('rejects scattered-letter noise', () => {
    expect(rankEntries('zq', [orders])).toEqual([])
  })

  it('ranks an exact component label above a keyword hit', () => {
    const field = entry({ id: 'component:limit', kind: 'component', label: 'Cart limit', parent: 'Site controls › Orders' })
    // Without the exact bonus the page wins: 'cart' is its whole label and 'limit' starts a keyword.
    const kw = entry({ id: 'page:/admin/cart', label: 'Cart', keywords: ['limit reached'] })
    expect(rankEntries('cart limit', [kw, field])[0].entry.id).toBe('component:limit')
  })

  it('finds a component by its page and hint words', () => {
    const field = entry({ id: 'component:max', kind: 'component', label: 'Maximum products in cart', parent: 'Site controls › Orders', keywords: ['Blank = no limit'] })
    expect(rankEntries('cart limit', [field]).map(r => r.entry.id)).toEqual(['component:max'])
    expect(rankEntries('cart control', [field]).map(r => r.entry.id)).toEqual(['component:max'])
  })
})
