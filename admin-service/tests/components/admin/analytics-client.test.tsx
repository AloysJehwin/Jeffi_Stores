import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }))
vi.mock('@/components/admin/kit/layout', () => ({
  PageHeader: ({ title, actions }: { title: ReactNode; actions?: ReactNode }) => (
    <header>
      <h1>{title}</h1>
      {actions}
    </header>
  ),
}))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

import AnalyticsClient from '@admin/app/(admin)/admin/analytics/_components/AnalyticsClient'
import type { DashboardDoc } from '@/lib/dashboards/types'
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

const doc = (over: Partial<DashboardDoc> = {}): DashboardDoc => ({
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Sales',
  description: '',
  layout: { v: 1, widgets: [{ id: 'w1', type: 'number', w: 2, h: 1, title: 'Orders now', series: [{ measure: 'orders.placed' }] }] },
  settings: { range: { kind: 'preset', preset: '30d' }, compare: 'previous', filters: [] },
  templateKey: 'sales',
  teamAccess: 'none',
  ownerId: 'a1',
  ownerName: 'Owner',
  mine: true,
  canEdit: true,
  updatedAt: '2026-12-22T00:00:00Z',
  ...over,
})

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
let dashboards: DashboardDoc[] = []
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  const method = init?.method ?? 'GET'
  if (url === '/api/admin/analytics/dashboards' && method === 'GET') return json({ dashboards })
  if (url === '/api/admin/analytics/dashboards' && method === 'POST') {
    const body = JSON.parse(String(init?.body))
    const made = doc({ id: '22222222-2222-4222-8222-222222222222', name: body.name, layout: { v: 1, widgets: [] } })
    dashboards = [made, ...dashboards]
    return json({ dashboard: made }, 201)
  }
  if (url.startsWith('/api/admin/analytics/dashboards/') && method === 'DELETE') return json({ ok: true })
  if (url.startsWith('/api/admin/analytics/dashboards/') && method === 'PATCH') return json({ dashboard: doc(JSON.parse(String(init?.body))) })
  if (url === '/api/admin/analytics/catalog') return json({ catalog: { groups: ['orders'], measures: [{ id: 'orders.placed', cube: 'orders', group: 'orders', format: 'count', better: 'up', snapshot: false }], cubes: [{ id: 'orders', dims: [] }] }, canShare: true, canPublish: false })
  if (url === '/api/admin/analytics/query') {
    const q = JSON.parse(String(init?.body))
    return json({ result: { labels: [], kind: 'total', series: [{ key: 's0', measure: 'orders.placed', label: '', format: 'count', better: 'up', total: 17, compareTotal: null, values: [] }], from: q.from, to: q.to } })
  }
  if (url === '/api/admin/analytics/layouts') return json({ mine: {}, store: {}, canPublish: false })
  return json({}, 404)
})

beforeEach(() => {
  region = undefined
  vi.stubGlobal('fetch', fetchMock)
  localStorage.clear()
})
afterEach(cleanup)

describe('AnalyticsClient', () => {
  it('starts a first dashboard from a template', async () => {
    dashboards = []
    render(<AnalyticsClient />)
    expect(await screen.findByText('No dashboards yet')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'New dashboard' })[0])
    fireEvent.click(screen.getByRole('radio', { name: /Fulfilment/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => u === '/api/admin/analytics/dashboards' && i?.method === 'POST')).toBe(true))
    const post = fetchMock.mock.calls.find(([u, i]) => u === '/api/admin/analytics/dashboards' && i?.method === 'POST')!
    expect(JSON.parse(String(post[1]?.body))).toEqual({ name: 'Fulfilment', template: 'fulfilment' })
    expect(await screen.findByText('This dashboard is empty. Use Customise dashboard to add widgets.')).toBeTruthy()
  })

  it('keeps a new dashboard when the list asked for before it answers late', async () => {
    dashboards = [doc({ name: 'Older' })]
    let answer = () => {}
    fetchMock.mockImplementationOnce(() => new Promise<Response>(r => (answer = () => r(json({ dashboards: [doc({ name: 'Older' })] })))))
    render(<AnalyticsClient />)
    fireEvent.click(screen.getAllByRole('button', { name: 'New dashboard' })[0])
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    const empty = 'This dashboard is empty. Use Customise dashboard to add widgets.'
    expect(await screen.findByText(empty)).toBeTruthy()
    await act(async () => answer())
    await act(() => new Promise<void>(r => setTimeout(r, 50)))
    expect(screen.getByText(empty)).toBeTruthy()
    // The one from before is there as well, without a reload of the page.
    fireEvent.click(screen.getByLabelText('Dashboard'))
    expect(await screen.findByText('Older')).toBeTruthy()
  })

  it('describes the templates without courier returns and GST for a store abroad', async () => {
    dashboards = []
    const about = async (name: RegExp) => {
      render(<AnalyticsClient />)
      expect(await screen.findByText('No dashboards yet')).toBeTruthy()
      fireEvent.click(screen.getAllByRole('button', { name: 'New dashboard' })[0])
      const text = screen.getByRole('radio', { name }).textContent
      cleanup()
      return text
    }
    expect(await about(/Fulfilment/)).toContain('RTO')
    expect(await about(/Finance/)).toContain('GST')
    region = GERMANY
    expect(await about(/Fulfilment/)).toBe('FulfilmentOrders to ship, dispatch time and delivery.')
    expect(await about(/Finance/)).toBe('FinancePayments, refunds and expenses.')
  })

  it('shows a dashboard, saves its dates, and deletes it', async () => {
    dashboards = [doc()]
    render(<AnalyticsClient />)
    expect(await screen.findByText('Orders now')).toBeTruthy()
    expect(await screen.findByText('17')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Last year' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, i]) => i?.method === 'PATCH')).toBe(true))
    const patch = fetchMock.mock.calls.find(([, i]) => i?.method === 'PATCH')!
    expect(JSON.parse(String(patch[1]?.body)).settings.compare).toBe('year')
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('No dashboards yet')).toBeTruthy()
  })

  it('lets someone it is shared with view but not change it', async () => {
    dashboards = [doc({ mine: false, canEdit: false, ownerName: 'Priya' })]
    render(<AnalyticsClient />)
    expect(await screen.findByText('Orders now')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Rename' })).toBeNull()
    expect(screen.queryByText('Customise dashboard')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Customise dashboard' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Duplicate' })).toBeTruthy()
  })

  it('puts Customise dashboard among the header actions for phones, where it opens the settings', async () => {
    dashboards = [doc()]
    render(<AnalyticsClient />)
    expect(await screen.findByText('Orders now')).toBeTruthy()
    const [header, own] = screen.getAllByRole('button', { name: 'Customise dashboard' })
    expect(header.hasAttribute('data-fold-always')).toBe(true)
    expect(header.className).toContain('md:hidden')
    expect(own.className).toContain('max-md:hidden')
    fireEvent.click(header)
    expect(await screen.findByRole('dialog')).toBeTruthy()
  })

  it('gives a phone one line above the cards, whose sheet holds the board, dates, comparison and filters', async () => {
    dashboards = [doc(), doc({ id: '33333333-3333-4333-8333-333333333333', name: 'Stock' })]
    render(<AnalyticsClient />)
    expect(await screen.findByText('Orders now')).toBeTruthy()
    const line = screen.getByRole('button', { name: 'Dates and filters: Sales · Last 30 days · vs previous period' })
    expect(line.className).toContain('md:hidden')
    // From md up the page shows its own row of controls and list of boards; a phone shows neither.
    expect(screen.getByRole('button', { name: 'Last year' }).closest('.max-md\\:hidden')).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Dashboard' }).closest('.max-md\\:hidden')).toBeTruthy()
    fireEvent.click(line)
    const sheet = within(screen.getByRole('dialog', { name: 'Dates and filters' }))
    fireEvent.click(sheet.getByRole('button', { name: 'Last year' }))
    expect(fetchMock.mock.calls.some(([, i]) => i?.method === 'PATCH')).toBe(false)
    fireEvent.click(sheet.getByRole('button', { name: 'Show results' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, i]) => i?.method === 'PATCH')).toBe(true))
    const patch = fetchMock.mock.calls.find(([, i]) => i?.method === 'PATCH')!
    expect(JSON.parse(String(patch[1]?.body)).settings.compare).toBe('year')
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Dates and filters: Sales · Last 30 days · vs last year' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('combobox', { name: 'Dashboard' }))
    fireEvent.click(screen.getByRole('option', { name: 'Stock' }))
    expect(await screen.findByRole('button', { name: 'Dates and filters: Stock · Last 30 days · vs previous period' })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
