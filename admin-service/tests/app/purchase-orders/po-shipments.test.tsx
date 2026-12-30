import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

import { AdminScopesProvider } from '@/contexts/AdminScopesContext'
import { ConfirmProvider } from '@/contexts/ConfirmContext'
import { ToastProvider } from '@/contexts/ToastContext'
import POShipments from '@admin/app/(admin)/admin/purchase-orders/_components/POShipments'
import { valuesOf } from '@admin/app/(admin)/admin/purchase-orders/_components/POShipmentDialog'
import SupplierShipments from '@admin/app/(admin)/admin/suppliers/_components/SupplierShipments'

const fetchMock = vi.fn()
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }))
const sent = (method: string) => fetchMock.mock.calls.filter(c => (c[1]?.method ?? 'GET') === method)

const SHIP = {
  id: 's1', seq: 1, mode: 'courier', carrier_name: 'FastShip', tracking_number: 'AB12', tracking_url: 'https://t.example/{number}',
  vehicle_number: null, driver_name: null, eway_bill_no: null, dispatched_on: '2026-12-20', expected_on: '2026-12-25', parcels: 2,
  weight_kg: '3.5', note: null, status: 'in_transit', needs_attention: false, created_by: 'supplier', received_at: null, cancelled_at: null,
  items: [{ po_item_id: 'i1', quantity: '6' }],
  documents: [{ id: 'd1', kind: 'invoice', file_name: 'inv.pdf' }],
  events: [{ id: 'e1', kind: 'status', status: 'in_transit', location: 'Hub', note: null, happened_at: '2026-12-21T10:00:00Z', source: 'supplier' }],
}
const DATA = { status: 'partial', today: '2026-12-30', shipments: [SHIP], lines: [{ po_item_id: 'i1', ordered: 10, left: 4 }] }
const LINES = [{ id: 'i1', name: 'Widget', unit: 'box' }]

function mount(canWrite = true, onReceive = vi.fn()) {
  render(
    <ToastProvider>
      <ConfirmProvider>
        <AdminScopesProvider role="staff" scopes={['inventory:read', ...(canWrite ? ['inventory:write'] : [])]}>
          <POShipments poId="po1" lines={LINES} india onReceive={onReceive} />
        </AdminScopesProvider>
      </ConfirmProvider>
    </ToastProvider>
  )
  return onReceive
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('purchase order shipments panel', () => {
  it('shows a shipment with its tracking link, paper, timeline and late mark', async () => {
    fetchMock.mockImplementation(() => json(DATA))
    mount()
    const link = await screen.findByRole('link', { name: /AB12/ })
    expect(link.getAttribute('href')).toBe('https://t.example/AB12')
    // A long number breaks inside the card instead of running out of it.
    expect(link.closest('dd')?.className).toContain('[overflow-wrap:anywhere]')
    expect(link.closest('dl')?.parentElement?.className).toContain('grid-cols-1')
    expect(screen.getByRole('link', { name: /inv\.pdf/ }).getAttribute('href')).toBe('/api/admin/inventory/po/po1/shipments/s1/documents/d1')
    expect(screen.getByText('Late')).toBeTruthy()
    expect(screen.getByText('From the supplier')).toBeTruthy()
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/admin/inventory/po/po1/shipments')
  })

  it('opens receiving with the quantities the shipment carries', async () => {
    fetchMock.mockImplementation(() => json(DATA))
    const onReceive = mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Receive this shipment' }))
    expect(onReceive).toHaveBeenCalledWith({ id: 's1', seq: 1, items: [{ po_item_id: 'i1', quantity: 6 }] })
  })

  it('shows no actions without write access', async () => {
    fetchMock.mockImplementation(() => json(DATA))
    mount(false)
    await screen.findByRole('link', { name: /AB12/ })
    expect(screen.queryByRole('button', { name: 'Receive this shipment' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add shipment' })).toBeNull()
  })

  it('adds a shipment, showing the server’s field errors until it is right', async () => {
    let posts = 0
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return ++posts === 1 ? json({ errors: { carrier_name: 'carrierNeeded' } }, 400) : json({ id: 's2' }, 201)
      return json(DATA)
    })
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Add shipment' }))
    fireEvent.change(await screen.findByLabelText('Quantity of Widget'), { target: { value: '4' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Please name the courier or transporter.')).toBeTruthy()
    const first = JSON.parse(String(sent('POST')[0][1].body))
    expect(String(sent('POST')[0][0])).toBe('/api/admin/inventory/po/po1/shipments')
    expect(first).toMatchObject({ mode: 'courier', lines: [{ po_item_id: 'i1', quantity: '4' }] })
    fireEvent.change(screen.getByLabelText('Courier or transporter'), { target: { value: 'FastShip' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByText('Please name the courier or transporter.')).toBeNull())
    expect(JSON.parse(String(sent('POST')[1][1].body)).carrier_name).toBe('FastShip')
  })

  it('records a status on a shipment', async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => (init?.method === 'POST' ? json({ status: 'delivered' }) : json(DATA)))
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Update status' }))
    fireEvent.change(await screen.findByLabelText('Where'), { target: { value: 'Gate 2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save status' }))
    await waitFor(() => expect(sent('POST').length).toBe(1))
    expect(String(sent('POST')[0][0])).toBe('/api/admin/inventory/po/po1/shipments/s1/status')
    expect(JSON.parse(String(sent('POST')[0][1].body))).toMatchObject({ status: 'in_transit', location: 'Gate 2' })
  })

  it('fills the correction form from the shipment', () => {
    expect(valuesOf(SHIP)).toMatchObject({ mode: 'courier', carrier_name: 'FastShip', parcels: '2', note: '', qty_i1: '6' })
    expect(valuesOf(null)).toEqual({ mode: 'courier' })
  })
})

describe('supplier shipments', () => {
  it('lists on-the-way and late counts per supplier', async () => {
    fetchMock.mockImplementation(() => json({ shipments: [{ ...SHIP, po_id: 'po1', po_number: 'PO-1', late: true }], suppliers: [{ supplier_id: 'sp1', supplier_name: 'Acme Supplies', on_the_way: 3, late: 1 }] }))
    render(<SupplierShipments />)
    expect(await screen.findByText('On the way: 3')).toBeTruthy()
    expect(screen.getByText('Late: 1')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Acme Supplies' }).getAttribute('href')).toContain('/admin/suppliers/sp1/view')
  })

  it('lists one supplier’s shipments with a link to the order', async () => {
    fetchMock.mockImplementation(() => json({ shipments: [{ ...SHIP, po_id: 'po1', po_number: 'PO-1', late: true }], suppliers: [] }))
    render(<SupplierShipments supplierId="sp1" />)
    expect((await screen.findByRole('link', { name: 'PO-1' })).getAttribute('href')).toContain('/admin/purchase-orders?tab=orders&po=po1')
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/admin/inventory/po/shipments?supplier_id=sp1')
  })

  it('draws nothing while nothing is on the way', async () => {
    fetchMock.mockImplementation(() => json({ shipments: [], suppliers: [] }))
    const { container } = render(<SupplierShipments />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(container.textContent).toBe('')
  })
})
