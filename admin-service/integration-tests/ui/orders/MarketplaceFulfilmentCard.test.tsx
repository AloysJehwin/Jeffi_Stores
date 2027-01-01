// Returns on a marketplace order: the store checks in what comes back to it, Amazon's own warehouse what comes back there.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({ ...(await importOriginal<object>()), useCanWrite: () => true }))
const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }), useToast: () => ({ showToast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => async () => true, usePrompt: () => async () => '' }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => '/admin/orders/o1', useSearchParams: () => new URLSearchParams() }))

import MarketplaceFulfilmentCard from '@admin/app/(admin)/admin/orders/[id]/_components/MarketplaceFulfilmentCard'

const detail = (over: object) => ({
  marketplaceOrderId: 'mo1', channel: 'amazon', externalOrderId: '404-1', status: 'returned', rawStatus: 'Shipped', logistics: 'self', mode: 'live', placedAt: null, acceptBy: null, dispatchBy: null,
  stockState: 'none', stockNote: null, buyerCancelRequested: false, actions: [], documents: [], shipment: null, recentEvents: [], portalUrl: null,
  returns: [{ id: 'r1', externalReturnId: 'RET-404-1', type: 'customer', status: 'initiated', reason: 'Not as expected', refundAmount: 2499, restocked: false }],
  ...over,
})
const fetchMock = vi.fn()
const show = (over: object) => {
  fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => ({ ok: true, status: 200, json: async () => (init?.method === 'POST' ? { message: 'QC passed.' } : detail(over)) }))
  render(<MarketplaceFulfilmentCard orderId="o1" canWrite />)
}

describe('MarketplaceFulfilmentCard, returns', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('checks in an Amazon return of an order the store shipped', async () => {
    show({})
    expect(await screen.findByText('Customer · Not as expected · Refund ₹2,499.00')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: /Received \/ QC ok/ }))
    await waitFor(() => expect(fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')?.[0]).toBe('/api/admin/amazon/returns/action'))
  })

  it("leaves a return to Amazon's warehouse to Amazon", async () => {
    show({ logistics: 'fba' })
    expect(await screen.findByText('Handle Amazon returns and refunds on its seller portal.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Received \/ QC ok/ })).not.toBeInTheDocument()
  })
})
