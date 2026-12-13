import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite, useHasScope: () => canWrite }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ label, value, options, onChange }: { label?: string; value?: string; options: { value: string; label: string }[]; onChange?: (v: string) => void }) => (
    <select aria-label={label} value={value} onChange={e => onChange?.(e.target.value)}>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))
vi.mock('@/components/ui/DatePicker', () => ({
  default: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => <input aria-label="date" value={value} onChange={e => onChange(e.target.value)} />,
}))

import PickupsClient from '@admin/app/(admin)/admin/warehouses/PickupsClient'
import { stubFetch, warehouse } from './_fetch'

const order = { id: 'o1', order_number: '1001', awb_number: 'AWB1', status: 'processing', created_at: '', customer_name: 'A', city: 'Delhi', state: 'Delhi', postal_code: '110001' }
const pickup = { id: 'pk1', pickup_id: 'P-1', pickup_date: '2026-12-20', awb_count: 2, awbs: ['A', 'B'], pickup_status: 'pending', pickup_slot: '14:00', package_count: 2, cancelled_at: null, warehouse_id: 'w1', created_at: '' }
const routes = { 'GET /api/admin/warehouses?active=1': { warehouses: [warehouse()] }, 'GET /api/admin/warehouses/pickups': { pickups: [pickup], orders: [order] } }

describe('PickupsClient', () => {
  beforeEach(() => {
    canWrite = true
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('loads the default warehouse with its orders and history', async () => {
    const calls = stubFetch(routes)
    render(<PickupsClient />)
    await screen.findByText('#1001')
    expect(calls.some(c => c.url.includes('pickups?warehouseId=w1'))).toBe(true)
    expect(screen.getByText('P-1')).toBeTruthy()
    expect(screen.getByText('Pending')).toBeTruthy()
    expect(screen.getByText('The delivery provider has no cancel option: cancelling only removes the request here.')).toBeTruthy()
  })

  it('requests a pickup for the ticked orders with slot and package count', async () => {
    const calls = stubFetch({ ...routes, 'POST /api/admin/warehouses/pickups': { ok: true, orderCount: 1 } })
    render(<PickupsClient />)
    await screen.findByText('#1001')
    fireEvent.change(screen.getByLabelText('Packages'), { target: { value: '3' } })
    fireEvent.click(screen.getByText('Request pickup (1)'))
    await waitFor(() => expect(calls.find(c => c.method === 'POST' && c.url.endsWith('/pickups'))?.body).toMatchObject({ warehouseId: 'w1', orderIds: ['o1'], slot: '14:00', packageCount: 3 }))
  })

  it('reschedules inline and cancels', async () => {
    const calls = stubFetch({ ...routes, 'PATCH /api/admin/warehouses/pickups/pk1': { ok: true }, 'DELETE /api/admin/warehouses/pickups/pk1': { ok: true } })
    render(<PickupsClient />)
    fireEvent.click(await screen.findByText('Reschedule'))
    fireEvent.click(screen.getByText('Reschedule pickup'))
    await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body).toMatchObject({ date: '2026-12-20', slot: '14:00' }))
    fireEvent.click(await screen.findByText('Cancel'))
    await waitFor(() => expect(calls.some(c => c.method === 'DELETE')).toBe(true))
  })

  it('polls statuses', async () => {
    const calls = stubFetch({ ...routes, 'POST /api/admin/warehouses/pickups/poll': { checked: 1, updated: 0 } })
    render(<PickupsClient />)
    fireEvent.click(await screen.findByText('Check pickup status'))
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/poll'))).toBe(true))
  })

  it('has no request or cancel controls without write access', async () => {
    canWrite = false
    stubFetch(routes)
    render(<PickupsClient />)
    await screen.findByText('#1001')
    expect(screen.queryByText('Request pickup (1)')).toBeNull()
    expect(screen.queryByText('Cancel')).toBeNull()
    expect(screen.queryByText('Check pickup status')).toBeNull()
  })
})
