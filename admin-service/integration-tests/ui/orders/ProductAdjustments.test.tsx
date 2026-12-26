import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({
  ...(await importOriginal<object>()),
  useCanWrite: () => true,
  RequireWrite: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/lib/client/live-refresh', () => ({ useLiveRefresh: () => {}, useLiveHold: () => {} }))
const confirmMock = vi.fn<(...a: any[]) => Promise<boolean>>()
vi.mock('@/contexts/ConfirmContext', async importOriginal => ({ ...(await importOriginal<object>()), useConfirm: () => confirmMock }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import ProductAdjustments from '@admin/app/(admin)/admin/orders/[id]/_components/ProductAdjustments'

const applied = { id: 'a1', status: 'applied', net_diff: '-12.50', created_at: '2026-12-24T09:30:00.000Z', refund_status: null, legacy: false, lines: [] }
const fetchMock = vi.fn()

describe('ProductAdjustments', () => {
  beforeEach(() => {
    region = undefined
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ history: [applied] }) })
    vi.stubGlobal('fetch', fetchMock)
  })

  it("prices and dates an adjustment abroad in the store's currency and clock", async () => {
    region = GERMANY
    render(<ProductAdjustments orderId="o1" items={[]} />)
    expect(await screen.findByText(/refund €12\.50/)).toBeInTheDocument()
    expect(screen.getByText(/10:30/)).toBeInTheDocument()
  })

  it('keeps rupees in an Indian store', async () => {
    render(<ProductAdjustments orderId="o1" items={[]} />)
    expect(await screen.findByText(/refund ₹12\.50/)).toBeInTheDocument()
  })
})

describe('ProductAdjustments on an order not paid yet', () => {
  const pending = { id: 'a2', status: 'pending_customer', settlement_type: 'none', unpaid: true, net_diff: '-472.00', old_total: '944.00', new_total: '472.00', created_at: '2026-12-26T09:30:00.000Z', refund_status: null, legacy: false, lines: [] }
  const items = [
    { id: 'it1', productId: 'p1', productName: 'Bolt', quantity: 2, unit: null, unitPrice: 472, totalPrice: 944 },
    { id: 'it2', productId: 'p2', productName: 'Nut', quantity: 1, unit: null, unitPrice: 0, totalPrice: 0 },
  ]
  const answer = (body: unknown, ok = true) => Promise.resolve({ ok, json: async () => body })
  beforeEach(() => {
    region = undefined
    showToast.mockReset()
    confirmMock.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('previews what the customer pays instead, not a waived difference or a refund', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? answer({ preview: { lines: [], oldSubtotal: 944, newSubtotal: 472, oldDiscount: 0, newDiscount: 0, oldTotal: 944, newTotal: 472, netDiff: -472, settlementType: 'none', unpaid: true } })
        : answer({ history: [] })
    )
    render(<ProductAdjustments orderId="o1" items={items} />)
    fireEvent.click(await screen.findByText('Adjust items'))
    fireEvent.click(screen.getAllByText('Remove')[0])
    expect(await screen.findByText('Customer pays')).toBeInTheDocument()
    expect(screen.getByText('₹472.00 instead of ₹944.00')).toBeInTheDocument()
    expect(screen.queryByText('Difference waived')).not.toBeInTheDocument()
    expect(screen.queryByText('Refund to customer')).not.toBeInTheDocument()
  })

  it('lists the change by what the customer pays, and lets the staff record that the customer agreed', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => (init?.method === 'POST' ? answer({ ok: true, settlement: 'none' }) : answer({ history: [pending] })))
    confirmMock.mockResolvedValue(true)
    render(<ProductAdjustments orderId="o1" items={[]} />)
    expect(await screen.findByText(/pays ₹472\.00 instead of ₹944\.00/)).toBeInTheDocument()
    expect(screen.queryByText(/refund/)).not.toBeInTheDocument()
    expect(screen.getByText('Cancel request')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Customer agreed'))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Changes applied', 'success'))
    const asked = confirmMock.mock.calls[0][0]
    expect(asked.title).toBe('Did the customer agree to these changes?')
    expect(asked.message).toContain('They pay ₹472.00 instead of ₹944.00.')
    expect(asked.message).toContain("The order's history names you as the one who recorded it.")
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/orders/o1/adjustments/a2/agree', { method: 'POST', credentials: 'include' })
  })

  it('asks before it records anything, and says when the change could not apply', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === 'POST' ? answer({ error: 'There is not enough stock for this change any more.' }, false) : answer({ history: [pending] })
    )
    confirmMock.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    render(<ProductAdjustments orderId="o1" items={[]} />)
    fireEvent.click(await screen.findByText('Customer agreed'))
    await waitFor(() => expect(confirmMock).toHaveBeenCalledTimes(1))
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
    fireEvent.click(screen.getByText('Customer agreed'))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('There is not enough stock for this change any more.', 'error'))
  })

  it('leaves a difference the customer pays online to the customer', async () => {
    fetchMock.mockImplementation(() => answer({ history: [{ ...pending, settlement_type: 'collect', unpaid: false, net_diff: '200.00' }] }))
    render(<ProductAdjustments orderId="o1" items={[]} />)
    expect(await screen.findByText('Cancel request')).toBeInTheDocument()
    expect(screen.queryByText('Customer agreed')).not.toBeInTheDocument()
  })
})
