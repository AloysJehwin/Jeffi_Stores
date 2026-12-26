import { describe, it, expect, vi } from 'vitest'
import Fastify from 'fastify'

vi.mock('@jeffi/tenancy', async importOriginal => ({
  ...(await importOriginal<any>()),
  runAsPlatform: (fn: () => unknown) => fn(),
  runWithTenant: (_tenant: unknown, fn: () => unknown) => fn(),
  queryOne: vi.fn(async () => null),
  queryMany: vi.fn(async () => []),
}))
vi.mock('../src/tenant/loaders', async importOriginal => ({ ...(await importOriginal<any>()), loadInvoice: vi.fn() }))
vi.mock('../src/lib/store-region', async importOriginal => ({ ...(await importOriginal<any>()), getStoreRegion: vi.fn() }))

import { queryMany } from '@jeffi/tenancy'
import { defaultsForCountry, INDIA_REGION } from '@jeffi/i18n'
import { publicRoutes } from '../src/tenant/public'
import { loadInvoice } from '../src/tenant/loaders'
import { getStoreRegion } from '../src/lib/store-region'

describe('public token routes', () => {
  it('404s on a non-tenant host and on a malformed token', async () => {
    const app = Fastify()
    await app.register(publicRoutes)
    expect((await app.inject({ url: '/t/invoice/nope', headers: { host: 'localhost' } })).statusCode).toBe(404)
    expect((await app.inject({ url: '/t/invoice/nope', headers: { host: 'invoice-x.localhost' } })).statusCode).toBe(404)
  })

  it('hands the store region to the page: a German invoice prints euros and BIC, not a tax invoice', async () => {
    const token = '00000000-0000-4000-8000-000000000001'
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') } as any)
    vi.mocked(loadInvoice).mockResolvedValue({
      order: {
        invoice_number: 'INV/DE/9', status: 'completed', source: 'online', created_at: '2026-12-20T10:00:00.000Z', view_token: token,
        currency: 'EUR', total_amount: 42, taxable_amount: 0, cgst_amount: 0, sgst_amount: 0, igst_amount: 0,
      },
      items: [{ product_name: 'Lamp', quantity: 1, total_price: 42, unit_price: 42 }],
      settings: { business_trade_name: 'Jeffi GmbH', bank_account: 'DE89370400440532013000', bank_ifsc: 'DEUTDEFFXXX' },
    } as any)
    const app = Fastify()
    await app.register(publicRoutes)
    // invoice.<root> is the platform store's own document host.
    const res = await app.inject({ url: `/t/invoice/${token}`, headers: { host: 'invoice.localhost' } })
    expect(res.statusCode).toBe(200)
    expect(getStoreRegion).toHaveBeenCalledTimes(1)
    expect(res.body).toContain('€42.00')
    expect(res.body).toContain('>BIC<')
    expect(res.body).toContain('tracking-tight">Invoice</h1>')
    expect(res.body).not.toContain('TAX INVOICE')
    expect(res.body).not.toContain('₹')
    expect(res.body).toContain('<html lang="en"><head>')
  })

  it('an Indian invoice lists the services bought and names the cash fee, so its rows add up', async () => {
    const token = '00000000-0000-4000-8000-000000000003'
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION as any)
    vi.mocked(loadInvoice).mockResolvedValue({
      // 1,000 less a business discount of 100, a warranty of 200 and a fee of 50.
      order: {
        id: 'o1', invoice_number: 'INV/26-27/9', status: 'delivered', source: 'online', created_at: '2026-12-20T10:00:00.000Z', view_token: token,
        total_amount: 1150, taxable_amount: 0, business_discount_amount: 100, cod_fee_amount: 50,
      },
      items: [{ id: 'l1', product_name: 'Drill', quantity: 1, total_price: 1000, unit_price: 1000 }],
      settings: { business_trade_name: 'Jeffi Trade' },
    } as any)
    vi.mocked(queryMany).mockResolvedValueOnce([
      { order_item_id: 'l1', kind: 'warranty', name: 'Care plan', duration_months: 12, cover_type: 'warranty', quantity: '1', unit_price: '200', total_price: '200', gst_rate: '18' },
    ] as any)
    const app = Fastify()
    await app.register(publicRoutes)
    const { body } = await app.inject({ url: `/t/invoice/${token}`, headers: { host: 'invoice.localhost' } })
    expect(body).toContain('Care plan (1 yr warranty) - Drill')
    expect(body).toContain('₹200.00</td>')
    expect(body).toMatch(/COD handling fee<\/span><span>₹50\.00</)
    // The discount is the goods' alone: 10% off the drill, none off the warranty.
    expect(body.match(/10\.00%/g)).toHaveLength(1)
  })

  it('an invoice for an Arabic reader runs right to left', async () => {
    const token = '00000000-0000-4000-8000-000000000002'
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') } as any)
    vi.mocked(loadInvoice).mockResolvedValue({
      order: {
        invoice_number: 'INV/DE/10', status: 'completed', source: 'online', created_at: '2026-12-20T10:00:00.000Z', view_token: token,
        currency: 'EUR', total_amount: 42, taxable_amount: 0, cgst_amount: 0, sgst_amount: 0, igst_amount: 0, recipient_locale: 'ar',
      },
      items: [{ product_name: 'Lamp', quantity: 1, total_price: 42, unit_price: 42 }],
      settings: { business_trade_name: 'Jeffi GmbH' },
    } as any)
    const app = Fastify()
    await app.register(publicRoutes)
    const res = await app.inject({ url: `/t/invoice/${token}`, headers: { host: 'invoice.localhost' } })
    expect(res.statusCode).toBe(200)
    expect(res.body).toContain('<html lang="ar" dir="rtl"><head>')
  })
})
