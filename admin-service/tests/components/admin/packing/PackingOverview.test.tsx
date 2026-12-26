import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'

const store = vi.hoisted(() => ({ india: true }))
vi.mock('@/hooks/useStoreIsIndia', () => ({ useStoreIsIndia: () => store.india }))

import PackingOverview from '@admin/app/(admin)/admin/orders/packing/PackingOverview'
import PackingOverviewSkeleton, { PackingSplitSkeleton } from '@admin/app/(admin)/admin/orders/packing/PackingOverviewSkeleton'

const OVERVIEW = {
  counts: { toPack: 4, onHold: 1, packed: 2, awaitingPickup: 3, handedOver: 5, cod: 2 },
  queue: [{ id: 'o1', orderNumber: 'ORD-1', firstName: 'Asha', city: 'Pune', units: 2, ageMinutes: 90, isCod: true }],
  holds: [{ sessionId: 's1', orderNumber: 'ORD-2', customerName: 'Ravi', reason: 'short', ageMinutes: 30 }],
}

afterEach(() => {
  store.india = true
  cleanup()
  vi.unstubAllGlobals()
})

describe('PackingOverview', () => {
  it('shows the counts and the oldest waiting and held orders', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(OVERVIEW)))
    vi.stubGlobal('fetch', fetchMock)
    render(<PackingOverview warehouseId="w1" onOpen={() => {}} />)
    expect(await screen.findByText('ORD-1')).toBeTruthy()
    expect(String((fetchMock.mock.calls as any)[0][0])).toContain('/api/admin/packing/overview?warehouseId=w1')
    expect(screen.getByText('To pack')).toBeTruthy()
    expect(screen.getByText('Awaiting pickup')).toBeTruthy()
    expect(screen.getByText('Short stock')).toBeTruthy()
    expect(screen.getByText('Ravi')).toBeTruthy()
  })

  it('marks a waiting order that goes out unpaid', async () => {
    const queue = [OVERVIEW.queue[0], { ...OVERVIEW.queue[0], id: 'o3', orderNumber: 'ORD-3', isCod: false, unpaid: true }]
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ...OVERVIEW, queue }))))
    render(<PackingOverview warehouseId="w1" onOpen={() => {}} />)
    await screen.findByText('ORD-3')
    expect(screen.getAllByText('COD')).toHaveLength(1)
    expect(screen.getAllByText('Unpaid')).toHaveLength(1)
  })

  it('counts cash on delivery in India only', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(OVERVIEW))))
    const { unmount } = render(<PackingOverview warehouseId="w1" onOpen={() => {}} />)
    expect(await screen.findByText('COD to pack')).toBeTruthy()
    unmount()
    store.india = false
    render(<PackingOverview warehouseId="w1" onOpen={() => {}} />)
    expect(await screen.findByText('Handed over')).toBeTruthy()
    expect(screen.queryByText('COD to pack')).toBeNull()
  })

  it('links through to the bench and the holds', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(OVERVIEW))))
    const onOpen = vi.fn()
    render(<PackingOverview warehouseId="w1" onOpen={onOpen} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open the bench' }))
    expect(onOpen).toHaveBeenLastCalledWith('bench')
    fireEvent.click(screen.getByRole('button', { name: 'View all holds' }))
    expect(onOpen).toHaveBeenLastCalledWith('hold')
  })

  it('says so when nothing is waiting or held', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ...OVERVIEW, queue: [], holds: [] }))))
    render(<PackingOverview warehouseId="w1" onOpen={() => {}} />)
    expect(await screen.findByText('Nothing waiting.')).toBeTruthy()
    expect(screen.getByText('Nothing on hold.')).toBeTruthy()
  })
})

describe('PackingOverviewSkeleton', () => {
  it('shows the real labels while loading', () => {
    render(<PackingOverviewSkeleton />)
    expect(screen.getByText('To pack')).toBeTruthy()
    expect(screen.getByText('Oldest waiting')).toBeTruthy()
  })
})

describe('PackingSplitSkeleton', () => {
  it('draws the list card and the work card, hidden from screen readers', () => {
    const { container } = render(<PackingSplitSkeleton />)
    const grid = container.firstElementChild as HTMLElement
    expect(grid.getAttribute('aria-hidden')).toBe('true')
    expect(grid.children).toHaveLength(2)
    expect(container.querySelectorAll('.sk').length).toBeGreaterThan(6)
  })
})
