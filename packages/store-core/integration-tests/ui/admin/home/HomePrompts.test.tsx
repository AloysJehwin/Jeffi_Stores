import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

import HomePrompts, { fold } from '@/components/admin/home/HomePrompts'
import { promptCards } from '@/lib/admin/home/brief'

const alert = (id: string, count: number, tone: 'red' | 'amber') => ({ id, count, tone, path: '/admin/x', group: 'orders' as const })

describe('HomePrompts', () => {
  it('shows the cards for what is waiting first, with real counts, then general ones, four at most', () => {
    render(<HomePrompts cards={promptCards([alert('unshippedOver48h', 107, 'red'), alert('outOfStock', 104, 'red'), alert('openReturns', 1, 'red')])} onPick={vi.fn()} />)
    const names = screen.getAllByRole('button').map(b => b.textContent)
    expect(names).toEqual([
      'Ship 107 waiting ordersUnshipped over 48 h',
      'Restock 104 itemsOut of stock',
      'Review the open returnWaiting for review',
      'How did my store do this week?Sales and orders',
    ])
  })
  it('uses the general cards when nothing is waiting', () => {
    render(<HomePrompts cards={promptCards([])} onPick={vi.fn()} />)
    expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual([
      'How did my store do this week?Sales and orders',
      'Which products sell best?Top ten this month',
      'Draft an offer for my customersSuggest who gets it',
    ])
  })
  it('sends the card English prompt when it is clicked', () => {
    const onPick = vi.fn()
    render(<HomePrompts cards={promptCards([alert('pendingOrders', 3, 'amber')])} onPick={onPick} />)
    fireEvent.click(screen.getByRole('button', { name: /Ship 3 waiting orders/ }))
    expect(onPick).toHaveBeenCalledWith('List the orders waiting to be shipped and help me ship them.')
  })
  it('tints each card by its tone', () => {
    const { container } = render(<HomePrompts cards={promptCards([alert('unshippedOver48h', 2, 'red'), alert('cancelRequests', 1, 'amber'), alert('replyApprovals', 1, 'red')])} onPick={vi.fn()} />)
    const tiles = [...container.querySelectorAll('button > span:first-child')].map(e => e.className)
    expect(tiles[0]).toContain('bg-red-50')
    expect(tiles[1]).toContain('bg-sky-50')
    expect(tiles[2]).toContain('bg-amber-50')
    expect(tiles[3]).toContain('bg-emerald-50')
  })
})

describe('fold', () => {
  it('is hidden and collapsed when closed', () => {
    expect(fold(true)).toContain('grid-rows-[1fr]')
    expect(fold(false)).toContain('grid-rows-[0fr]')
    expect(fold(false)).toContain('invisible')
  })
})
