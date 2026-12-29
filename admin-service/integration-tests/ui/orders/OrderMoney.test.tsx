import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, renderHook, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { zonedToday } from '@jeffi/i18n'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }), usePathname: () => '/admin/orders/o1' }))
vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({
  ...(await importOriginal<object>()),
  useCanWrite: () => true,
  RequireWrite: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const confirm = vi.fn<(...a: any[]) => Promise<boolean>>(async () => false)
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import { useOrderMoney } from '@admin/app/(admin)/admin/orders/_components/order-money'
import InitiateRefundButton from '@admin/app/(admin)/admin/orders/[id]/_components/InitiateRefundButton'
import ExternalRefundForm from '@admin/app/(admin)/admin/orders/[id]/_components/ExternalRefundForm'
import RetryRefundButton from '@admin/app/(admin)/admin/orders/[id]/_components/RetryRefundButton'
import UpdateOrderStatus from '@admin/app/(admin)/admin/orders/[id]/_components/UpdateOrderStatus'

describe('order amounts', () => {
  beforeEach(() => {
    region = undefined
  })

  it("read in the order's currency abroad", () => {
    region = GERMANY
    const { result } = renderHook(() => useOrderMoney())
    expect(result.current(1180, 'EUR')).toBe('€1,180.00')
    expect(result.current('24.9', null)).toBe('€24.90')
  })

  it('read in rupees, with their sign, in an Indian store', () => {
    const { result } = renderHook(() => useOrderMoney())
    expect(result.current(1180, 'INR')).toBe('₹1,180.00')
  })

  it('a refund abroad names its amount in the store currency', () => {
    region = GERMANY
    render(<InitiateRefundButton orderId="o1" orderNumber="ORD-1" amount={1180} />)
    expect(screen.getAllByText(/€1,180\.00/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/₹/)).not.toBeInTheDocument()
  })

  it('a refund in India keeps the rupee figure', () => {
    render(<InitiateRefundButton orderId="o1" orderNumber="ORD-1" amount={1180} />)
    expect(screen.getAllByText(/₹1,180\.00/).length).toBeGreaterThan(0)
  })

  it('a retried refund names its amount with the store\'s sign abroad', () => {
    const { unmount } = render(<RetryRefundButton orderId="o1" refundId="r1" amount={1180.5} />)
    fireEvent.click(screen.getByRole('button'))
    expect(confirm).toHaveBeenLastCalledWith(expect.objectContaining({ message: expect.stringContaining('₹1180.50') }))
    unmount()
    region = GERMANY
    render(<RetryRefundButton orderId="o1" refundId="r1" amount={1180.5} />)
    fireEvent.click(screen.getByRole('button'))
    expect(confirm).toHaveBeenLastCalledWith(expect.objectContaining({ message: expect.stringContaining('€1,180.50') }))
  })

  it('correcting an order offers the cash on delivery statuses in India only', () => {
    const paymentChoices = () => {
      const { unmount } = render(<UpdateOrderStatus orderId="o1" currentStatus="cancelled" currentPaymentStatus="refunded" canOverride />)
      fireEvent.click(screen.getByRole('button', { name: 'Override status' }))
      fireEvent.click(screen.getAllByRole('combobox')[1])
      const choices = screen.getAllByRole('option').map(o => o.textContent)
      unmount()
      return choices
    }
    expect(paymentChoices()).toEqual(expect.arrayContaining(['Paid', 'Refunded', 'COD Pending', 'COD Collected']))
    region = GERMANY
    const abroad = paymentChoices()
    expect(abroad).toEqual(expect.arrayContaining(['Paid', 'Refunded']))
    expect(abroad.join()).not.toMatch(/COD/)
  })

  it('names the Override switch for a screen reader', () => {
    render(<UpdateOrderStatus orderId="o1" currentStatus="processing" currentPaymentStatus="paid" canOverride />)
    const override = screen.getByRole('switch', { name: 'Override' })
    expect(override).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(override)
    expect(override).toHaveAttribute('aria-checked', 'true')
  })

  it('a refund made outside the app offers UPI in India only', () => {
    const ways = () => {
      fireEvent.click(screen.getByRole('combobox'))
      return screen.getAllByRole('option').map(o => o.textContent).join(' | ')
    }
    const { unmount } = render(<ExternalRefundForm endpoint="/x" amount={100} razorpayPaid={false} onCancel={() => {}} />)
    expect(ways()).toMatch(/UPI/)
    unmount()
    region = GERMANY
    const { container } = render(<ExternalRefundForm endpoint="/x" amount={100} razorpayPaid={false} onCancel={() => {}} />)
    const abroad = ways()
    expect(abroad).toMatch(/Bank transfer/)
    expect(abroad).not.toMatch(/UPI/)
    expect(container.innerHTML).not.toMatch(/UTR|₹/)
  })

  it('the form for a refund outside the app follows the width of its card, not of the window', () => {
    const { container } = render(<ExternalRefundForm endpoint="/x" amount={1524.3} razorpayPaid={false} amountEditable onCancel={() => {}} />)
    expect(container.firstElementChild!.className).toContain('[container-type:inline-size]')
    // Way and amount share a line only in a wide card; the reference then takes both columns.
    const cls = container.innerHTML
    expect(cls).toMatch(/grid-cols-1 gap-3 \[@container_\(min-width:22rem\)\]:grid-cols-2/)
    expect(cls).toContain('[@container_(min-width:22rem)]:col-span-2')
    expect(cls).not.toMatch(/\bmd:(grid-cols|col-span)-2/)
    expect(screen.getByRole('spinbutton')).toHaveValue(1524.3)
    expect(screen.getByRole('button', { name: 'Mark as refunded' }).className).toContain('[@container_(max-width:16rem)]:whitespace-normal')
  })

  it('a refund the gateway could take offers the Razorpay ways in India only', () => {
    const ways = () => {
      const { unmount } = render(<InitiateRefundButton orderId="o1" orderNumber="ORD-1" amount={100} gateway />)
      fireEvent.click(screen.getByRole('button', { name: 'Refunded another way' }))
      fireEvent.click(screen.getByRole('combobox'))
      const names = screen.getAllByRole('option').map(o => o.textContent)
      unmount()
      return names
    }
    expect(ways()).toEqual(expect.arrayContaining(['Razorpay dispute / chargeback', 'Razorpay dashboard']))
    region = GERMANY
    expect(ways()).toEqual(['Bank transfer', 'Manual payment method', 'Cash', 'Cheque', 'Other'])
  })
})

const today = (zone: string) => zonedToday(zone)

describe('the payment an order update chooses', () => {
  const fetchMock = vi.fn(async (..._a: any[]) => ({ ok: true, json: async () => ({ success: true }) }))
  const payment = () => screen.getAllByRole('combobox')[1].textContent
  const pick = (field: number, name: string) => {
    fireEvent.click(screen.getAllByRole('combobox')[field])
    fireEvent.click(screen.getByRole('option', { name }))
  }
  const sent = () => JSON.parse(fetchMock.mock.calls[0][1].body)
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  /** Answers the window that asks how and when the money came in. */
  const paidBy = (way?: string) => {
    expect(fetchMock).not.toHaveBeenCalled()
    const window = within(screen.getByRole('dialog', { name: 'Mark paid' }))
    if (way) {
      fireEvent.click(window.getByRole('combobox'))
      fireEvent.click(screen.getByRole('option', { name: way }))
    }
    fireEvent.click(window.getByRole('button', { name: 'Mark paid' }))
  }
  beforeEach(() => {
    region = undefined
    fetchMock.mockClear()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('an order on credit opens unpaid when delivered, with nothing chosen for the staff', () => {
    render(<UpdateOrderStatus orderId="o1" currentStatus="delivered" currentPaymentStatus="unpaid" />)
    expect(payment()).toBe('Unpaid')
    expect(screen.queryByText(/reset to/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Update Order' })).toBeDisabled()
  })

  it('shipping an order on credit keeps it unpaid and sends no payment status', async () => {
    render(<UpdateOrderStatus orderId="o1" currentStatus="processing" currentPaymentStatus="unpaid" />)
    pick(0, 'Shipped')
    expect(payment()).toBe('Unpaid')
    fireEvent.click(screen.getByRole('button', { name: 'Update Order' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(fetchMock.mock.calls[0][0]).toBe('/api/orders/o1')
    expect(sent()).toEqual({ status: 'shipped' })
  })

  it('a transfer still pending stays pending when shipped and says why; paid is the staff\'s own choice', async () => {
    render(<UpdateOrderStatus orderId="o1" currentStatus="processing" currentPaymentStatus="pending" />)
    pick(0, 'Shipped')
    expect(payment()).toBe('Pending')
    expect(screen.getByText('Payment status "Pending" is not valid for an order in "Shipped" status.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Update Order' })).toBeDisabled()
    pick(1, 'Paid')
    expect(screen.queryByText(/is not valid/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Update Order' }))
    paidBy('Cheque')
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(sent()).toEqual({ status: 'shipped', payment_status: 'paid', payment_mode: 'cheque', paid_on: today('Asia/Kolkata') })
  })

  it('asks how and when an order was paid before it is marked paid, in a store abroad too', async () => {
    region = GERMANY
    render(<UpdateOrderStatus orderId="o1" currentStatus="shipped" currentPaymentStatus="unpaid" about="ORD-1 · Lena Vogel · €20.00" terms="credit" />)
    pick(1, 'Paid')
    press('Update Order')
    const window = screen.getByRole('dialog', { name: 'Mark paid' })
    expect(window).toHaveTextContent('ORD-1 · Lena Vogel · €20.00')
    fireEvent.click(within(window).getByRole('combobox'))
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['Bank Transfer', 'Cash', 'Cheque', 'Card'])
    fireEvent.click(within(window).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    press('Update Order')
    paidBy()
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(sent()).toEqual({ status: 'shipped', payment_status: 'paid', payment_mode: 'bank_transfer', paid_on: today('Europe/Berlin') })
  })

  it("offers the courier's cash and the store's own method where they are the order's way of paying", () => {
    const first = (terms: string, payment: string) => {
      const { unmount } = render(<UpdateOrderStatus orderId="o1" currentStatus="delivered" currentPaymentStatus={payment} terms={terms} />)
      pick(1, 'Paid')
      press('Update Order')
      const way = within(screen.getByRole('dialog', { name: 'Mark paid' })).getByRole('combobox').textContent
      unmount()
      return way
    }
    expect(first('cod', 'cod_collected')).toBe('Cash on delivery')
    expect(first('manual_method', 'pending')).toBe('Manual payment method')
    expect(first('cash', 'pending')).toBe('Bank Transfer')
  })

  it('asks nothing when a refund is corrected back to paid: the order still knows both', async () => {
    render(<UpdateOrderStatus orderId="o1" currentStatus="delivered" currentPaymentStatus="refunded" canOverride />)
    press('Override status')
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Refunded by mistake' } })
    pick(1, 'Paid')
    press('Override Order Status')
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(sent()).toEqual({ status: 'delivered', payment_status: 'paid', override: true, override_reason: 'Refunded by mistake' })
  })

  it('a cash on delivery order set to delivered is still offered as collected, with the note', () => {
    render(<UpdateOrderStatus orderId="o1" currentStatus="shipped" currentPaymentStatus="cod_pending" />)
    pick(0, 'Delivered')
    expect(payment()).toBe('COD Collected')
    expect(screen.getByText('Payment status changed to "COD Collected" to match the order status "Delivered".')).toBeInTheDocument()
  })

  it('names the statuses in words, never by their codes', () => {
    render(<UpdateOrderStatus orderId="o1" currentStatus="out_for_delivery" currentPaymentStatus="failed" />)
    expect(screen.getByText('Payment status "Failed" is not valid for an order in "Out for Delivery" status.')).toBeInTheDocument()
  })

  it('an order whose return was refused still takes its payment; one whose cancellation was refused goes on to processing', async () => {
    const { unmount } = render(<UpdateOrderStatus orderId="o1" currentStatus="return_rejected" currentPaymentStatus="unpaid" />)
    expect(screen.getAllByRole('combobox')[0].textContent).toBe('Return Rejected')
    pick(1, 'Paid')
    fireEvent.click(screen.getByRole('button', { name: 'Update Order' }))
    paidBy()
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(sent()).toEqual({ status: 'return_rejected', payment_status: 'paid', payment_mode: 'bank_transfer', paid_on: today('Asia/Kolkata') })
    unmount()
    render(<UpdateOrderStatus orderId="o1" currentStatus="cancel_rejected" currentPaymentStatus="unpaid" />)
    fireEvent.click(screen.getAllByRole('combobox')[0])
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['Processing', 'Cancel Rejected'])
  })

  it('a partly paid order moves on, and its payment stays as recorded', async () => {
    render(<UpdateOrderStatus orderId="o1" currentStatus="confirmed" currentPaymentStatus="partial" />)
    expect(payment()).toBe('Partially paid')
    pick(0, 'Processing')
    expect(screen.queryByText(/is not valid for an order/)).toBeNull()
    expect(payment()).toBe('Partially paid')
    expect((screen.getByRole('button', { name: 'Update Order' }) as HTMLButtonElement).disabled).toBe(false)
  })
})
