import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ ownerApi: vi.fn(), create: vi.fn(), central: vi.fn(), pay: vi.fn(), terms: vi.fn(), fix: vi.fn(), rate: vi.fn(async () => ({ ok: true, moved: 0 })), wallet: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@controller/lib/region/intl-billing', () => ({ platformPay: m.pay }))
vi.mock('@controller/lib/region/country-prices', () => ({ storeTerms: m.terms, fixTenantPrices: m.fix }))
vi.mock('@/lib/payments/wallet', () => ({ setWalletRate: m.rate, getTenantWallet: m.wallet }))
// The Wallet page, for what it hands its client.
vi.mock('@controller/lib/ecom/owner-context', () => ({ loadOwnerContext: async () => ({ tenant: { id: 'tenant-12345678', display_name: 'Acme' } }) }))
vi.mock('@/lib/payments/upi/creds', () => ({ walletUpiAvailable: async () => false }))
vi.mock('@/lib/billing/fx', () => ({ loadUsdInr: async () => ({ rate: 88 }) }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/wallet/WalletClient', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/_components/PageHeader', () => ({ default: () => null }))
vi.mock('@/lib/integrations/central', () => ({ centralRazorpay: m.central }))
vi.mock('@controller/lib/ecom/owner-api', () => ({ ownerApi: m.ownerApi }))
vi.mock('@/lib/payments/razorpay', () => ({ getCentralRazorpay: async () => ({ orders: { create: m.create } }) }))
vi.mock('@/lib/billing/topup', () => ({
  topupAmounts: (n: number, india = true) => ({ credit: n, gst: india ? n * 0.18 : 0, total: india ? n * 1.18 : n }),
  topupNotes: (t: { id: string }, n: number, india = true, own?: object) => ({ purpose: 'wallet_topup', tenant_id: t.id, amount: String(n), gst: india, ...own }),
}))

import { storeTermsOf, type TermsSet } from '@jeffi/pricing'
import { topupBody } from '@controller/lib/billing/topup-body'

import { POST } from '@controller/app/api/(ecom)/ecom/wallet/topup/create-order/route'
import WalletPage from '@controller/app/(ecom)/ecom/dashboard/wallet/page'

const req = (body: unknown) => new NextRequest('https://ecom.test/api/ecom/wallet/topup/create-order', { method: 'POST', body: JSON.stringify(body) })

describe('POST ecom wallet topup create-order', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.central.mockResolvedValue({ key_id: 'rzp_test_k', key_secret: 's' })
    m.pay.mockResolvedValue('india')
    m.ownerApi.mockResolvedValue({ owner: { id: 'o-1' }, tenant: { id: 'tenant-12345678' } })
  })

  it('passes through the auth rejection', async () => {
    m.ownerApi.mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 401 }))
    expect((await POST(req({ amountInr: 500 }))).status).toBe(401)
    expect(m.create).not.toHaveBeenCalled()
  })

  it('rejects an amount under 100', async () => {
    expect((await POST(req({ amountInr: 50 }))).status).toBe(400)
    expect((await POST(req({}))).status).toBe(400)
    expect(m.create).not.toHaveBeenCalled()
  })

  it('creates an order for the GST-inclusive total in paise', async () => {
    m.create.mockResolvedValue({ id: 'order_1', amount: 59000, currency: 'INR' })
    const res = await POST(req({ amountInr: 500 }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ orderId: 'order_1', amount: 59000, credit: 500, total: 590, keyId: 'rzp_test_k' })
    const arg = m.create.mock.calls[0][0]
    expect(arg).toMatchObject({ amount: 59000, currency: 'INR', notes: { purpose: 'wallet_topup', tenant_id: 'tenant-12345678' } })
    expect(arg.receipt.length).toBeLessThanOrEqual(40)
  })

  it('refuses a store abroad while cards from abroad are off, and charges it no GST once they are on', async () => {
    m.pay.mockResolvedValue('ask')
    const no = await POST(req({ amountInr: 500 }))
    expect(no.status).toBe(409)
    expect((await no.json()).error).toContain('support@jeffistores.in')
    expect(m.create).not.toHaveBeenCalled()

    m.pay.mockResolvedValue('card')
    m.create.mockResolvedValue({ id: 'order_2', amount: 50000, currency: 'INR' })
    expect(await (await POST(req({ amountInr: 500 }))).json()).toMatchObject({ orderId: 'order_2', credit: 500, gst: 0, total: 500 })
    expect(m.create.mock.calls[0][0]).toMatchObject({ amount: 50000, currency: 'INR', notes: { gst: false } })
  })

  // A made-up US version: 0.012 dollars a rupee, factor 1.1.
  const US: TermsSet = { id: 's-us', country: 'US', currency: 'USD', rate: 0.012, factor: 1.1, rateAsOf: '2026-12-28' }

  it('tops a store paying in its own currency up in it: the credit alone, its version in the notes and fixed only once paid', async () => {
    m.pay.mockResolvedValue('card')
    m.terms.mockResolvedValue(storeTermsOf({ india: false, switchOn: true, ticked: ['INR', 'USD'], fixed: null, live: US, subscribed: null }))
    expect((await POST(req({ amount: 1, currency: 'USD' }))).status).toBe(400)
    m.create.mockResolvedValue({ id: 'order_usd', amount: 1000, currency: 'USD' })
    expect(await (await POST(req({ amount: 10, currency: 'USD' }))).json()).toMatchObject({ orderId: 'order_usd', amount: 1000, currency: 'USD', credit: 10, gst: 0, total: 10 })
    expect(m.create.mock.calls[0][0]).toMatchObject({ amount: 1000, currency: 'USD', notes: { currency: 'USD', minor: 1000, perInr: 0.012 * 1.1, setId: 's-us', gst: false, amount: '757.58' } })
    expect(m.fix).not.toHaveBeenCalled()
    expect(m.rate).not.toHaveBeenCalled()
  })

  it('charges exactly what the Wallet page sends for a wallet without a rate', async () => {
    m.pay.mockResolvedValue('card')
    m.terms.mockResolvedValue(storeTermsOf({ india: false, switchOn: true, ticked: ['INR', 'USD'], fixed: null, live: US, subscribed: null }))
    m.wallet.mockResolvedValue({ balance: 0, minBalance: 0, currency: 'INR', unlimited: false, ledger: [] })
    const page: any = await WalletPage()
    const client = page.props.children.find((c: any) => c?.props?.tenantName)
    expect(client.props).toMatchObject({ pay: 'card', own: { currency: 'USD', min: 2, amounts: [10, 20, 50, 100] }, initial: { balance: 0 } })
    m.create.mockResolvedValue({ id: 'order_usd', amount: 2000, currency: 'USD' })
    const res = await POST(req(topupBody(client.props.own.amounts[1], client.props.own)))
    expect(res.status).toBe(200)
    expect(m.create.mock.calls[0][0]).toMatchObject({ amount: 2000, currency: 'USD' })
  })

  it('asks for a reload when the body is in another currency than the one charged', async () => {
    m.pay.mockResolvedValue('card')
    m.terms.mockResolvedValue(storeTermsOf({ india: false, switchOn: true, ticked: ['INR', 'USD'], fixed: null, live: US, subscribed: null }))
    for (const body of [{ amountInr: 1000 }, { amount: 1000, currency: 'INR' }]) {
      const res = await POST(req(body))
      expect(res.status).toBe(409)
      expect(await res.json()).toMatchObject({ code: 'reload' })
    }
    m.pay.mockResolvedValue('india')
    for (const body of [{ amount: 20, currency: 'USD' }, { amount: 20 }]) expect((await POST(req(body))).status).toBe(409)
    expect(m.create).not.toHaveBeenCalled()
  })

  it('refuses and logs a top-up in its currency once it is no longer ticked', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    m.pay.mockResolvedValue('card')
    m.terms.mockResolvedValue(storeTermsOf({ india: false, switchOn: true, ticked: ['INR'], fixed: US, live: null, subscribed: 'USD' }))
    expect((await POST(req({ amount: 10 }))).status).toBe(409)
    expect(m.create).not.toHaveBeenCalled()
    expect(err).toHaveBeenCalledWith(expect.stringContaining('USD'))
  })

  it('500s with the Razorpay description when order creation fails', async () => {
    m.create.mockRejectedValue({ error: { description: 'Bad request' } })
    const res = await POST(req({ amountInr: 500 }))
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('Bad request')
  })
})
