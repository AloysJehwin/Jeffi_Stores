import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite, useHasScope: () => canWrite }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ id, label, ariaLabel, value, options, onChange }: { id?: string; label?: string; ariaLabel?: string; value?: string; options: { value: string; label: string }[]; onChange?: (v: string) => void }) => (
    <select id={id} aria-label={label ?? ariaLabel} value={value} onChange={e => onChange?.(e.target.value)}>
      <option value="">-</option>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => '/warehouses' }))
vi.mock('@/components/admin/kit/list-filters', () => ({ ListFilters: ({ children }: { children?: React.ReactNode }) => <div>{children}</div> }))
vi.mock('@/components/admin/AdminTypeahead', () => ({
  default: ({ onSelect }: { onSelect?: (i: { id: string; label: string }) => void }) => (
    <button type="button" onClick={() => onSelect?.({ id: 'product:p9', label: 'Widget' })}>pick-widget</button>
  ),
}))

import { ConfirmProvider } from '@/contexts/ConfirmContext'
import ProductsClient from '@admin/app/(admin)/admin/warehouses/ProductsClient'
import { stubFetch, warehouse } from './_fetch'

const row = { id: 'a1', warehouse_id: 'w1', warehouse_code: 'MAIN', warehouse_name: 'Main', product_id: 'p1', variant_id: null, product_name: 'Bolt', sku: 'B-1', variant_name: null, is_primary: false, stock_quantity: 4 }

describe('ProductsClient', () => {
  beforeEach(() => {
    canWrite = true
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('lists assignments with warehouse and stock', async () => {
    stubFetch({ 'GET /api/admin/warehouses?active': { warehouses: [warehouse()] }, 'GET /api/admin/warehouses/products': { rows: [row], total: 1 }, 'GET /api/admin/warehouses': { warehouses: [warehouse()] } })
    render(<ProductsClient />)
    await screen.findByText('Bolt')
    expect(screen.getByText('MAIN')).toBeTruthy()
    expect((screen.getByLabelText('Stock of Bolt in this warehouse') as HTMLInputElement).value).toBe('4')
  })

  it('asks for the unassigned products when the toggle is on', async () => {
    const calls = stubFetch({ 'GET /api/admin/warehouses/products': { rows: [], total: 0 }, 'GET /api/admin/warehouses': { warehouses: [] } })
    render(<ProductsClient />)
    await screen.findByText('Nothing to show.')
    fireEvent.click(screen.getByRole('switch', { name: 'Not in any warehouse' }))
    await waitFor(() => expect(calls.some(c => c.url.includes('unassigned=1'))).toBe(true))
  })

  it('saves an edited stock on blur', async () => {
    const calls = stubFetch({ 'PATCH /api/admin/warehouses/products/a1': { ok: true }, 'GET /api/admin/warehouses/products': { rows: [row], total: 1 }, 'GET /api/admin/warehouses': { warehouses: [warehouse()] } })
    render(<ProductsClient />)
    const input = await screen.findByLabelText('Stock of Bolt in this warehouse')
    fireEvent.change(input, { target: { value: '9' } })
    fireEvent.blur(input)
    await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ stock_quantity: 9 }))
  })

  it('assigns picked products to a warehouse', async () => {
    const calls = stubFetch({ 'POST /api/admin/warehouses/products': { assigned: 1 }, 'GET /api/admin/warehouses/products': { rows: [], total: 0 }, 'GET /api/admin/warehouses': { warehouses: [warehouse()] } })
    render(<ProductsClient />)
    fireEvent.click(await screen.findByText('Assign products'))
    fireEvent.click(await screen.findByText('pick-widget'))
    fireEvent.change(screen.getByLabelText('Warehouse'), { target: { value: 'w1' } })
    fireEvent.click(screen.getByText('Assign 1'))
    await waitFor(() => expect(calls.find(c => c.method === 'POST')?.body).toMatchObject({ warehouseId: 'w1', refs: ['product:p9'] }))
  })

  it('ticks every loaded row from the header and opens the assign panel with them', async () => {
    // Desktop width: the select-all sits in the table header.
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
    const calls = stubFetch({ 'POST /api/admin/warehouses/products': { assigned: 2 }, 'GET /api/admin/warehouses/products': { rows: [row, { ...row, id: null, product_id: 'p2', product_name: 'Nut', warehouse_code: null }], total: 2 }, 'GET /api/admin/warehouses': { warehouses: [warehouse()] } })
    render(<ConfirmProvider><ProductsClient /></ConfirmProvider>)
    await screen.findAllByText('Nut')
    fireEvent.click(await screen.findByLabelText('Select all loaded rows'))
    fireEvent.click(screen.getAllByText('Assign products').at(-1)!)
    fireEvent.change(await screen.findByLabelText('Warehouse'), { target: { value: 'w1' } })
    fireEvent.click(screen.getByText('Assign 2'))
    await waitFor(() => expect(calls.find(c => c.method === 'POST')?.body).toMatchObject({ warehouseId: 'w1', refs: ['product:p1', 'product:p2'] }))
  })

  it('has no selection or assign controls without write access', async () => {
    canWrite = false
    stubFetch({ 'GET /api/admin/warehouses/products': { rows: [row], total: 1 }, 'GET /api/admin/warehouses': { warehouses: [] } })
    render(<ProductsClient />)
    await screen.findByText('Bolt')
    expect(screen.queryByText('Assign products')).toBeNull()
    expect(screen.queryByLabelText('Select all loaded rows')).toBeNull()
  })
})
