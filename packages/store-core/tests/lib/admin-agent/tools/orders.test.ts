import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const db = vi.hoisted(() => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(async () => []) }))
vi.mock('@/lib/shared/db', () => db)
// Undefined reads as India; a test abroad sets the region.
const region = vi.hoisted(() => ({ getStoreRegion: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => region)

import { ORDER_TOOLS } from '@/lib/admin-agent/tools/orders'

const markPaid = ORDER_TOOLS.find(t => t.name === 'propose_mark_invoice_paid')!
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
  it('keeps an Indian invoice in rupees on the day it had', async () => {
    db.queryOne.mockResolvedValueOnce(invoice())
    const r = (await markPaid.handler({ invoiceNumber: 'INV-1', paymentMode: 'cash' })) as any
    expect(r.confirmation).toBe('Mark invoice INV-1 (₹236.00) as paid via cash?')
    expect(JSON.stringify(r.ui_blocks)).toContain('₹236.00 by cash on 2026-12-24')
    expect(region.getStoreRegion).not.toHaveBeenCalled()
  })

  it("reads an invoice abroad in its currency, dated on the store's clock", async () => {
    region.getStoreRegion.mockResolvedValue({ country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'simple', fyStartMonth: 1, isIndia: false })
    db.queryOne.mockResolvedValueOnce(invoice({ currency: 'EUR' }))
    const r = (await markPaid.handler({ invoiceNumber: 'INV-1', paymentMode: 'cash' })) as any
    expect(r.confirmation).toBe('Mark invoice INV-1 (€236.00) as paid via cash?')
    expect(JSON.stringify(r.ui_blocks)).toContain('€236.00 by cash on 2026-12-25')
    expect(r.payload.paidAt).toBeNull()
  })
})
