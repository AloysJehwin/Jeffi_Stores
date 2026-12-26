// The refund card on a cancelled or returned order: what it says once the gateway gave back less than was owed, or while
// another refund of the order is being sent.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }), usePathname: () => '/admin/orders/o1' }))
vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({
  ...(await importOriginal<object>()),
  RequireWrite: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))

import InitiateRefundButton from '@admin/app/(admin)/admin/orders/[id]/_components/InitiateRefundButton'

const fetchMock = vi.fn()
/** Refund 1,100 through the gateway; the route answers `answer` with `status`. */
const refundWith = async (answer: object, status = 200) => {
  fetchMock.mockResolvedValue({ ok: status < 400, status, json: async () => answer })
  render(<InitiateRefundButton orderId="o1" orderNumber="ORD-1" amount={1100} isReturn gateway />)
  fireEvent.click(screen.getByRole('button', { name: 'Initiate Refund ₹1,100.00' }))
  fireEvent.click(screen.getByRole('button', { name: 'Confirm Refund' }))
  await waitFor(() => expect(showToast).toHaveBeenCalled())
}

describe('InitiateRefundButton', () => {
  beforeEach(() => {
    region = undefined
    showToast.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('after a withdrawal from the whole order says the delivery costs are in the amount owed', () => {
    region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
    const { unmount } = render(<InitiateRefundButton orderId="o1" orderNumber="ORD-1" amount={913.2} isReturn gateway={false} delivery={4.9} />)
    expect(screen.getByText(/has not yet been refunded\. The customer withdrew from the whole order, so everything they paid goes back, the €4\.90 delivery costs included\./)).toBeInTheDocument()
    expect(screen.getByText('€913.20')).toBeInTheDocument()
    unmount()
    render(<InitiateRefundButton orderId="o1" orderNumber="ORD-1" amount={908.3} isReturn gateway={false} />)
    expect(screen.queryByText(/delivery costs included/)).not.toBeInTheDocument()
  })

  it('says the refund went through when all of it went back', async () => {
    await refundWith({ success: true, totalRefunded: 1100 })
    expect(fetchMock).toHaveBeenCalledWith('/api/orders/o1/refund', { method: 'POST' })
    expect(showToast).toHaveBeenCalledWith('Refund of ₹1,100 initiated for order ORD-1.', 'success')
  })

  it('says what went back and what is still owed when the gateway held less', async () => {
    await refundWith({ success: true, totalRefunded: 200, stillOwed: 900 })
    expect(showToast).toHaveBeenCalledWith(
      '₹200.00 went back to the customer and ₹900.00 is still owed. Record the rest on this order once it has gone back another way.',
      'warning'
    )
  })

  it('a second click while a refund is being sent says so in plain words', async () => {
    await refundWith({ error: 'busy', code: 'refund_busy' }, 409)
    expect(showToast).toHaveBeenCalledWith('A refund of this order is being sent. Wait a moment, then reload the page to see what went back.', 'error')
  })

  it('an order refunded meanwhile says to reload', async () => {
    await refundWith({ error: 'refunded', code: 'already_refunded' }, 409)
    expect(showToast).toHaveBeenCalledWith('This order was refunded meanwhile. Reload the page to see what went back.', 'error')
  })
})
