import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asAdmin } from '../_support'

const nav = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }
vi.mock('next/navigation', () => ({ useRouter: () => nav, usePathname: () => '/admin/purchase-orders', useSearchParams: () => new URLSearchParams('tab=orders') }))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/hooks/useDraftLock', async orig => ({ ...(await orig<any>()), useDraftLock: () => ({ readOnly: false, holder: null, watchers: [], requests: [] }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn(async () => true), usePrompt: () => vi.fn() }))

import PurchaseOrdersTab from '@admin/app/(admin)/admin/purchase-orders/_components/PurchaseOrdersTab'

const PO = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const line = { id: 'l1', product_id: 'p1', product_name: 'Mug — Blue', quantity: '10', quantity_received: '0', unit_cost: '95.00', purchase_unit_factor: '1', tax_rate: '12', sku: 'MUG' }
let draft: object | null
let items: object[]
const received = vi.fn<(body: any) => void>()

const answer = (body: unknown) => ({ ok: true, status: 200, json: async () => body })
beforeEach(() => {
  draft = null
  items = [line]
  received.mockClear()
  showToast.mockClear()
  localStorage.clear()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/receive')) received(JSON.parse(String(init?.body)))
      if (url.includes('/receive/draft')) return answer({ draft })
      if (url.includes('/shelving/warehouses')) return answer({ warehouses: [{ id: 'w1', name: 'Main hall', code: 'MH' }] })
      if (url.endsWith(`/inventory/po/${PO}/shipments`)) return answer({ status: 'sent', today: '2026-12-30', shipments: [], lines: [] })
      if (url.includes(`/inventory/po/${PO}`)) return answer({ purchase_order: { id: PO, po_number: 'PO-1', status: 'sent', supplier_name: 'Paper Mill' }, items, grns: [] })
      return answer({ purchase_orders: [], locations: [], categories: [], total: 0 })
    })
  )
})

async function openReceipt() {
  render(asAdmin(<PurchaseOrdersTab initialPO={PO} />))
  fireEvent.click((await screen.findAllByRole('button', { name: 'Record Receipt' }))[0])
  await screen.findByText('Receive Goods — PO-1')
  return { qty: () => screen.getAllByRole('spinbutton')[0], cost: () => screen.getAllByRole('spinbutton')[1], confirm: () => fireEvent.click(screen.getByRole('button', { name: 'Confirm Receipt' })) }
}

describe('receiving goods', () => {
  it('asks for an emptied cost, and takes a 0 for free goods', async () => {
    const form = await openReceipt()
    fireEvent.change(form.cost(), { target: { value: '' } })
    form.confirm()
    expect(showToast).toHaveBeenLastCalledWith('Unit cost required for: Mug — Blue (0 if it was free)', 'error')
    expect(received).not.toHaveBeenCalled()
    fireEvent.change(form.cost(), { target: { value: '0' } })
    form.confirm()
    await waitFor(() => expect(received).toHaveBeenCalledWith(expect.objectContaining({ items: [expect.objectContaining({ quantity_received: 10, unit_cost: 0 })] })))
  })

  it('says what is missing when nothing was typed as received', async () => {
    const form = await openReceipt()
    fireEvent.change(form.qty(), { target: { value: '0' } })
    form.confirm()
    expect(showToast).toHaveBeenLastCalledWith('Enter the quantity received for at least one item', 'error')
    expect(received).not.toHaveBeenCalled()
  })

  it('names a serial number that was typed twice, and sends nothing', async () => {
    items = [{ ...line, quantity: '3', serialized: true }]
    draft = { line_items: [{ id: 'l1', receive_qty: '3', serial_numbers: ['RAD-1', 'RAD-1 ', 'RAD-3'] }] }
    const form = await openReceipt()
    await screen.findByDisplayValue('RAD-3')
    form.confirm()
    expect(showToast).toHaveBeenLastCalledWith('Serial RAD-1 already scanned', 'error')
    expect(received).not.toHaveBeenCalled()
  })

  it('takes the later of the two saved receipts, on the server or in this browser', async () => {
    draft = { line_items: [{ id: 'l1', receive_qty: '4' }], updated_at: '2026-12-26T10:00:00Z' }
    const here = (savedAt: string) => localStorage.setItem(`po_receive_draft:${PO}`, JSON.stringify({ items: [{ id: 'l1', receive_qty: '7' }], savedAt: Date.parse(savedAt) }))
    here('2026-12-26T09:59:00Z')
    const older = await openReceipt()
    await waitFor(() => expect((older.qty() as HTMLInputElement).value).toBe('4'))
    cleanup()
    here('2026-12-26T10:01:00Z')
    const newer = await openReceipt()
    await waitFor(() => expect((newer.qty() as HTMLInputElement).value).toBe('7'))
  })

  it("a resumed receipt still goes to the store's warehouse", async () => {
    draft = { line_items: [{ id: 'l1', receive_qty: '4' }] }
    const form = await openReceipt()
    await waitFor(() => expect((form.qty() as HTMLInputElement).value).toBe('4'))
    expect(await screen.findByText('Main hall')).toBeInTheDocument()
    form.confirm()
    await waitFor(() => expect(received).toHaveBeenCalledWith(expect.objectContaining({ warehouse_id: 'w1' })))
  })
})
