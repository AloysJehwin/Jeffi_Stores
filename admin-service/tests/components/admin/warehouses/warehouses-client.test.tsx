import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite, useHasScope: () => canWrite }))

import WarehousesClient from '@admin/app/(admin)/admin/warehouses/WarehousesClient'
import { stubFetch, warehouse } from './_fetch'

describe('WarehousesClient', () => {
  beforeEach(() => {
    canWrite = true
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('lists warehouses with code, default badge, sync pill and counts', async () => {
    stubFetch({ 'GET /api/admin/warehouses': { warehouses: [warehouse(), warehouse({ id: 'w2', code: 'BLR', name: 'Bengaluru', is_default: false, providers: [] })] } })
    render(<WarehousesClient />)
    await screen.findByText('MAIN')
    expect(screen.getByText('Default')).toBeTruthy()
    expect(screen.getByText('Delhivery: synced')).toBeTruthy()
    expect(screen.getByText('BLR')).toBeTruthy()
    expect(screen.getAllByText('3 products, 2 open orders, 1 shelf locations').length).toBeGreaterThan(0)
  })

  it('hides actions without write access', async () => {
    canWrite = false
    stubFetch({ 'GET /api/admin/warehouses': { warehouses: [warehouse()] } })
    render(<WarehousesClient />)
    await screen.findByText('MAIN')
    expect(screen.queryByText('Add warehouse')).toBeNull()
    expect(screen.queryByText('Edit')).toBeNull()
  })

  it('re-syncs a warehouse', async () => {
    const calls = stubFetch({ 'GET /api/admin/warehouses': { warehouses: [warehouse()] }, 'POST /api/admin/warehouses/w1/sync': { providers: [] } })
    render(<WarehousesClient />)
    fireEvent.click(await screen.findByText('Re-sync'))
    await waitFor(() => expect(calls.some(c => c.method === 'POST' && c.url.endsWith('/w1/sync'))).toBe(true))
  })

  it('validates the inline form before posting', async () => {
    const calls = stubFetch({ 'GET /api/admin/warehouses': { warehouses: [] } })
    render(<WarehousesClient />)
    fireEvent.click(await screen.findByText('Add warehouse'))
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'North' } })
    fireEvent.change(screen.getByLabelText('Pincode'), { target: { value: '12' } })
    fireEvent.click(screen.getAllByText('Add warehouse')[1])
    expect(await screen.findByText('Pincode must be 6 digits.')).toBeTruthy()
    expect(calls.some(c => c.method === 'POST')).toBe(false)
  })

  it('creates a warehouse from the inline form', async () => {
    const calls = stubFetch({ 'GET /api/admin/warehouses': { warehouses: [] }, 'POST /api/admin/warehouses': { warehouse: { id: 'n' } } })
    render(<WarehousesClient />)
    fireEvent.click(await screen.findByText('Add warehouse'))
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'North' } })
    fireEvent.change(screen.getByLabelText('Pincode'), { target: { value: '110001' } })
    fireEvent.click(screen.getAllByText('Add warehouse')[1])
    await waitFor(() => expect(calls.find(c => c.method === 'POST')?.body).toMatchObject({ name: 'North', pincode: '110001' }))
  })

  it('locks the code once shelf labels use it', async () => {
    stubFetch({ 'GET /api/admin/warehouses': { warehouses: [warehouse({ code_locked: true })] } })
    render(<WarehousesClient />)
    fireEvent.click(await screen.findByText('Edit'))
    expect((screen.getByLabelText('Code') as HTMLInputElement).disabled).toBe(true)
    expect(screen.getByText('Locked: shelf labels already use this code.')).toBeTruthy()
  })

  it('asks twice before deleting a non-default warehouse', async () => {
    const calls = stubFetch({ 'GET /api/admin/warehouses': { warehouses: [warehouse({ id: 'w2', is_default: false, code: 'BLR' })] } })
    render(<WarehousesClient />)
    fireEvent.click(await screen.findByText('Delete'))
    expect(calls.some(c => c.method === 'DELETE')).toBe(false)
    fireEvent.click(screen.getByText('Confirm delete'))
    await waitFor(() => expect(calls.some(c => c.method === 'DELETE' && c.url.endsWith('/w2'))).toBe(true))
  })
})
