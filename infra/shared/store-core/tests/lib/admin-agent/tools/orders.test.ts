import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const db = vi.hoisted(() => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(async () => []) }))
vi.mock('@/lib/shared/db', () => db)
// Undefined reads as India; a test abroad sets the region.
const region = vi.hoisted(() => ({ getStoreRegion: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => region)
vi.mock('@/lib/queries', () => ({ getReturnRequest: async () => null }))
vi.mock('@/lib/payments/razorpay', () => ({ isRazorpayEnabled: async () => true }))
vi.mock('@/lib/payments/stripe/account', () => ({ stripeRefundsOn: async () => true }))
vi.mock('@/lib/payments/paypal/account', () => ({ paypalRefundsOn: async () => true }))

import { ORDER_TOOLS } from '@/lib/admin-agent/tools/orders'
import { toolFor } from '@/lib/admin-agent/region'
import { countryLocale } from '@/lib/ai/prompt-locale'

const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'simple', fyStartMonth: 1, isIndia: false }
const OWNER = { adminId: 'a1', role: 'super_admin', scopes: ['orders:read', 'orders:write'] }
const tool = (name: string) => ORDER_TOOLS.find(t => t.name === name)!
const markPaid = tool('propose_mark_invoice_paid')
const invoice = (over: Record<string, unknown> = {}) => ({
  id: '11111111-1111-4111-8111-111111111111', order_number: 'ORD-1', status: 'delivered', payment_status: 'pending',
  total_amount: '236.00', currency: 'INR', source: 'offline', invoice_number: 'INV-1', awb_number: null, original_order_id: null,
  payment_link_id: null, razorpay_qr_id: null, customer_name: 'Jonas', customer_email: 'j@x.test', all_digital: false, ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  region.getStoreRegion.mockResolvedValue(undefined)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-24T23:30:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('marking an invoice paid', () => {
  it('keeps an Indian invoice in rupees, dated on the Indian clock', async () => {
    db.queryOne.mockResolvedValueOnce(invoice())
    const r = (await markPaid.handler({ invoiceNumber: 'INV-1', paymentMode: 'cash' })) as any
    expect(r.confirmation).toBe('Mark invoice INV-1 (₹236.00) as paid via cash?')
    expect(JSON.stringify(r.ui_blocks)).toContain('₹236.00 by cash on 2026-12-25')
  })

  it("reads an invoice abroad in its currency, dated on the store's clock", async () => {
    region.getStoreRegion.mockResolvedValue({ country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'simple', fyStartMonth: 1, isIndia: false })
    db.queryOne.mockResolvedValueOnce(invoice({ currency: 'EUR' }))
    const r = (await markPaid.handler({ invoiceNumber: 'INV-1', paymentMode: 'cash' })) as any
    expect(r.confirmation).toBe('Mark invoice INV-1 (€236.00) as paid via cash?')
    expect(JSON.stringify(r.ui_blocks)).toContain('€236.00 by cash on 2026-12-25')
    expect(r.payload.paidAt).toBeNull()
  })

  it('takes the day the money came in, up to today there, and says what Finance does with it', async () => {
    db.queryOne.mockResolvedValue(invoice())
    const on = async (paidAt: string) => (await markPaid.handler({ invoiceNumber: 'INV-1', paymentMode: 'bank_transfer', paidAt })) as any
    const r = await on('2026-12-20')
    expect(r.payload.paidAt).toBe('2026-12-20')
    expect(JSON.stringify(r.ui_blocks)).toContain('Finance counts the money on 2026-12-20 by bank transfer')
    expect((await on('2026-12-25')).payload.paidAt).toBe('2026-12-25')
    for (const bad of ['2026-12-26', '2026-02-30', 'yesterday']) expect((await on(bad)).summary).toBe('paidAt must be a YYYY-MM-DD date, today or earlier')
    db.queryOne.mockReset()
  })

  it('is asked how and when wherever an order is set to paid, and hands both on', async () => {
    const unpaid = { status: 'shipped', payment_status: 'unpaid', payment_mode: 'credit' }
    for (const [name, more] of [['propose_set_payment_status', {}], ['propose_update_order_status', { newStatus: 'delivered' }]] as const) {
      const ask = async (said: Record<string, unknown>, order = invoice(unpaid)) => {
        db.queryOne.mockResolvedValueOnce(order)
        return (await tool(name).handler({ orderNumber: 'ORD-1', paymentStatus: 'paid', ...more, ...said }, OWNER)) as any
      }
      expect((await ask({})).summary).toBe('paymentMode must be one of: cash, card, upi, bank_transfer, cheque, razorpay')
      expect((await ask({ paymentMode: 'credit' })).summary).toMatch(/^paymentMode must be one of/)
      const r = await ask({ paymentMode: 'cheque', paidAt: '2026-12-20' })
      expect(r.payload).toMatchObject({ paymentStatus: 'paid', paymentMode: 'cheque', paidAt: '2026-12-20' })
      expect(r.ui_blocks[0].effects).toContain('Finance counts the money on 2026-12-20 by cheque')
      // The courier's cash is its own way; a refund corrected back to paid keeps what the order knew.
      const cod = await ask({ ...(name === 'propose_update_order_status' ? { newStatus: 'delivered' } : {}) }, invoice({ status: 'shipped', payment_status: 'cod_collected' }))
      expect(cod.payload).toMatchObject({ paymentMode: 'cod', paidAt: null })
      const back = await ask({ override: true, overrideReason: 'Refunded by mistake' }, invoice({ payment_status: 'refunded', status: 'shipped' }))
      expect(back.payload).not.toHaveProperty('paymentMode')
    }
  })

  it('takes UPI in India only', async () => {
    db.queryOne.mockResolvedValueOnce(invoice())
    expect(((await markPaid.handler({ invoiceNumber: 'INV-1', paymentMode: 'upi' })) as any).payload.paymentMode).toBe('upi')
    region.getStoreRegion.mockResolvedValue(GERMANY)
    const refused = (await markPaid.handler({ invoiceNumber: 'INV-1', paymentMode: 'upi' })) as any
    expect(refused.summary).toBe('paymentMode must be one of: cash, card, bank_transfer, cheque, stripe, paypal, other')
  })
})

describe('marking an order shipped', () => {
  const ship = async (input: Record<string, unknown>, currency = 'INR') => {
    db.queryOne.mockResolvedValueOnce(invoice({ status: 'processing', payment_status: 'paid', source: 'online', shipping_provider: 'delhivery', currency }))
    return (await tool('mark_order_shipped').handler({ orderNumber: 'ORD-1', ...input }, OWNER)) as any
  }

  it('saves the AWB number in India, as it did', async () => {
    const r = await ship({ awbNumber: 'DEL1' })
    expect(r.confirmation).toBe('Move order ORD-1 from processing to shipped with AWB DEL1?')
    expect(r.payload).not.toHaveProperty('carrier')
    expect(JSON.stringify(await ship({}))).toContain('No AWB number — the customer gets no tracking link.')
  })

  it("asks for the carrier outside India and saves the parcel as the store's own", async () => {
    region.getStoreRegion.mockResolvedValue(GERMANY)
    const trackingNumber = '00340434161094042557'
    expect((await ship({ trackingNumber }, 'EUR')).summary).toContain('Which carrier has this parcel?')
    expect((await ship({ trackingNumber, carrier: 'DHL' }, 'EUR')).summary).toContain('DHL Express, DHL Paket, DHL eCommerce')
    const r = await ship({ trackingNumber, carrier: 'dhl paket' }, 'EUR')
    expect(r.payload).toMatchObject({ awbNumber: trackingNumber, carrier: 'DHL Paket', trackingUrl: expect.stringContaining(trackingNumber) })
    expect(r.confirmation).toBe(`Move order ORD-1 from processing to shipped with the DHL Paket tracking number ${trackingNumber}?`)
    expect(JSON.stringify([r.ui_blocks, (await ship({}, 'EUR')).ui_blocks])).not.toMatch(/AWB|Delhivery/)
    // DPD tracks per country: the store's own page.
    expect((await ship({ trackingNumber: '01234567890123', carrier: 'DPD' }, 'EUR')).payload.trackingUrl).toBe('https://my.dpd.de/redirect.aspx?action=1&pno=01234567890123')
  })
})

describe('refunding an order', () => {
  const paidWith = (gateway: string, currency: string) => {
    const row = { payment_gateway: gateway, transaction_id: 'tx_1', amount: '236.00', gateway_response: {}, currency }
    ;(db.queryMany as any).mockImplementation(async (sql: string) => (sql.includes('FROM payments') ? [row] : []))
    db.queryOne.mockResolvedValueOnce(invoice({ status: 'cancelled', payment_status: 'paid', source: 'online', currency }))
  }
  afterEach(() => void (db.queryMany as any).mockImplementation(async () => []))

  it('goes through Razorpay in India', async () => {
    paidWith('razorpay', 'INR')
    const options = (await tool('get_order_refund_options').handler({ orderNumber: 'ORD-1' }, OWNER)) as any
    expect(options.razorpay).toMatchObject({ available: true, amount: 236 })
    expect(options).not.toHaveProperty('gateway')
    expect(options.external.methods.map((m: any) => m.method)).toContain('upi')
    paidWith('razorpay', 'INR')
    const r = (await tool('propose_refund_order').handler({ orderNumber: 'ORD-1', method: 'razorpay', reason: 'Out of stock' }, OWNER)) as any
    expect(r.confirmation).toBe('Refund ₹236.00 on order ORD-1 via Razorpay?')
  })

  it("goes through the order's own gateway outside India", async () => {
    region.getStoreRegion.mockResolvedValue(GERMANY)
    paidWith('stripe', 'EUR')
    const options = (await tool('get_order_refund_options').handler({ orderNumber: 'ORD-1' }, OWNER)) as any
    expect(options.gateway).toMatchObject({ method: 'stripe', name: 'Stripe', available: true, amount: 236 })
    expect(options.external.methods.map((m: any) => m.method)).toEqual(['bank_transfer', 'manual_method', 'cash', 'cheque', 'other'])
    paidWith('stripe', 'EUR')
    const r = (await tool('propose_refund_order').handler({ orderNumber: 'ORD-1', method: 'stripe', reason: 'Out of stock' }, OWNER)) as any
    expect(r.confirmation).toBe('Refund €236.00 on order ORD-1 via Stripe?')
    expect(r.payload).toMatchObject({ method: 'stripe', amount: 236 })
    paidWith('stripe', 'EUR')
    const other = (await tool('propose_refund_order').handler({ orderNumber: 'ORD-1', method: 'paypal', reason: 'Out of stock' }, OWNER)) as any
    expect(other.summary).toBe('This order was paid through Stripe: use method stripe.')
    expect(JSON.stringify([options, r])).not.toMatch(/razorpay|UPI/i)
  })
})

describe('the words of the order tools', () => {
  it('name no AWB, UPI, Razorpay or cash on delivery outside India', () => {
    const abroad = ORDER_TOOLS.map(t => toolFor(t, countryLocale('DE'))!)
    expect(JSON.stringify(abroad.map(t => [t.description, t.inputSchema]))).not.toMatch(/awb|\bupi\b|\butr\b|razorpay|delhivery|\bcod\b|cod_/i)
    expect(toolFor(tool('mark_order_shipped'), countryLocale('IN'))).toBe(tool('mark_order_shipped'))
  })
})
