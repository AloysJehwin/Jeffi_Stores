import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { asAdmin } from '../_support'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh }), usePathname: () => '/admin/orders', useSearchParams: () => new URLSearchParams() }))

import OrderGroupDialog from '@admin/app/(admin)/admin/orders/_components/OrderGroupDialog'
import { useOrderBulk } from '@admin/app/(admin)/admin/orders/_components/order-bulk'
import { nextTogether, splitForShipment, splitForStatus, statusBody, statusGroups, type GroupOrder } from '@admin/app/(admin)/admin/orders/_components/order-group'
import { SelectionBar } from '@/components/admin/kit/selection-bar'
import { ConfirmProvider } from '@/contexts/ConfirmContext'

const order = (id: string, over: Partial<GroupOrder> = {}): GroupOrder => ({ id, order_number: id.toUpperCase(), status: 'confirmed', payment_status: 'paid', source: 'online', ...over })
const reply = (body: object, ok = true) => ({ ok, status: ok ? 200 : 409, headers: new Headers({ 'content-type': 'application/json' }), json: async () => body, text: async () => JSON.stringify(body) })
const calls = () => vi.mocked(fetch).mock.calls.map(([url, init]) => ({ url: String(url), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined }))

beforeEach(() => {
  refresh.mockReset()
  vi.stubGlobal('fetch', vi.fn(async () => reply({ ok: true })))
})
afterEach(() => vi.unstubAllGlobals())

describe('what ticked orders can do together', () => {
  it('offers only the steps that need no answer to a customer', () => {
    expect(nextTogether('confirmed')).toEqual(['processing', 'cancelled'])
    expect(nextTogether('cancel_requested')).toEqual([])
    expect(nextTogether('delivered')).toEqual([])
  })

  it('leaves out marketplace orders, other statuses and payments that do not fit', () => {
    const rows = [order('a', { status: 'processing' }), order('b', { status: 'processing', payment_status: 'pending' }), order('c'), order('d', { source: 'flipkart', marketplace_order_id: 'm1' })]
    const { take, left } = splitForStatus(rows, 'processing', 'shipped')
    expect(take.map(o => o.id)).toEqual(['a'])
    expect(left.map(l => l.why)).toEqual(['payment', 'status', 'market'])
    expect(statusGroups(rows)).toEqual([{ status: 'processing', count: 2 }, { status: 'confirmed', count: 1 }])
  })

  it('ships confirmed and processing orders without a shipment', () => {
    const { take, left } = splitForShipment([order('a'), order('b', { status: 'processing', awb_number: '1' }), order('c', { status: 'delivered' })])
    expect(take.map(o => o.id)).toEqual(['a'])
    expect(left.map(l => l.why)).toEqual(['shipped', 'status'])
  })

  it('takes the cash of a delivered COD order as collected and sends no unchanged payment', () => {
    expect(statusBody(order('a', { payment_status: 'cod_pending' }), 'delivered')).toEqual({ status: 'delivered', payment_status: 'cod_collected' })
    expect(statusBody(order('a'), 'processing')).toEqual({ status: 'processing' })
  })
})

describe('the group dialog', () => {
  it('changes the orders one after the other and says which one was refused', async () => {
    vi.mocked(fetch).mockImplementation(async url => (String(url).endsWith('/b') ? reply({ error: 'Not enough stock' }, false) : reply({ ok: true })) as unknown as Response)
    const onClose = vi.fn()
    render(asAdmin(<OrderGroupDialog kind="status" rows={[order('a'), order('b'), order('c')]} checksBatches={false} onClose={onClose} />))
    fireEvent.click(screen.getByRole('button', { name: 'Change 3 orders' }))
    expect(await screen.findByText(/2 orders are now/)).toBeInTheDocument()
    expect(screen.getByText('Not enough stock')).toBeInTheDocument()
    expect(calls()).toEqual(['a', 'b', 'c'].map(id => ({ url: `/api/orders/${id}`, method: 'PATCH', body: { status: 'processing' } })))
    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Close' }).at(-1)!)
    expect(onClose).toHaveBeenCalledWith(true)
  })

  it('leaves an order whose batches have to be picked', async () => {
    vi.mocked(fetch).mockImplementation(async url => reply(String(url).includes('batches/available') ? { items: [{ id: 'i1' }], serialized_items: [] } : { ok: true }) as unknown as Response)
    render(asAdmin(<OrderGroupDialog kind="status" rows={[order('a')]} checksBatches onClose={vi.fn()} />))
    fireEvent.click(screen.getByRole('button', { name: 'Change 1 order' }))
    expect(await screen.findByText(/Pick its batches/)).toBeInTheDocument()
    expect(calls().some(c => c.method === 'PATCH')).toBe(false)
  })

  it('books a shipment each with the carrier and the pickup place shown', async () => {
    vi.mocked(fetch).mockImplementation(async url => {
      const u = String(url)
      if (u.includes('/providers')) return reply({ providers: [{ id: 'delhivery', label: 'Delhivery', state: 'own' }], defaultProvider: 'delhivery' }) as unknown as Response
      if (u.includes('/pickup-locations')) return reply({ locations: [{ name: 'Main' }] }) as unknown as Response
      return reply({ awb: '123' }) as unknown as Response
    })
    render(asAdmin(<OrderGroupDialog kind="shipment" rows={[order('a'), order('b', { awb_number: '9' })]} checksBatches={false} onClose={vi.fn()} />))
    expect(screen.getByText('Already has a shipment')).toBeInTheDocument()
    await waitFor(() => expect(calls()).toHaveLength(2))
    fireEvent.click(screen.getByRole('button', { name: 'Create 1 shipment' }))
    expect(await screen.findByText('1 shipment created.')).toBeInTheDocument()
    expect(calls().at(-1)).toEqual({ url: '/api/admin/orders/a/create-shipment', method: 'POST', body: { pickupLocation: 'Main', provider: 'delhivery' } })
  })
})

describe('the bar over the list', () => {
  function Bar({ rows, clear }: { rows: GroupOrder[]; clear: () => void }) {
    const own = useOrderBulk(false)
    return <><SelectionBar actions={own.actions} rows={rows} total={9} clear={clear} below={false} />{own.dialog}</>
  }

  it('keeps the ticks when the dialog is cancelled, and offers nothing for marketplace orders alone', async () => {
    const clear = vi.fn()
    const { rerender } = render(asAdmin(<ConfirmProvider><Bar rows={[order('a')]} clear={clear} /></ConfirmProvider>))
    fireEvent.click(screen.getByRole('button', { name: 'Change status' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(clear).not.toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()
    rerender(asAdmin(<ConfirmProvider><Bar rows={[order('m', { source: 'flipkart', marketplace_order_id: 'm1' })]} clear={clear} /></ConfirmProvider>))
    expect(screen.queryByRole('button', { name: 'Change status' })).toBeNull()
  })
})
