import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react'
const scopes = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => scopes.canWrite, useHasScope: () => scopes.canWrite, RequireWrite: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => async () => false }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import { ToastProvider } from '@/contexts/ToastContext'
import DispatchView from '@admin/app/(admin)/admin/orders/packing/DispatchView'

const row = (o: Record<string, unknown>) => ({ sessionId: 's1', orderId: 'o1', orderNumber: 'ORD-1', orderStatus: 'processing', customerName: 'Asha', city: 'Pune', warehouseId: 'w1', warehouseName: 'Main', provider: 'delhivery', awbs: [], packageCount: 1, weightGrams: 900, packedAt: '2026-12-12T05:00:00Z', packerName: 'Pat', stage: 'packed', ...o })
let rows: any[] = []
let calls: { url: string; method: string; body?: any }[] = []
const open = vi.fn()

let scan: ((c: string) => Promise<void> | void) | null = null
const mount = () => render(<ToastProvider><DispatchView warehouseId="w1" registerScan={f => (scan = f)} /></ToastProvider>)

describe('DispatchView', () => {
  beforeEach(() => {
    calls = []
    rows = []
    vi.stubGlobal('open', open)
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, method: init.method ?? 'GET', body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined })
      return new Response(JSON.stringify(url.includes('/dispatch') ? { rows } : url.includes('/book') ? { awb: '111222333444' } : {}))
    }))
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
    region = undefined
  })

  it('puts each parcel in its column, grouped by provider and warehouse', async () => {
    rows = [row({}), row({ sessionId: 's2', orderNumber: 'ORD-2', stage: 'labelled', awbs: ['222'] }), row({ sessionId: 's3', orderNumber: 'ORD-3', stage: 'handed_over', awbs: ['333'] })]
    mount()
    expect(await screen.findAllByText('ORD-1')).toBeTruthy()
    for (const col of ['Packed', 'Labelled', 'Awaiting pickup', 'Handed over']) expect(screen.getByRole('heading', { name: new RegExp(col) })).toBeTruthy()
    expect(screen.getAllByText('delhivery · Main').length).toBeGreaterThan(0)
    expect(screen.getByText('No AWB yet')).toBeTruthy()
  })

  it('books an unbooked parcel', async () => {
    rows = [row({})]
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Book' }))
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/book') && c.method === 'POST')).toBe(true))
    expect(await screen.findByText('Booked 111222333444')).toBeTruthy()
  })

  it('prints the label, then marks the parcel labelled', async () => {
    rows = [row({ awbs: ['111'] })]
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Print label' }))
    await waitFor(() => expect(calls.find(c => c.url.endsWith('/stage'))?.body).toEqual({ stage: 'labelled' }))
    expect(open).toHaveBeenCalledWith('/api/admin/orders/o1/shipping-label?size=4R&print=1', '_blank')
  })

  it("lets a parcel of the store's own carrier go straight on: no label to print", async () => {
    rows = [row({ awbs: ['BD1'], ownCarrier: true })]
    mount()
    expect(await screen.findByRole('button', { name: 'Hand over' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Print label' })).toBeNull()
  })

  it('hands over, then moves the order to shipped', async () => {
    rows = [row({ stage: 'awaiting_pickup', awbs: ['111'] })]
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Hand over' }))
    await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ status: 'shipped' }))
    expect(calls.find(c => c.url.endsWith('/stage'))!.body).toEqual({ stage: 'handed_over' })
  })

  it('does not PATCH an order that is already shipped', async () => {
    rows = [row({ stage: 'awaiting_pickup', awbs: ['111'], orderStatus: 'shipped' })]
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Hand over' }))
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/stage'))).toBe(true))
    expect(calls.some(c => c.method === 'PATCH')).toBe(false)
  })

  it('hands a parcel over when its AWB is scanned in scan mode only', async () => {
    rows = [row({ stage: 'labelled', awbs: ['111222333444'] })]
    mount()
    await screen.findAllByText('ORD-1')
    await act(async () => { await scan!('111222333444') })
    expect(calls.some(c => c.url.endsWith('/stage'))).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: /Scan to hand over/ }))
    await act(async () => { await scan!('111222333444') })
    await waitFor(() => expect(calls.find(c => c.url.endsWith('/stage'))?.body).toEqual({ stage: 'handed_over' }))
  })

  it('says when a scanned code matches no parcel', async () => {
    mount()
    await waitFor(() => expect(scan).toBeTruthy())
    await act(async () => { await scan!('nope') })
    expect(await screen.findByText('No parcel for nope in dispatch')).toBeTruthy()
  })

  it('abroad offers Add tracking with the order dialog instead of booking, and no courier name', async () => {
    region = GERMANY
    rows = [row({ provider: null }), row({ sessionId: 's2', orderNumber: 'ORD-2', stage: 'labelled', awbs: ['DHL1'] })]
    mount()
    expect(await screen.findAllByText('ORD-1')).toBeTruthy()
    expect(screen.getByText('No tracking number yet')).toBeTruthy()
    expect(screen.queryByText('delhivery · Main')).toBeNull()
    expect(screen.getAllByText('Main').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Book' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Add tracking' }))
    expect(await screen.findByLabelText(/Tracking number/)).toBeTruthy()
    expect(calls.some(c => c.url.endsWith('/book'))).toBe(false)
  })

  it('abroad hands a packed parcel over with no label step', async () => {
    region = GERMANY
    rows = [row({ provider: null, awbs: ['DHL1'] })]
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Hand over' }))
    await waitFor(() => expect(calls.find(c => c.url.endsWith('/stage'))?.body).toEqual({ stage: 'handed_over' }))
    expect(screen.queryByRole('button', { name: 'Print label' })).toBeNull()
    expect(screen.queryByRole('heading', { name: /Labelled/ })).toBeNull()
  })
})
