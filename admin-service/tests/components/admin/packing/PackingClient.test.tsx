import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const replace = vi.fn()
let params = new URLSearchParams()
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }), usePathname: () => '/admin/orders/packing', useSearchParams: () => params }))
vi.mock('@/components/admin/scan/CameraScanner', () => ({ CameraScanDialog: () => null }))

const scanSpy = vi.fn()
const bench = vi.hoisted(() => ({ opened: null as string | null }))
vi.mock('@admin/app/(admin)/admin/orders/packing/BenchView', async () => {
  const React = await import('react')
  function BenchStub({ registerScan, warehouseId, openOrderId }: any) {
    React.useEffect(() => {
      registerScan(scanSpy)
      return () => registerScan(null)
    }, [registerScan])
    bench.opened = openOrderId
    return React.createElement('div', null, `bench ${warehouseId}`)
  }
  return { default: BenchStub }
})
vi.mock('@admin/app/(admin)/admin/orders/packing/DispatchView', () => ({ default: () => <div>dispatch view</div> }))
vi.mock('@admin/app/(admin)/admin/orders/packing/HoldsView', () => ({ default: () => <div>holds view</div> }))
vi.mock('@admin/app/(admin)/admin/orders/packing/PackingOverview', () => ({ default: ({ warehouseId, onOpen }: any) => <button onClick={() => onOpen('hold')}>overview {warehouseId}</button> }))
vi.mock('@admin/app/(admin)/admin/orders/packing/PackagingView', () => ({ default: () => <div>packaging view</div> }))
vi.mock('@admin/app/(admin)/admin/orders/packing/SettingsView', () => ({ default: () => <div>settings view</div> }))
vi.mock('@admin/app/(admin)/admin/orders/packing/bench-scan', () => ({ classifyScan: vi.fn(async () => ({ kind: 'order', orderId: 'o9', orderNumber: 'ORD-9' })) }))

import PackingClient from '@admin/app/(admin)/admin/orders/packing/PackingClient'

const WAREHOUSES = [
  { id: 'w1', code: 'MAIN', name: 'Main', isDefault: true },
  { id: 'w2', code: 'EAST', name: 'East hub', isDefault: false },
]

describe('PackingClient', () => {
  beforeEach(() => {
    params = new URLSearchParams()
    window.localStorage.clear()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ warehouses: WAREHOUSES }))))
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('opens the bench for the default warehouse under the standard page header', async () => {
    render(<PackingClient />)
    expect(await screen.findByText('bench w1')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1, name: 'Packing station' })).toBeTruthy()
    expect(screen.getByText('Pack outgoing orders, seal the box and hand parcels to the courier.')).toBeTruthy()
    expect(screen.getAllByRole('tab').map(x => x.textContent)).toEqual(['Overview', 'Bench', 'Dispatch', 'On hold', 'Packaging', 'Settings'])
    expect(screen.getByRole('button', { name: /Main/ })).toBeTruthy()
    expect(screen.getByPlaceholderText('Scan order, AWB, SKU or bin')).toBeTruthy()
  })

  it('remembers the warehouse picked from the inline list', async () => {
    render(<PackingClient />)
    await screen.findByText('bench w1')
    fireEvent.click(screen.getByRole('button', { name: /Main/ }))
    fireEvent.click(screen.getByRole('button', { name: /East hub/ }))
    expect(await screen.findByText('bench w2')).toBeTruthy()
    expect(window.localStorage.getItem('packing.warehouse')).toBe('w2')
  })

  it('restores the remembered warehouse', async () => {
    window.localStorage.setItem('packing.warehouse', 'w2')
    render(<PackingClient />)
    expect(await screen.findByText('bench w2')).toBeTruthy()
  })

  it('hands a typed or wedge-scanned code to the active view on Enter', async () => {
    render(<PackingClient />)
    await screen.findByText('bench w1')
    const input = screen.getByPlaceholderText('Scan order, AWB, SKU or bin') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'ORD-1042' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(scanSpy).toHaveBeenCalledWith('ORD-1042'))
    expect(input.value).toBe('')
  })

  it.each([
    ['overview', 'overview w1'],
    ['dispatch', 'dispatch view'],
    ['hold', 'holds view'],
    ['packaging', 'packaging view'],
    ['settings', 'settings view'],
  ])('shows the %s view from ?view=', async (view, text) => {
    params = new URLSearchParams({ view })
    render(<PackingClient />)
    expect(await screen.findByText(text)).toBeTruthy()
  })

  it('switches tabs and reaches settings as the last tab', async () => {
    render(<PackingClient />)
    await screen.findByText('bench w1')
    fireEvent.click(screen.getByRole('tab', { name: 'Dispatch' }))
    expect(replace).toHaveBeenCalledWith('/admin/orders/packing?view=dispatch', { scroll: false })
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }))
    expect(replace).toHaveBeenLastCalledWith('/admin/orders/packing?view=settings', { scroll: false })
  })

  it('lets the overview jump to a tab', async () => {
    params = new URLSearchParams({ view: 'overview' })
    render(<PackingClient />)
    fireEvent.click(await screen.findByText('overview w1'))
    expect(replace).toHaveBeenCalledWith('/admin/orders/packing?view=hold', { scroll: false })
  })

  it('jumps to the bench when an order is scanned on another view', async () => {
    params = new URLSearchParams({ view: 'hold' })
    render(<PackingClient />)
    await screen.findByText('holds view')
    const input = screen.getByPlaceholderText('Scan order, AWB, SKU or bin')
    fireEvent.change(input, { target: { value: 'ORD-9' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin/orders/packing', { scroll: false }))
  })

  it('says so when there is no warehouse', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ warehouses: [] }))))
    render(<PackingClient />)
    expect(await screen.findByText(/No active warehouse/)).toBeTruthy()
  })
})
