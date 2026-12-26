import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import type { RefundPlan } from '@/lib/orders/unpaid'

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
    expect(screen.getByText('₹19.00')).toBeInTheDocument()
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

  /** Process the valued return; the review answers `answer` with `status`. */
  const processWith = async (answer: object, status = 200, props: object = {}) => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === 'POST' ? { ok: status < 400, status, json: async () => answer } : { ok: true, json: async () => ({ locations: [] }) }
    )
    render(<ReturnReview orderId="o1" returnRequest={valued} {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Process Refund' }))
  }
  const UNPAID = "This order isn't paid yet. When the customer has paid, mark the order paid in Receivables and finish the return here, then record ₹900.00 for what came back as refunded."
  const RECEIVABLES = '/admin/financial?tab=receivables#c=section-overdue-invoices'
  /** The sentences that name Receivables, each with its link. */
  const toReceivables = () => screen.queryAllByRole('link', { name: 'Receivables' }).map(a => [a.closest('p')!.textContent, a.getAttribute('href')])

  it('says from the start that part of an unpaid order waits for the payment, and again at the last click', async () => {
    await processWith({ error: 'not paid', code: 'unpaid_part', amount: 900 }, 409, { unpaidPart: { amount: 900 } })
    expect(toReceivables()).toEqual([[UNPAID, RECEIVABLES]])
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(UNPAID))
  })

  it('links the unpaid sentence straight to the unpaid invoices, once, above the button that finishes the return', () => {
    render(<ReturnReview orderId="o1" returnRequest={approved} unpaidPart={{ amount: 900 }} plan={{ kind: 'unpaid_part', amount: 900 }} />)
    expect(toReceivables()).toEqual([[UNPAID, RECEIVABLES]])
    cleanup()
    render(<ReturnReview orderId="o1" returnRequest={valued} unpaidPart={{ amount: 900 }} plan={{ kind: 'unpaid_part', amount: 900 }} />)
    expect(toReceivables()).toEqual([[UNPAID, RECEIVABLES]])
    expect(screen.getByRole('link', { name: 'Receivables' }).closest('p')!.nextElementSibling).toBe(screen.getByRole('button', { name: 'Process Refund' }))
  })

  it('says above the button what pressing it does for this order', () => {
    const said: [RefundPlan, string][] = [
      [{ kind: 'gateway', net: 127500, gross: 127500, charge: 0 }, 'Issue a refund of ₹1,27,500.00 via Razorpay.'],
      [{ kind: 'gateway', net: 218.77, gross: 318.77, charge: 100 }, 'Issue a refund of ₹218.77 via Razorpay: ₹318.77 less the ₹100.00 return charge.'],
      [
        { kind: 'by_hand', net: 1000, gross: 1000, charge: 0 },
        'Close the return, then refund ₹1,000.00 to the customer directly, the way they paid, and record it on this order.',
      ],
      [
        { kind: 'by_hand', net: 900.5, gross: 1000.5, charge: 100 },
        'Close the return, then refund ₹900.50 to the customer directly, the way they paid (₹1,000.50 less the ₹100.00 return charge), and record it on this order.',
      ],
      [{ kind: 'charge_covers', charge: 100, gross: 80 }, 'Close the return without a refund: the ₹100.00 return charge covers the ₹80.00 returnable amount.'],
      [{ kind: 'nothing_paid' }, 'Close the return. Nothing was paid for this order, so nothing is owed.'],
      [{ kind: 'recorded' }, 'Close the return. Its refund is already recorded on this order.'],
    ]
    for (const [plan, sentence] of said) {
      render(<ReturnReview orderId="o1" returnRequest={valued} plan={plan} />)
      expect(screen.getByRole('button', { name: 'Process Refund' }).previousElementSibling!.textContent).toBe(sentence)
      cleanup()
    }
    region = GERMANY
    render(<ReturnReview orderId="o1" returnRequest={valued} plan={{ kind: 'by_hand', net: 913.2, gross: 913.2, charge: 0 }} />)
    expect(screen.getByRole('button', { name: 'Close the return' }).previousElementSibling!.textContent).toBe(
      'Close the return, then refund €913.20 to the customer directly, the way they paid, and record it on this order.'
    )
  })

  it("writes its amounts with the thousands' commas, and gives a replacement's total as its value, not as a refund", () => {
    const drill = { id: 'i1', product_name: 'Drill', quantity: 1, unit_price: 1000, refund_amount: 1000 }
    render(<ReturnReview orderId="o1" returnRequest={{ ...approved, items: [drill] }} />)
    expect(screen.getByText('₹1,000.00 refund')).toBeInTheDocument()
    expect(screen.getByText('₹1,000.00')).toBeInTheDocument()
    cleanup()
    const swap = { ...approved, type: 'replacement' as const, items: [{ ...drill, unit_price: 1200, refund_amount: 1200 }] }
    render(<ReturnReview orderId="o1" returnRequest={swap} />)
    expect(screen.getByText('Value: ₹1,200.00').parentElement!.textContent).toBe('Items for replacement (1) · Value: ₹1,200.00')
    expect(screen.queryByText(/refund/)).not.toBeInTheDocument()
  })

  it('says that the delivery costs are in the refund after a withdrawal from the whole order', () => {
    region = GERMANY
    // Asked on the order page as a withdrawal: the card names the reason.
    const lamp = { ...valued, reason: 'withdrawal', items: [{ id: 'i1', product_name: 'Lamp', quantity: 1, unit_price: 908.3, refund_amount: 908.3 }] }
    render(
      <ReturnReview
        orderId="o1"
        returnRequest={lamp}
        orderTotal={913.2}
        plan={{ kind: 'by_hand', net: 913.2, gross: 913.2, charge: 0, delivery: 4.9 }}
        withdrawal={{ amount: 913.2, delivery: 4.9 }}
      />
    )
    expect(screen.getByText('€913.20 refund')).toBeInTheDocument()
    expect(screen.getByText('Withdrawal, no reason given')).toBeInTheDocument()
    expect(screen.getByText('The customer withdrew from the whole order, so everything they paid goes back, the €4.90 delivery costs included.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close the return' }).previousElementSibling!.textContent).toBe(
      'Close the return, then refund €913.20 to the customer directly, the way they paid, and record it on this order.'
    )
    cleanup()
    // A withdrawal from a part: the lines' refund, nothing said about delivery.
    render(<ReturnReview orderId="o1" returnRequest={lamp} orderTotal={913.2} plan={{ kind: 'by_hand', net: 908.3, gross: 908.3, charge: 0 }} />)
    expect(screen.getByText('€908.30 refund')).toBeInTheDocument()
    expect(screen.queryByText(/delivery costs included/)).not.toBeInTheDocument()
  })

  it('names the refund as the shopper reads it, less the return charge, from the request to after its close', () => {
    const mouse = { ...approved, items: [{ id: 'i1', product_name: 'Mouse', quantity: 1, unit_price: 899, refund_amount: 899 }] }
    for (const status of ['pending_approval', 'completed']) {
      const { container } = render(<ReturnReview orderId="o1" returnRequest={{ ...mouse, status }} orderTotal={948} returnCharge={100} />)
      expect(screen.getByText('Refund: ₹899.00 less a return charge of ₹100.00: ₹799.00')).toBeInTheDocument()
      expect(container.textContent).not.toContain('₹899.00 refund')
      cleanup()
    }
    // Never more than what comes back; a store without a charge reads as before.
    render(<ReturnReview orderId="o1" returnRequest={approved} returnCharge={100} />)
    expect(screen.getByText('Refund: ₹19.00 less a return charge of ₹19.00: ₹0.00')).toBeInTheDocument()
    cleanup()
    render(<ReturnReview orderId="o1" returnRequest={mouse} orderTotal={948} returnCharge={0} />)
    expect(screen.getByText('₹899.00 refund')).toBeInTheDocument()
  })

  it('closes a return on an unpaid order saying nothing is owed', async () => {
    await processWith({ success: true, newStatus: 'returned', refundFailed: false, refunded: false, nothingPaid: true, grossRefund: 19, charge: 0, netRefund: 19 })
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Return closed. Nothing was paid for this order, so nothing is owed.'))
    expect(toast.success).not.toHaveBeenCalledWith(expect.stringContaining('Now refund the customer'))
  })

  it('a closed return on an unpaid order keeps saying nothing is owed', () => {
    render(<ReturnReview orderId="o1" returnRequest={{ ...valued, status: 'completed' }} nothingPaid />)
    expect(screen.getByText('Return closed. Nothing was paid for this order, so nothing is owed.')).toBeInTheDocument()
  })

  it('says what went back and what is still owed when the gateway held less', async () => {
    await processWith({ success: true, newStatus: 'returned', refundFailed: false, refundedAmount: 200, stillOwed: 900, grossRefund: 1200, charge: 100, netRefund: 1100 })
    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith('Return closed. ₹200.00 went back to the customer and ₹900.00 is still owed. Record the rest on this order once it has gone back another way.')
    )
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('a second click while a refund is being sent says so in plain words', async () => {
    await processWith({ error: 'busy', code: 'refund_busy' }, 409)
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('A refund of this order is being sent. Wait a moment, then reload the page to see what went back.'))
  })
})
