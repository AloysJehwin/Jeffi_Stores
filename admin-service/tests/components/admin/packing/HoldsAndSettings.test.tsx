import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
const scopes = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => scopes.canWrite, useHasScope: () => scopes.canWrite }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import HoldsView from '@admin/app/(admin)/admin/orders/packing/HoldsView'
import SettingsView from '@admin/app/(admin)/admin/orders/packing/SettingsView'

let calls: { url: string; method: string; body?: any }[] = []
let responses: Record<string, unknown> = {}
const install = () =>
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    calls.push({ url, method, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined })
    const key = Object.keys(responses).find(k => url.includes(k))
    return new Response(JSON.stringify(key ? responses[key] : {}))
  }))

const WH = [{ id: 'w1', code: 'MAIN', name: 'Main', isDefault: true }, { id: 'w2', code: 'EAST', name: 'East hub', isDefault: false }]
const hold = { sessionId: 's1', orderId: 'o1', orderNumber: 'ORD-1', customerName: 'Asha', warehouseId: 'w1', warehouseName: 'Main', reason: 'short', note: 'bin empty', packerName: 'Pat', taskId: 't1', heldAt: '', ageMinutes: 90 }

describe('HoldsView', () => {
  beforeEach(() => {
    calls = []
    responses = { '/holds': { rows: [hold] } }
    install()
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('lists the reason, note, age, packer and task link', async () => {
    render(<HoldsView warehouseId="w1" warehouses={WH} />)
    expect(await screen.findByText('Short stock')).toBeTruthy()
    expect(screen.getByText('bin empty')).toBeTruthy()
    expect(screen.getByText('held 1h')).toBeTruthy()
    expect(screen.getByText('by Pat')).toBeTruthy()
    expect((screen.getByRole('link', { name: 'Task' }) as HTMLAnchorElement).getAttribute('href')).toBe('/admin/tasks')
  })

  it('releases to the bench', async () => {
    render(<HoldsView warehouseId="w1" warehouses={WH} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Release to bench' }))
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/sessions/s1/hold') && c.method === 'DELETE')).toBe(true))
  })

  it('reassigns through an inline list of the other warehouses', async () => {
    render(<HoldsView warehouseId="w1" warehouses={WH} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Reassign warehouse' }))
    expect(screen.queryByRole('button', { name: 'Main' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'East hub' }))
    await waitFor(() => expect(calls.find(c => c.url.endsWith('/reassign'))?.body).toEqual({ warehouseId: 'w2' }))
  })

  it('asks twice before cancelling the session', async () => {
    render(<HoldsView warehouseId="w1" warehouses={WH} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel session' }))
    expect(calls.some(c => c.method === 'DELETE')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm cancel' }))
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/sessions/s1') && c.method === 'DELETE')).toBe(true))
  })

  it('offers no hold actions without packing write', async () => {
    scopes.canWrite = false
    render(<HoldsView warehouseId="w1" warehouses={WH} />)
    expect(await screen.findByText('bin empty')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Release to bench' })).toBeNull()
    scopes.canWrite = true
  })

  it('shows an empty state', async () => {
    responses = { '/holds': { rows: [] } }
    render(<HoldsView warehouseId="w1" warehouses={WH} />)
    expect(await screen.findByText('Nothing on hold.')).toBeTruthy()
  })
})

describe('SettingsView', () => {
  const settings = { requireBox: true, requireWeight: true, requireSealedPhoto: false, scanEachUnit: false, autoBookOnSeal: false, autoPrintLabel: false, weightTolerancePct: 15 }

  beforeEach(() => {
    calls = []
    responses = { '/settings': { settings } }
    install()
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('saves a toggled setting', async () => {
    render(<SettingsView />)
    fireEvent.click(await screen.findByRole('checkbox', { name: /Require a proof photo/ }))
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')?.body).toEqual({ ...settings, requireSealedPhoto: true }))
  })

  it('offers booking on seal and the label after it in India', async () => {
    render(<SettingsView />)
    expect(await screen.findByRole('checkbox', { name: /Book the shipment on seal/ })).toBeTruthy()
    expect(screen.getByText('Opens the shipping label after a successful booking.')).toBeTruthy()
  })

  it('shows neither abroad, where nothing is booked', async () => {
    region = GERMANY
    render(<SettingsView />)
    expect(await screen.findByRole('checkbox', { name: /Require a proof photo/ })).toBeTruthy()
    expect(screen.queryByRole('checkbox', { name: /Book the shipment on seal/ })).toBeNull()
    expect(screen.queryByText('Opens the shipping label after a successful booking.')).toBeNull()
    region = undefined
  })
})
