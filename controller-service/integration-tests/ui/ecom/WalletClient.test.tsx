import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const refresh = vi.fn<(...a: any[]) => any>()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }), useSearchParams: () => new URLSearchParams() }))
const upiStart = vi.fn<(...a: any[]) => any>()
vi.mock('@/components/payments', () => ({
  PaymentSections: ({ value, onChange }: any) => (
    <div>
      <button type="button" onClick={() => onChange('upi')}>
        UPI{value === 'upi' ? ' (selected)' : ''}
      </button>
      <button type="button" onClick={() => onChange('razorpay')}>
        Card{value === 'razorpay' ? ' (selected)' : ''}
      </button>
    </div>
  ),
  UpiManualDialog: () => null,
  razorpayDisplayConfig: () => ({}),
  cardDisplayConfig: () => ({ display: 'card only' }),
  useUpiPayment: () => ({ start: upiStart, busy: false, error: null, manual: null, confirmUtr: vi.fn<(...a: any[]) => any>(), dismissManual: vi.fn<(...a: any[]) => any>() }),
}))

// Under reduced motion the figures show at once; happy-dom has no observer or frame loop to run the count.
vi.mock('motion/react', async importOriginal => ({ ...(await importOriginal<typeof import('motion/react')>()), useReducedMotion: () => true }))

import WalletClient from '@controller/app/(ecom)/ecom/dashboard/wallet/WalletClient'
import { StoreRegionProvider } from '@controller/components/ecom/StoreRegion'

const today = new Date().toISOString()
const ledger = [
  { entry_type: 'debit', category: 'ai', amount: -12.5, note: null, occurred_at: today },
  { entry_type: 'recharge', category: null, amount: 1000, note: null, occurred_at: '2026-11-01T10:00:00Z' },
]
const view = (props: Partial<React.ComponentProps<typeof WalletClient>> = {}) =>
  render(<WalletClient initial={{ balance: 1250.5, ledger }} keyId="rzp_test_x" tenantName="Acme" {...props} />)
// The first card area in a file reads the saved layouts once: leave that call out.
const sent = (f: any) => f.mock.calls.filter((c: any[]) => !String(c[0]).includes('/layouts'))

afterEach(() => {
  vi.useRealTimers()
  delete (window as any).Razorpay
})

describe('WalletClient', () => {
  it('shows the balance, spend today and last top-up', () => {
    view()
    expect(screen.getByText('₹1,250.50')).toBeInTheDocument()
    expect(screen.getByText('₹12.50')).toBeInTheDocument()
    expect(screen.getAllByText('₹1,000').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/1 Nov 2026/).length).toBeGreaterThan(0)
  })

  it("counts today and prints times on the store's clock", () => {
    // Half past midnight on the 26th in India, eight in the evening of the 25th in Berlin.
    vi.useFakeTimers({ now: new Date('2026-12-25T19:00:00Z'), toFake: ['Date'] })
    const initial = { balance: -3.43, ledger: [{ ...ledger[0], occurred_at: '2026-12-25T13:11:00Z' }] }
    const { unmount } = view({ initial })
    expect(screen.getAllByText(/06:41 pm/).length).toBeGreaterThan(0)
    expect(screen.getByText('Spent today').nextSibling).toHaveTextContent('₹0.00')
    unmount()
    render(
      <StoreRegionProvider country="DE" zone="Europe/Berlin" currency="EUR">
        <WalletClient initial={initial} keyId="" tenantName="Acme" pay="ask" />
      </StoreRegionProvider>
    )
    expect(screen.getAllByText(/02:11 pm/).length).toBeGreaterThan(0)
    expect(screen.getByText('Spent today').nextSibling).toHaveTextContent('₹12.50')
  })

  it('shows the amount plus 18% GST and what the owner pays, on the Pay button', () => {
    view()
    expect(screen.getByText(/₹1,000 credit \+ ₹180 GST \(18%\) = you pay/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pay ₹1,180' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: '₹2,500' }))
    expect(screen.getByText(/₹2,500 credit \+ ₹450 GST \(18%\)/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pay ₹2,950' })).toBeInTheDocument()
  })

  it('rejects amounts under the minimum', () => {
    view()
    fireEvent.change(screen.getByLabelText('Custom amount'), { target: { value: '50' } })
    expect(screen.getByText('The minimum top-up is ₹100.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pay' })).toBeDisabled()
  })

  it('lists wallet activity with signed amounts and labels', () => {
    view()
    expect(screen.getAllByText('Top-up').length).toBeGreaterThan(0)
    expect(screen.getAllByText('+₹1,000.00').length).toBeGreaterThan(0)
    expect(screen.getAllByText('−₹12.50').length).toBeGreaterThan(0)
  })

  it('words an AI entry note from the feature catalog and shows other notes as stored', () => {
    const rows = [
      { entry_type: 'debit', category: 'ai', amount: -3, note: 'AI: social_caption', occurred_at: today },
      { entry_type: 'debit', category: 'ai', amount: -2, note: 'AI brand_new_thing', occurred_at: today },
      { entry_type: 'debit', category: 'media', amount: -1, note: 'Image 1024px', occurred_at: today },
    ]
    view({ initial: { balance: 10, ledger: rows } })
    expect(screen.getAllByText('AI: Social caption').length).toBeGreaterThan(0)
    expect(screen.getAllByText('AI: Brand new thing').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Image 1024px/).length).toBeGreaterThan(0)
  })

  it('shows the empty state when the wallet has no activity', () => {
    view({ initial: { balance: 0, ledger: [] } })
    expect(screen.getByText('No wallet activity yet')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Browse services' })).toHaveAttribute('href', '/dashboard/services')
    expect(screen.getByText('—')).toBeInTheDocument()
  })

  it('opens Razorpay checkout for the order, verifies the payment and confirms', async () => {
    const opened: any[] = []
    ;(window as any).Razorpay = class {
      opts: any
      constructor(opts: any) {
        this.opts = opts
        opened.push(opts)
      }
      open() {
        this.opts.handler({ razorpay_payment_id: 'pay_1', razorpay_order_id: 'order_1', razorpay_signature: 'sig' })
      }
    }
    const f = vi.fn<(...a: any[]) => any>(async (url: string) => ({
      ok: true,
      json: async () => (url.endsWith('create-order') ? { orderId: 'order_1', amount: 118000, currency: 'INR', keyId: 'rzp_test_y' } : { ok: true }),
    }))
    vi.stubGlobal('fetch', f)
    view()
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₹1,180' }))
    expect(await screen.findByText(/Added ₹1,000 to your wallet/)).toBeInTheDocument()
    expect(JSON.parse(sent(f)[0][1].body)).toEqual({ amountInr: 1000 })
    expect(opened[0]).toMatchObject({ key: 'rzp_test_y', amount: 118000, order_id: 'order_1', description: 'Wallet top-up · Acme' })
    expect(sent(f)[1][0]).toBe('/api/ecom/wallet/topup/verify')
    expect(refresh).toHaveBeenCalled()
  })

  it('shows the API error when the order cannot be created', async () => {
    vi.stubGlobal('fetch', vi.fn<(...a: any[]) => any>().mockResolvedValue({ ok: false, json: async () => ({ error: 'Amount too high' }) }))
    view()
    fireEvent.click(screen.getByRole('button', { name: /^Pay ₹/ }))
    expect(await screen.findByText('Amount too high')).toBeInTheDocument()
  })

  it('shows the cancellation when checkout is dismissed', async () => {
    ;(window as any).Razorpay = class {
      opts: any
      constructor(opts: any) {
        this.opts = opts
      }
      open() {
        this.opts.modal.ondismiss()
      }
    }
    vi.stubGlobal('fetch', vi.fn<(...a: any[]) => any>().mockResolvedValue({ ok: true, json: async () => ({ orderId: 'o', amount: 1, currency: 'INR' }) }))
    view()
    fireEvent.click(screen.getByRole('button', { name: /^Pay ₹/ }))
    expect(await screen.findByText('Payment cancelled')).toBeInTheDocument()
  })

  it('tells the owner of a store abroad to write to us while cards from abroad are off', () => {
    view({ pay: 'ask' })
    expect(screen.getByRole('link', { name: 'support@jeffistores.in' })).toHaveAttribute('href', 'mailto:support@jeffistores.in')
    expect(screen.getByText(/not open for stores outside India yet/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Pay/ })).toBeNull()
    expect(screen.queryByText(/GST|shipping/)).toBeNull()
  })

  it('takes a card from abroad without GST, with the dollar figure beside it', async () => {
    const opened: any[] = []
    ;(window as any).Razorpay = class { constructor(public o: any) { opened.push(o) } open() {} }
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ orderId: 'order_1', amount: 100000, currency: 'INR', keyId: 'rzp_test_x' }) })))
    view({ pay: 'card', usdRate: 88 })
    expect(screen.getByText(/charged in Indian rupees/)).toHaveTextContent('You pay ₹1,000 (about $11), charged in Indian rupees.')
    expect(screen.queryByText(/GST/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₹1,000' }))
    await vi.waitFor(() => expect(opened).toHaveLength(1))
    expect(opened[0].config).toEqual({ display: 'card only' })
  })

  it('shows, tops up and lists a store paying in its own currency in it, without GST or rupees', async () => {
    const opened: any[] = []
    ;(window as any).Razorpay = class {
      constructor(public o: any) {
        opened.push(o)
      }
      open() {
        this.o.handler({ razorpay_payment_id: 'pay_usd', razorpay_order_id: 'order_usd', razorpay_signature: 'sig' })
      }
    }
    const f = vi.fn<(...a: any[]) => any>(async (url: string) => ({ ok: true, json: async () => (url.endsWith('create-order') ? { orderId: 'order_usd', amount: 2000, currency: 'USD' } : { ok: true }) }))
    vi.stubGlobal('fetch', f)
    const rows = [
      { entry_type: 'debit', category: 'showcase', amount: -4.99, note: null, occurred_at: today },
      { entry_type: 'recharge', category: null, amount: 10, note: null, occurred_at: '2026-11-01T10:00:00Z' },
    ]
    view({ pay: 'card', usdRate: 88, own: { currency: 'USD', min: 2, amounts: [10, 20, 50, 100] }, initial: { balance: 5.01, ledger: rows } })
    expect(screen.getByText('$5.01')).toBeInTheDocument()
    expect(screen.getAllByText('+$10.00').length).toBeGreaterThan(0)
    expect(screen.getAllByText('−$4.99').length).toBeGreaterThan(0)
    expect(screen.getByText(/The invoice is emailed after payment/)).toHaveTextContent('You pay $20. The invoice is emailed after payment.')
    expect(screen.queryByText(/rupees|GST|₹/)).toBeNull()
    fireEvent.change(screen.getByLabelText('Custom amount'), { target: { value: '1' } })
    expect(screen.getByText('The minimum top-up is $2.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '$50' }))
    fireEvent.click(screen.getByRole('button', { name: 'Pay $50' }))
    expect(await screen.findByText(/Added \$50 to your wallet/)).toBeInTheDocument()
    expect(JSON.parse(sent(f)[0][1].body)).toEqual({ amount: 50, currency: 'USD' })
    expect(opened[0]).toMatchObject({ amount: 2000, currency: 'USD', config: { display: 'card only' } })
  })

  it('pays by UPI when UPI is enabled, without creating a Razorpay order', () => {
    const f = vi.fn<(...a: any[]) => any>()
    vi.stubGlobal('fetch', f)
    view({ upiEnabled: true })
    expect(screen.getByRole('button', { name: /UPI \(selected\)/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Pay ₹/ }))
    expect(upiStart).toHaveBeenCalledWith({ purpose: 'ecom_wallet_topup', amountInr: 1000 })
    expect(sent(f)).toHaveLength(0)
  })
})
