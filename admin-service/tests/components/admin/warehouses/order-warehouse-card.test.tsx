import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
const scopes = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => scopes.canWrite, useHasScope: () => scopes.canWrite }))

vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ label, value, options, onChange }: { label?: string; value?: string; options: { value: string; label: string }[]; onChange?: (v: string) => void }) => (
    <select aria-label={label} value={value} onChange={e => onChange?.(e.target.value)}>
      <option value="">-</option>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import OrderWarehouseCard from '@admin/app/(admin)/admin/orders/[id]/_components/OrderWarehouseCard'
import { stubFetch, warehouse } from './_fetch'

const routing = (over: Record<string, unknown> = {}) => ({
  orderId: 'o1',
  awb: null,
  assigned: { id: 'w1', code: 'MAIN', name: 'Main', by: 'auto' },
  suggested: { id: 'w2', code: 'BLR', name: 'Bengaluru', lines: 3, total: 5 },
  split: false,
  items: [{ id: 'i1', name: 'Bolt', sku: 'B-1', quantity: 2, holders: [{ id: 'w2', code: 'BLR' }], shipsFrom: { id: 'w1', code: 'MAIN' } }],
  ...over,
})
const wh = { warehouses: [warehouse(), warehouse({ id: 'w2', code: 'BLR', name: 'Bengaluru', is_default: false })] }

describe('OrderWarehouseCard', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('shows assigned, suggested and the per-item table', async () => {
    stubFetch({ 'GET /api/admin/warehouses/orders/o1': { routing: routing(), allowSplit: true, canWrite: true }, 'GET /api/admin/warehouses?active=1': wh })
    render(<OrderWarehouseCard orderId="o1" />)
    await screen.findByText('Automatic')
    expect(screen.getByText('3 of 5 items')).toBeTruthy()
    expect(screen.getByText('Bolt')).toBeTruthy()
  })

  it('renders nothing for an order without physical items', async () => {
    stubFetch({ 'GET /api/admin/warehouses/orders/o1': { routing: routing({ items: [] }), allowSplit: true, canWrite: true }, 'GET /api/admin/warehouses?active=1': wh })
    const { container } = render(<OrderWarehouseCard orderId="o1" />)
    await waitFor(() => expect(container.innerHTML).toBe(''))
  })

  it('uses the suggestion and splits the shipment', async () => {
    const calls = stubFetch({
      'GET /api/admin/warehouses/orders/o1': { routing: routing(), allowSplit: true, canWrite: true },
      'GET /api/admin/warehouses?active=1': wh,
      'PATCH /api/admin/warehouses/orders/o1': { routing: routing() },
      'POST /api/admin/warehouses/orders/o1/split': { routing: routing({ split: true }) },
    })
    render(<OrderWarehouseCard orderId="o1" />)
    fireEvent.click(await screen.findByText('Use suggested'))
    await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ suggested: true }))
    fireEvent.click(await screen.findByText('Split shipment'))
    await waitFor(() => expect(calls.some(c => c.method === 'POST' && c.url.endsWith('/split'))).toBe(true))
    expect(await screen.findByText('Undo split')).toBeTruthy()
  })

  it('offers no actions without write access or once shipped', async () => {
    stubFetch({ 'GET /api/admin/warehouses/orders/o1': { routing: routing(), allowSplit: true, canWrite: false }, 'GET /api/admin/warehouses?active=1': wh })
    render(<OrderWarehouseCard orderId="o1" />)
    await screen.findByText('Automatic')
    expect(screen.queryByText('Use suggested')).toBeNull()
    expect(screen.queryByText('Split shipment')).toBeNull()
    cleanup()
    stubFetch({ 'GET /api/admin/warehouses/orders/o1': { routing: routing({ awb: 'AWB1' }), allowSplit: true, canWrite: true }, 'GET /api/admin/warehouses?active=1': wh })
    render(<OrderWarehouseCard orderId="o1" />)
    await screen.findByText('Automatic')
    expect(screen.queryByText('Use suggested')).toBeNull()
  })
})
