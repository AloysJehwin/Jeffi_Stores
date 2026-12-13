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

import RoutingClient from '@admin/app/(admin)/admin/warehouses/RoutingClient'
import { DEFAULT_ROUTING } from '@/lib/warehouses/types'
import { stubFetch } from './_fetch'

const mismatch = { id: 'o1', order_number: '1001', assigned_code: 'MAIN', suggested_code: 'BLR', suggested_warehouse_lines: 3, routable_lines: 5 }

describe('RoutingClient', () => {
  beforeEach(() => {
    canWrite = true
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('shows the settings and the orders to review', async () => {
    stubFetch({ 'GET /api/admin/warehouses/routing': { settings: DEFAULT_ROUTING, mismatches: [mismatch] } })
    render(<RoutingClient />)
    await screen.findByText('Order routing')
    expect(screen.getByText('Enough stock')).toBeTruthy()
    expect(screen.getByText('#1001')).toBeTruthy()
    expect(screen.getByText('3/5 items')).toBeTruthy()
  })

  it('saves changed settings', async () => {
    const calls = stubFetch({ 'GET /api/admin/warehouses/routing': { settings: DEFAULT_ROUTING, mismatches: [] }, 'PUT /api/admin/warehouses/routing': { settings: DEFAULT_ROUTING } })
    render(<RoutingClient />)
    fireEvent.click(await screen.findByRole('switch', { name: /Assign the warehouse automatically/ }))
    fireEvent.click(screen.getByText('Save settings'))
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')?.body).toMatchObject({ autoAssign: true }))
  })

  it('moves a tie-breaker down', async () => {
    const calls = stubFetch({ 'GET /api/admin/warehouses/routing': { settings: DEFAULT_ROUTING, mismatches: [] }, 'PUT /api/admin/warehouses/routing': { settings: DEFAULT_ROUTING } })
    render(<RoutingClient />)
    fireEvent.click(await screen.findByLabelText('Move Enough stock down'))
    fireEvent.click(screen.getByText('Save settings'))
    await waitFor(() => expect((calls.find(c => c.method === 'PUT')?.body as { tieBreakers: string[] }).tieBreakers).toEqual(['pincode', 'stock', 'default']))
  })

  it('uses the suggested warehouse in one click', async () => {
    const calls = stubFetch({ 'GET /api/admin/warehouses/routing': { settings: DEFAULT_ROUTING, mismatches: [mismatch] }, 'POST /api/admin/warehouses/assign': { assigned: 1, skipped: 0 } })
    render(<RoutingClient />)
    fireEvent.click(await screen.findByText('Use suggested'))
    await waitFor(() => expect(calls.find(c => c.url.endsWith('/assign'))?.body).toEqual({ orderIds: ['o1'], suggested: true }))
  })

  it('recomputes suggestions', async () => {
    const calls = stubFetch({ 'GET /api/admin/warehouses/routing': { settings: DEFAULT_ROUTING, mismatches: [] }, 'POST /api/admin/warehouses/routing/recompute': { recomputed: 4 } })
    render(<RoutingClient />)
    fireEvent.click(await screen.findByText('Recompute suggestions for open orders'))
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/recompute'))).toBe(true))
  })

  it('is read-only without write access', async () => {
    canWrite = false
    stubFetch({ 'GET /api/admin/warehouses/routing': { settings: DEFAULT_ROUTING, mismatches: [mismatch] } })
    render(<RoutingClient />)
    await screen.findByText('Order routing')
    expect(screen.queryByText('Save settings')).toBeNull()
    expect(screen.queryByText('Use suggested')).toBeNull()
  })
})
