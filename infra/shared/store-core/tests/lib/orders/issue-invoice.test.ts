import { describe, it, expect, vi } from 'vitest'

const gst = vi.hoisted(() => ({
  getFinancialYear: vi.fn(() => '2026-27'),
  generateInvoiceNumber: vi.fn((p: string, fy: string, seq: number) => `${p}/${fy}/${seq}`),
  getNextInvoiceSequence: vi.fn(async () => 42),
}))
vi.mock('@/lib/catalog/gst', () => gst)
const region = vi.hoisted(() => ({
  getStoreRegion: vi.fn(async () => ({ country: 'IN', currency: 'INR', timeZone: 'Asia/Kolkata', taxRegime: 'in_gst', fyStartMonth: 4, isIndia: true })),
}))
vi.mock('@/lib/region/store-region-server', () => region)

import { issueOrderInvoice } from '@/lib/orders/issue-invoice'
import { defaultsForCountry, type StoreRegion } from '@/lib/region/store-region'

function client(prefixRow?: { value: string } | undefined) {
  return { query: vi.fn(async () => ({ rows: prefixRow ? [prefixRow] : [] })) } as any
}

describe('issueOrderInvoice', () => {
  it('numbers and records the invoice with the configured prefix', async () => {
    const c = client({ value: 'ACME' })
    const at = new Date('2026-05-01T00:00:00.000Z')
    const r = await issueOrderInvoice(c, 'order-1', at)

    expect(r).toEqual({ invoiceNumber: 'ACME/2026-27/42', invoiceDate: at.toISOString(), financialYear: '2026-27', sequence: 42 })
    expect(gst.getFinancialYear).toHaveBeenCalledWith(at)
    expect(gst.getNextInvoiceSequence).toHaveBeenCalledWith(c, '2026-27')
    expect(gst.generateInvoiceNumber).toHaveBeenCalledWith('ACME', '2026-27', 42)

    // prefix read, the store's number format read, then UPDATE orders, then INSERT invoices
    expect(c.query).toHaveBeenNthCalledWith(1, "SELECT value FROM site_settings WHERE key = 'invoice_prefix'")
    expect(c.query).toHaveBeenNthCalledWith(2, 'SELECT value FROM site_settings WHERE key = $1', ['number_formats'])
    const [updSql, updParams] = c.query.mock.calls[2]
    expect(updSql).toContain('UPDATE orders SET invoice_number')
    expect(updParams).toEqual(['ACME/2026-27/42', at.toISOString(), 'order-1'])
    const [insSql, insParams] = c.query.mock.calls[3]
    expect(insSql).toContain('INSERT INTO invoices')
    expect(insParams).toEqual(['order-1', 'ACME/2026-27/42', '2026-27', 42])
  })

  it("prints the store's own format when it has one, dated by the invoice", async () => {
    const format = { blocks: [{ type: 'text', value: 'AC' }, { type: 'year', digits: 2 }, { type: 'fy', style: 'dash' }, { type: 'counter', length: 4, start: 1, restart: 'fy' }], separator: '/', random: { length: 0, chars: 'mixed' } }
    const c = { query: vi.fn(async (_sql: string, p?: unknown[]) => ({ rows: [{ value: p?.[0] === 'number_formats' ? JSON.stringify({ v: 1, kinds: { invoice: { format, since: '' } } }) : 'ACME' }] })) } as any
    expect((await issueOrderInvoice(c, 'order-7', new Date('2026-05-01T00:00:00.000Z'))).invoiceNumber).toBe('AC/26/26-27/0042')
  })

  it('falls back to the JS prefix when no site setting', async () => {
    const c = client(undefined)
    const r = await issueOrderInvoice(c, 'order-2', new Date('2026-05-01T00:00:00.000Z'))
    expect(r.invoiceNumber).toBe('JS/2026-27/42')
    expect(gst.generateInvoiceNumber).toHaveBeenCalledWith('JS', '2026-27', 42)
  })

  it("numbers a German store's invoice in its own year, as document-service does; India keeps the April series", async () => {
    const at = new Date('2027-02-10T12:00:00.000Z')
    const DE: StoreRegion = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const de = await issueOrderInvoice(client({ value: 'ACME' }), 'order-4', at, DE)
    expect(de).toMatchObject({ financialYear: '2027', invoiceNumber: 'ACME/2027/42' })
    expect(gst.getFinancialYear).not.toHaveBeenCalled()

    // No region given: the store's is read.
    region.getStoreRegion.mockResolvedValueOnce(DE as any)
    expect((await issueOrderInvoice(client({ value: 'ACME' }), 'order-5', at)).financialYear).toBe('2027')

    const india = await issueOrderInvoice(client({ value: 'ACME' }), 'order-6', at)
    expect(india.financialYear).toBe('2026-27')
    expect(gst.getFinancialYear).toHaveBeenCalledWith(at)
  })

  it('defaults the issue date to now', async () => {
    const c = client({ value: 'JS' })
    const before = Date.now()
    const r = await issueOrderInvoice(c, 'order-3')
    const t = new Date(r.invoiceDate).getTime()
    expect(t).toBeGreaterThanOrEqual(before)
    expect(t).toBeLessThanOrEqual(Date.now())
  })
})
