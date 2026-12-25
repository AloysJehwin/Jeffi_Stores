import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }), usePathname: () => '/admin/orders/o1' }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({ ...(await importOriginal<object>()), useCanWrite: () => true }))
const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }
vi.mock('@/components/admin/kit/toast', async importOriginal => ({ ...(await importOriginal<object>()), useActionToast: () => toast }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import ReturnReview from '@admin/app/(admin)/admin/orders/[id]/_components/ReturnReview'

const approved = {
  id: 'rr1',
  type: 'refund' as const,
  status: 'approved',
  reason: 'defective',
  created_at: '2026-12-01T10:00:00Z',
  items: [{ id: 'i1', product_name: 'Drill', quantity: 1, unit_price: 19, refund_amount: 19 }],
}
const fetchMock = vi.fn()

describe('ReturnReview', () => {
  beforeEach(() => {
    region = undefined
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ locations: [{ name: 'Main' }] }) })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('offers a Delhivery return pickup in an Indian store', () => {
    render(<ReturnReview orderId="o1" returnRequest={approved} />)
    expect(screen.getByRole('button', { name: 'Create RVP Pickup (Delhivery QC)' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delhivery/pickup-locations')
    expect(screen.getByText('₹19')).toBeInTheDocument()
  })

  it('has no Delhivery pickup in a German store, keeps the manual path and shows euros', () => {
    region = GERMANY
    render(<ReturnReview orderId="o1" returnRequest={approved} />)
    expect(screen.queryByRole('button', { name: 'Create RVP Pickup (Delhivery QC)' })).not.toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith('/api/admin/delhivery/pickup-locations')
    expect(screen.getByText('Return tracking number (optional)')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark Item as Received' })).toBeInTheDocument()
    expect(screen.getByText('€19.00')).toBeInTheDocument()
    expect(screen.queryAllByText(/₹/)).toHaveLength(0)
  })

  const valued = { ...approved, status: 'received', valuation_status: 'approved', valuation_condition: 'good' }

  it('closes a return abroad without promising a Razorpay refund, and says to refund by hand', async () => {
    region = GERMANY
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ok: true }) })
    const { container } = render(<ReturnReview orderId="o1" returnRequest={valued} />)
    expect(container.textContent).not.toMatch(/Razorpay/)
    fireEvent.click(screen.getByRole('button', { name: 'Close the return' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('Now refund the customer directly')))
    const post = fetchMock.mock.calls.find(c => c[1]?.method === 'POST')!
    expect(JSON.parse(post[1].body)).toMatchObject({ action: 'process', restock: true })
  })

  it('in an Indian store, says to refund by hand when no gateway took the money', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, newStatus: 'returned', refundFailed: false, refunded: false, grossRefund: 19, charge: 0, netRefund: 19 }) })
    render(<ReturnReview orderId="o1" returnRequest={valued} />)
    fireEvent.click(screen.getByRole('button', { name: 'Process Refund' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Return closed. Now refund the customer directly, the way they paid, and record it on this order.'))
    expect(toast.success).not.toHaveBeenCalledWith(expect.stringContaining('Refund processed'))
  })

  it('refunds through Razorpay in an Indian store', () => {
    render(<ReturnReview orderId="o1" returnRequest={valued} />)
    expect(screen.getByRole('button', { name: 'Process Refund' })).toBeInTheDocument()
  })
})
