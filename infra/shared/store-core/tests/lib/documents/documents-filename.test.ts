import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFDocument } from 'pdf-lib'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/integrations/resolve', () => ({ resolveDelhiveryToken: vi.fn() }))
vi.mock('@/lib/documents/shipping-label-pdf', () => ({ buildLabelPDF: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))

import { queryMany } from '@/lib/shared/db'
import { resolveDelhiveryToken } from '@/lib/integrations/resolve'
import { buildLabelPDF } from '@/lib/documents/shipping-label-pdf'
import { buildOrderDocuments, documentsFilename } from '@/lib/documents/order-documents'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

afterEach(() => {
  vi.useRealTimers()
})

describe('documentsFilename', () => {
  it('names a single order after its number, and a set after its kind, on the store\'s day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    // Already 1 Jan in India, still 31 Dec in Berlin.
    vi.setSystemTime(new Date('2026-12-31T20:00:00Z'))
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
    expect(await documentsFilename(['packing_slip'], ['ON-001'])).toBe('Packing-slip_ON-001_2027-01-01.pdf')
    expect(await documentsFilename(['packing_slip'], ['ON-001', 'ON-002'])).toBe('Packing-slips_2027-01-01.pdf')
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    expect(await documentsFilename(['invoice', 'label'], ['ON-001'])).toBe('Order-documents_ON-001_2026-12-31.pdf')
  })
})

describe('buildOrderDocuments, shipping labels', () => {
  const row = (id: string, o: object) => ({ id, order_number: id, items: [], digital_item_count: 0, ...o })
  const build = () =>
    buildOrderDocuments({ orderIds: ['ON-1', 'ON-2'], docs: ['label'], labelSize: '4x6', admin: { adminId: 'a1', role: 'admin', scopes: [] } as never })

  beforeEach(async () => {
    vi.clearAllMocks()
    const page = await PDFDocument.create()
    page.addPage()
    const bytes = await page.save()
    vi.mocked(buildLabelPDF).mockImplementation(async () => bytes as never)
    vi.mocked(resolveDelhiveryToken).mockResolvedValue('')
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
    vi.mocked(queryMany).mockResolvedValue([
      row('ON-1', { awb_number: '111', shipping_provider: 'delhivery' }),
      row('ON-2', { awb_number: 'DHL1', shipping_provider: 'manual' }),
    ])
  })

  it("prints none for a parcel sent with the store's own carrier", async () => {
    const built = await build()
    expect(vi.mocked(buildLabelPDF).mock.calls.map(c => c[1])).toEqual(['111'])
    expect(built?.skipped.label).toEqual(['ON-2'])
  })

  it('prints none abroad', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    await expect(build()).rejects.toThrow('No shipping label available for these orders yet.')
    expect(buildLabelPDF).not.toHaveBeenCalled()
  })
})
