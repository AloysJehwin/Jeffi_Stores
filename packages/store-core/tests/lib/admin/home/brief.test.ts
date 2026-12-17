import { describe, it, expect } from 'vitest'
import { CHIP_PROMPTS, chipIds, dayItems, dayLineParts, dayPeriod, promptCards, topAlerts } from '@/lib/admin/home/brief'
import type { Alert } from '@/lib/admin/home/attention'

const alert = (id: string, count: number, tone: 'red' | 'amber' = 'amber', path = `/admin/${id}`): Alert => ({ id, count, tone, path, group: 'orders' })

describe('dayPeriod', () => {
  it('reads the clock in Kolkata, not in UTC', () => {
    expect(dayPeriod(new Date('2026-12-17T03:00:00Z'))).toBe('morning') // 08:30 IST
    expect(dayPeriod(new Date('2026-12-17T07:00:00Z'))).toBe('afternoon') // 12:30 IST
    expect(dayPeriod(new Date('2026-12-17T13:00:00Z'))).toBe('evening') // 18:30 IST
    expect(dayPeriod(new Date('2026-12-17T18:30:00Z'))).toBe('morning') // midnight IST
  })
})

describe('dayItems', () => {
  it('counts what is waiting, in the day line order, with the page that lists it', () => {
    const items = dayItems([alert('lowStock', 2), alert('pendingOrders', 4, 'amber', '/admin/orders?status=pending'), alert('outOfStock', 1, 'red'), alert('openReturns', 2, 'red')])
    expect(items).toEqual([
      { key: 'toShip', count: 4, path: '/admin/orders?status=pending', tone: 'amber' },
      { key: 'returns', count: 2, path: '/admin/openReturns', tone: 'red' },
      { key: 'out', count: 1, path: '/admin/outOfStock', tone: 'red' },
    ])
  })
  it('counts overlapping alerts once, by the largest', () => {
    const items = dayItems([alert('pendingOrders', 0), alert('pendingOver24h', 9), alert('unshippedOver48h', 107, 'red', '/admin/orders?late=1')])
    expect(items).toEqual([{ key: 'toShip', count: 107, path: '/admin/orders?late=1', tone: 'red' }])
  })
  it('keeps three at most and nothing for an empty list', () => {
    const all = ['pendingOrders', 'cancelRequests', 'openReturns', 'replyApprovals', 'lowStock'].map(id => alert(id, 1))
    expect(dayItems(all)).toHaveLength(3)
    expect(dayItems([])).toEqual([])
  })
})

describe('dayLineParts', () => {
  const items = [
    { key: 'toShip', count: 4, path: '/admin/orders', tone: 'amber' as const },
    { key: 'returns', count: 2, path: '/admin/returns', tone: 'red' as const },
    { key: 'low', count: 3, path: '/admin/inventory', tone: 'amber' as const },
  ]
  const label = (key: string, count: number) => `${count} ${key}`
  it('joins the counts as a list, each count a link', () => {
    const parts = dayLineParts(items, label, 'en')
    expect(parts.map(p => p.text).join('')).toBe('4 toShip, 2 returns, and 3 low')
    expect(parts.filter(p => p.path).map(p => p.path)).toEqual(['/admin/orders', '/admin/returns', '/admin/inventory'])
    expect(parts.filter(p => p.path).map(p => p.tone)).toEqual(['amber', 'red', 'amber'])
  })
  it('handles one and two counts and an empty list', () => {
    expect(dayLineParts(items.slice(0, 1), label, 'en')).toEqual([{ text: '4 toShip', path: '/admin/orders', tone: 'amber' }])
    expect(dayLineParts(items.slice(0, 2), label, 'en').map(p => p.text).join('')).toBe('4 toShip and 2 returns')
    expect(dayLineParts([], label, 'en')).toEqual([])
  })
  it('falls back to English for a locale it cannot join with', () => {
    expect(dayLineParts(items.slice(0, 2), label, 'not a locale!').map(p => p.text).join('')).toBe('4 toShip and 2 returns')
  })
})

describe('chipIds', () => {
  it('picks a card per kind of waiting work, then fills up with general ones, four at most', () => {
    expect(chipIds([alert('pendingOrders', 2), alert('lowStock', 1)])).toEqual(['ship', 'restock', 'week', 'best'])
    expect(chipIds([alert('unshippedOver48h', 1), alert('sellingButOut', 1), alert('replyApprovals', 1), alert('openReturns', 1), alert('cancelRequests', 1)])).toEqual(['ship', 'restock', 'returns', 'replies'])
    expect(chipIds([alert('openReturns', 1), alert('cancelRequests', 3)])).toEqual(['returns', 'cancels', 'week', 'best'])
  })
  it('ignores zero counts and uses the general cards when nothing is waiting', () => {
    expect(chipIds([alert('pendingOrders', 0)])).toEqual(['week', 'best', 'offer'])
    expect(chipIds([alert('pendingReviews', 5)])).toEqual(['week', 'best', 'offer'])
    expect(chipIds([])).toEqual(['week', 'best', 'offer'])
  })
  it('has an English prompt for every card', () => {
    for (const id of ['ship', 'restock', 'replies', 'returns', 'cancels', 'week', 'best', 'offer'] as const) expect(CHIP_PROMPTS[id]).toMatch(/^[A-Z]/)
  })
})

describe('promptCards', () => {
  it('counts what is waiting with the biggest alert (red first on a tie), and takes its caption and tone', () => {
    const cards = promptCards([alert('pendingOrders', 107, 'amber'), alert('unshippedOver48h', 107, 'red'), alert('outOfStock', 104, 'red'), alert('lowStock', 9)])
    expect(cards[0]).toMatchObject({ id: 'ship', count: 107, caption: 'unshippedOver48h', tone: 'red', icon: 'Truck', prompt: CHIP_PROMPTS.ship })
    expect(cards[1]).toMatchObject({ id: 'restock', count: 104, caption: 'outOfStock', tone: 'red', icon: 'PackageX' })
  })
  it('tints returns and replies sky, cancels by their alert, and general cards emerald', () => {
    const cards = promptCards([alert('openReturns', 1, 'red'), alert('replyApprovals', 3, 'red'), alert('cancelRequests', 1, 'amber')])
    expect(cards.map(c => [c.id, c.count, c.caption, c.tone, c.icon])).toEqual([
      ['returns', 1, 'returns', 'sky', 'Undo2'],
      ['replies', 3, 'replies', 'sky', 'MessageSquareReply'],
      ['cancels', 1, 'cancels', 'amber', 'XCircle'],
      ['week', null, 'week', 'emerald', 'TrendingUp'],
    ])
  })
  it('is all general cards with nothing waiting, and honours max', () => {
    expect(promptCards([]).map(c => [c.id, c.icon])).toEqual([['week', 'TrendingUp'], ['best', 'Trophy'], ['offer', 'TicketPercent']])
    expect(promptCards([alert('pendingOrders', 2), alert('lowStock', 1)], 1).map(c => c.id)).toEqual(['ship'])
  })
})

describe('topAlerts', () => {
  const rows = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({ id, tone: i % 2 ? ('red' as const) : ('amber' as const) }))
  it('puts red before amber and keeps the order within a tone', () => {
    const { shown, more } = topAlerts(rows, 4)
    expect(shown.map(r => r.id)).toEqual(['b', 'd', 'f', 'a'])
    expect(more).toBe(2)
  })
  it('reports nothing left when everything fits', () => {
    expect(topAlerts(rows, 8)).toMatchObject({ more: 0 })
    expect(topAlerts([], 4)).toEqual({ shown: [], more: 0 })
  })
})
