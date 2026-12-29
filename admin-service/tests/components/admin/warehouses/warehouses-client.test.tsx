import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite, useHasScope: () => canWrite }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import WarehousesClient from '@admin/app/(admin)/admin/warehouses/WarehousesClient'
import { stubFetch, warehouse } from './_fetch'

describe('WarehousesClient', () => {
  beforeEach(() => {
    canWrite = true
    region = undefined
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

  it('takes the opening times from our own list', async () => {
    const calls = stubFetch({ 'GET /api/admin/warehouses': { warehouses: [warehouse()] }, 'PATCH /api/admin/warehouses/w1': { warehouse: { id: 'w1' } } })
    render(<WarehousesClient />)
    fireEvent.click(await screen.findByText('Edit'))
    const opens = screen.getByLabelText('Opens at')
    expect(opens.tagName).toBe('BUTTON')
    fireEvent.click(opens)
    fireEvent.click(screen.getByRole('option', { name: '09:15' }))
    fireEvent.click(screen.getByText('Save changes'))
    await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body).toMatchObject({ opens_at: '09:15' }))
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

  it('keeps the Indian town line and GSTIN label in an Indian store', async () => {
    stubFetch({ 'GET /api/admin/warehouses': { warehouses: [warehouse()] } })
    render(<WarehousesClient />)
    expect(await screen.findByText('Delhi, Delhi, 110001')).toBeTruthy()
    fireEvent.click(screen.getByText('Add warehouse'))
    expect(screen.getByLabelText('GSTIN')).toBeTruthy()
    expect(screen.queryByLabelText('Tax ID')).toBeNull()
  })

  it('writes a German warehouse in its country order and offers an optional tax ID', async () => {
    region = GERMANY
    const calls = stubFetch({
      'GET /api/admin/warehouses': { warehouses: [warehouse({ city: 'Berlin', state: 'Berlin', pincode: '10115', country: 'Germany' })] },
      'POST /api/admin/warehouses': { warehouse: { id: 'n' } },
    })
    render(<WarehousesClient />)
    expect(await screen.findByText('10115 Berlin')).toBeTruthy()
    fireEvent.click(screen.getByText('Add warehouse'))
    expect(screen.queryByLabelText('GSTIN')).toBeNull()
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Lager Nord' } })
    fireEvent.change(screen.getByLabelText('Postal code'), { target: { value: '20095' } })
    fireEvent.change(screen.getByLabelText('Tax ID'), { target: { value: 'DE123456789' } })
    fireEvent.click(screen.getAllByText('Add warehouse')[1])
    await waitFor(() => expect(calls.some(c => c.method === 'POST')).toBe(true))
    const body = calls.find(c => c.method === 'POST')!.body as Record<string, unknown>
    expect(body.gstin).toBe('DE123456789')
    expect(body.pincode).toBe('20095')
  })
})
