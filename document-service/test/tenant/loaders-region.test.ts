import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@jeffi/tenancy', () => ({ queryMany: vi.fn(), queryOne: vi.fn() }))
vi.mock('../../src/lib/invoice-pdf.js', () => ({ generateInvoicePDF: vi.fn() }))
vi.mock('../../src/lib/receipt-pdf.js', () => ({ generateReceiptPDF: vi.fn() }))
vi.mock('../../src/lib/quotation-pdf.js', () => ({ generateQuotationPDF: vi.fn() }))
vi.mock('../../src/lib/po-pdf.js', () => ({ generatePurchaseOrderPDF: vi.fn() }))
vi.mock('../../src/lib/store-region.js', async importOriginal => ({ ...(await importOriginal<any>()), getStoreRegion: vi.fn() }))

import { INDIA_REGION, defaultsForCountry } from '@jeffi/i18n'
import { queryMany, queryOne } from '@jeffi/tenancy'
import { invoicePdf, loadInvoice, purchaseOrderPdf, quotationPdf } from '../../src/tenant/loaders.js'
import { generateInvoicePDF } from '../../src/lib/invoice-pdf.js'
import { generateReceiptPDF } from '../../src/lib/receipt-pdf.js'
import { generateQuotationPDF } from '../../src/lib/quotation-pdf.js'
import { generatePurchaseOrderPDF } from '../../src/lib/po-pdf.js'
import { getStoreRegion } from '../../src/lib/store-region.js'

const DE = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
const PDF = Buffer.from('%PDF')

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(queryMany).mockResolvedValue([])
  vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
  vi.mocked(generateInvoicePDF).mockResolvedValue(PDF as any)
  vi.mocked(generateReceiptPDF).mockResolvedValue(PDF as any)
  vi.mocked(generateQuotationPDF).mockResolvedValue(PDF as any)
  vi.mocked(generatePurchaseOrderPDF).mockResolvedValue(PDF as any)
})

// Each document is asked for twice, from a German store and then an Indian one.
const twice = async (load: () => Promise<unknown>) => {
  for (const region of [DE, INDIA_REGION]) {
    vi.mocked(getStoreRegion).mockResolvedValueOnce(region)
    await load()
  }
}

describe('public documents carry the store region and the row currency', () => {
  it('reads the buyer country with the order', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(null as any)
    await loadInvoice('tok')
    expect(vi.mocked(queryOne).mock.calls[0][0]).toContain('a.country_code')
  })

  it('invoice: the region on the seller, the order currency, the buyer country', async () => {
    const order = {
      source: 'online', order_number: 'O-1', invoice_number: 'INV/2026/1', created_at: '2026-12-31', status: 'confirmed',
      currency: 'EUR', country_code: 'DE', tax_amount: '0', cgst_amount: '0', sgst_amount: '0', igst_amount: '0',
    }
    await twice(() => invoicePdf({ order, items: [], settings: {} } as any))
    const [abroad, india] = vi.mocked(generateInvoicePDF).mock.calls
    expect(abroad[2].region).toEqual(DE)
    expect(india[2].region).toEqual(INDIA_REGION)
    expect(abroad[0].currency).toBe('EUR')
    expect(abroad[3].country_code).toBe('DE')
  })

  it('invoice: names the hand-paid method and the typed carrier abroad, and keeps the Indian words', async () => {
    const order = {
      id: 'o1', source: 'online', order_number: 'O-1', invoice_number: 'INV/2026/1', created_at: '2026-12-31', status: 'shipped', payment_status: 'paid',
      payment_mode: 'manual_method', courier_name: 'DHL Paket', awb_number: '00340434161094000001', tax_amount: '0',
    }
    vi.mocked(queryOne).mockResolvedValue({ name: 'PayPal (EUR)' } as any)
    await twice(() => invoicePdf({ order, items: [], settings: {} } as any))
    const [abroad, india] = vi.mocked(generateInvoicePDF).mock.calls.map(c => c[0])
    expect(abroad).toMatchObject({ payment_mode: 'PayPal (EUR)', tracking_number: '00340434161094000001', shipping_method: 'DHL Paket' })
    expect(india).toMatchObject({ payment_mode: 'Online Payment', tracking_number: '', shipping_method: '' })

    // Paid on the counter: no method to name, and nothing made up in its place.
    vi.mocked(getStoreRegion).mockResolvedValueOnce(DE)
    await invoicePdf({ order: { ...order, payment_mode: 'cash', courier_name: null, awb_number: null }, items: [], settings: {} } as any)
    expect(vi.mocked(generateInvoicePDF).mock.calls[2][0]).toMatchObject({ payment_mode: '', tracking_number: '', shipping_method: '' })
  })

  it('invoice: abroad a business buyer gets it with their company and tax ID; the Indian one keeps the order alone', async () => {
    const order = { id: 'o1', user_id: 'u1', source: 'business', invoice_number: 'INV/2026/1', created_at: '2026-12-31', status: 'confirmed', full_name: 'Petra Beispiel', tax_amount: '0' }
    vi.mocked(queryOne).mockResolvedValue({ company_name: ' Beispiel Handels GmbH ', gst_number: 'DE123456789' } as any)
    await twice(() => invoicePdf({ order, items: [], settings: {} } as any))
    const [abroad, india] = vi.mocked(generateInvoicePDF).mock.calls
    expect([abroad[0].buyer_gstin, abroad[3].company, abroad[3].full_name]).toEqual(['DE123456789', 'Beispiel Handels GmbH', 'Petra Beispiel'])
    expect([india[0].buyer_gstin, india[3].company]).toEqual([null, undefined])
    expect(queryOne).toHaveBeenCalledTimes(1)

    // The one staff typed on the invoice wins, and the page shows the same buyer.
    vi.mocked(getStoreRegion).mockResolvedValueOnce(DE)
    vi.mocked(queryOne).mockResolvedValueOnce({ ...order, buyer_gstin: 'ATU12345678' } as any)
    expect((await loadInvoice('tok'))?.order).toMatchObject({ buyer_company: 'Beispiel Handels GmbH', buyer_tax_id: 'ATU12345678' })
  })

  it('invoice page: the order comes with the name of the method it is paid by hand with', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ id: 'o1', payment_mode: 'manual_method' } as any).mockResolvedValueOnce({ name: 'Wise' } as any)
    expect((await loadInvoice('tok'))?.order.payment_method_name).toBe('Wise')
    expect(vi.mocked(queryOne).mock.calls[1][1]).toEqual(['o1', 'manual_method'])
    vi.mocked(queryOne).mockResolvedValueOnce({ id: 'o2', payment_mode: 'cod' } as any)
    expect((await loadInvoice('tok'))?.order).toMatchObject({ payment_mode: 'cod', payment_method_name: null })
    expect(queryOne).toHaveBeenCalledTimes(3)
  })

  it('cash sale receipt: the region on the seller and the sale currency', async () => {
    const order = { source: 'cash_sale', invoice_number: 'CS/1', invoice_date: '2026-12-31T20:00:00Z', total_amount: '10', currency: 'EUR' }
    await twice(() => invoicePdf({ order, items: [], settings: {} } as any))
    const [abroad, india] = vi.mocked(generateReceiptPDF).mock.calls
    expect(abroad[2].region).toEqual(DE)
    expect(india[2].region).toEqual(INDIA_REGION)
    expect(abroad[0].currency).toBe('EUR')
  })

  it('quotation and purchase order: the region on the seller', async () => {
    await twice(() => quotationPdf({ qt: { quote_number: 'QT/1', currency: 'EUR' }, items: [], settings: {} } as any))
    await twice(() => purchaseOrderPdf({ po: { po_number: 'PO/1', currency: 'EUR' }, items: [], settings: {} } as any))
    const quotes = vi.mocked(generateQuotationPDF).mock.calls
    const orders = vi.mocked(generatePurchaseOrderPDF).mock.calls
    expect(quotes.map(c => c[2].region)).toEqual([DE, INDIA_REGION])
    expect(orders.map(c => c[2].region)).toEqual([DE, INDIA_REGION])
    expect(quotes[0][0].currency).toBe('EUR')
    expect(orders[0][0].currency).toBe('EUR')
  })
})
