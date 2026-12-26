import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@jeffi/tenancy', () => ({ withTransaction: vi.fn() }))
vi.mock('../../src/lib/converted-invoice', () => ({ unnumbered: vi.fn(async () => false), mailIfItWaited: vi.fn() }))
vi.mock('../../src/lib/invoice', () => ({
  createDraftInvoice: vi.fn(),
  assignInvoiceNumber: vi.fn(),
  generateOrderInvoice: vi.fn(),
}))
vi.mock('../../src/lib/store-region', async importOriginal => {
  const { INDIA_REGION } = await import('@jeffi/i18n')
  return { ...(await importOriginal<typeof import('../../src/lib/store-region')>()), getStoreRegion: vi.fn(async () => INDIA_REGION) }
})

import { draft, number, generate } from '../../src/admin/invoices/system.js'
import { withTransaction } from '@jeffi/tenancy'
import { createDraftInvoice, assignInvoiceNumber, generateOrderInvoice } from '../../src/lib/invoice'
import { getStoreRegion } from '../../src/lib/store-region'
import { mailIfItWaited, unnumbered } from '../../src/lib/converted-invoice'

const ctx = (id = 'ord-1') => ({ params: Promise.resolve({ id }) })

beforeEach(() => vi.clearAllMocks())

describe('system routes (no admin session)', () => {
  it('draft creates a draft invoice and returns ok', async () => {
    const res = await draft({} as any, ctx('ord-9'))
    expect(createDraftInvoice).toHaveBeenCalledWith('ord-9')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })

  it('number assigns within a transaction and echoes the invoice number', async () => {
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn('client'))
    vi.mocked(assignInvoiceNumber).mockResolvedValue('JS/24-25/001' as any)
    const res = await number({} as any, ctx('ord-2'))
    expect(assignInvoiceNumber).toHaveBeenCalledWith('client', 'ord-2', expect.anything())
    expect(await res.json()).toEqual({ ok: true, invoice_number: 'JS/24-25/001' })
  })

  it('has the invoice mailed when the number is new, not again for one it had', async () => {
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn('client'))
    await number({} as any, ctx('ord-2'))
    vi.mocked(generateOrderInvoice).mockResolvedValue(null as any)
    await generate({} as any, ctx('ord-2'))
    expect(mailIfItWaited).not.toHaveBeenCalled()

    vi.mocked(unnumbered).mockResolvedValueOnce(true)
    await number({} as any, ctx('ord-5'))
    vi.mocked(generateOrderInvoice).mockResolvedValue(Buffer.from('%PDF') as any)
    await generate({} as any, ctx('ord-6'))
    expect(vi.mocked(mailIfItWaited).mock.calls).toEqual([['ord-5'], ['ord-6']])
  })

  it('number reads the store region before the transaction and passes it in', async () => {
    const jp = { country: 'JP', currency: 'JPY', timeZone: 'Asia/Tokyo', taxRegime: 'none', fyStartMonth: 4, isIndia: false }
    vi.mocked(getStoreRegion).mockResolvedValueOnce(jp as any)
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn('client'))
    await number({} as any, ctx('ord-4'))
    expect(assignInvoiceNumber).toHaveBeenCalledWith('client', 'ord-4', jp)
    expect(vi.mocked(getStoreRegion).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(withTransaction).mock.invocationCallOrder[0])
  })

  it('generate returns 204 when there is no PDF', async () => {
    vi.mocked(generateOrderInvoice).mockResolvedValue(null as any)
    const res = await generate({} as any, ctx())
    expect(res.status).toBe(204)
  })

  it('generate returns the PDF with content-type and length', async () => {
    const pdf = Buffer.from('%PDF-xyz')
    vi.mocked(generateOrderInvoice).mockResolvedValue(pdf as any)
    const res = await generate({} as any, ctx('ord-3'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(res.headers.get('content-length')).toBe(String(pdf.length))
    expect(Buffer.from(await res.arrayBuffer())).toEqual(pdf)
  })
})
