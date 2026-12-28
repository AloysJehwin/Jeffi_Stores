import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest'
import { useRef } from 'react'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'

vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }))

import { AddListCards, ListCards } from '@/components/admin/widgets/ListCards'
import type { CatalogMeta } from '@/lib/dashboards/types'

const CATALOG: CatalogMeta = {
  groups: ['orders'],
  measures: [{ id: 'orders.placed', cube: 'orders', group: 'orders', format: 'count', better: 'up', snapshot: false }],
  cubes: [{ id: 'orders', dims: [] }],
}
const added = { v: 1, widgets: [{ id: 'w1', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.placed' }] }] }

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  if (url.startsWith('/api/admin/analytics/layouts')) return json({ mine: { 'test.added.kpis': added }, store: {}, canPublish: false })
  if (url === '/api/admin/analytics/catalog') return json({ catalog: CATALOG, canShare: false, canPublish: false })
  if (url === '/api/admin/analytics/query') {
    const q = JSON.parse(String(init?.body))
    return json({ result: { labels: [], kind: 'total', series: [{ key: 's0', measure: q.series[0].measure, label: '', format: 'count', better: 'up', total: 42, compareTotal: 40, values: [] }], from: q.from, to: q.to } })
  }
  return json({})
})

beforeAll(async () => {
  vi.stubGlobal('fetch', fetchMock)
  // The settings pop-up loads lazily: load it once here, not inside a test's one-second wait.
  await import('@/components/admin/widgets/adjust/AdjustDialog')
})
afterEach(cleanup)

function List({ area }: { area: string }) {
  const opener = useRef<(() => void) | null>(null)
  return (
    <>
      <ListCards area={area} opener={opener} />
      <AddListCards opener={opener} />
    </>
  )
}

describe('ListCards', () => {
  it('takes no room until the shop adds a card, and the tool among the list opens their settings', async () => {
    const { container } = render(<List area="test.none.kpis" />)
    const box = container.firstElementChild as HTMLElement
    expect(box.hidden).toBe(true)
    expect(box.childElementCount).toBe(0)
    fireEvent.click(container.querySelector('button[aria-haspopup="dialog"]')!)
    expect(await screen.findByRole('dialog')).toBeTruthy()
  })

  it('shows the cards the shop added above the list', async () => {
    const { container } = render(<List area="test.added.kpis" />)
    expect(await screen.findByText('42')).toBeTruthy()
    expect((container.firstElementChild as HTMLElement).hidden).toBe(false)
  })
})
