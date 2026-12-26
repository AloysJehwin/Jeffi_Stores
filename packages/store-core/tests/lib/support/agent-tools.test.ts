import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  getStoreRegion: vi.fn(),
  checkoutServiceability: vi.fn(),
  getOrderItemsPolicy: vi.fn(),
  getBusinessValues: vi.fn(),
  monthlyLimitApplies: vi.fn(),
  supportPolicy: vi.fn(),
  trackOrder: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ queryOne: m.queryOne, queryMany: m.queryMany }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: m.getStoreRegion }))
vi.mock('@/lib/shipping/serviceability', () => ({ checkoutServiceability: m.checkoutServiceability }))
vi.mock('@/lib/shipping/track', () => ({ trackOrder: m.trackOrder }))
vi.mock('@/lib/catalog/return-policy', () => ({ getOrderItemsPolicy: m.getOrderItemsPolicy }))
vi.mock('@/lib/catalog/site-controls', () => ({ getBusinessValues: m.getBusinessValues }))
vi.mock('@/lib/catalog/brand', () => ({ platformBrandName: () => 'Jeffi Stores' }))
vi.mock('@/lib/customer-agent/tools', () => ({
  getCustomerTool: (name: string) => ({ name, description: name, inputSchema: { type: 'object', properties: {} }, handler: vi.fn() }),
}))
vi.mock('@/lib/orders/address-change', () => ({ addressChangeBlockReason: vi.fn(), ADDRESS_SNAPSHOT_COLUMNS: 'full_name' }))
vi.mock('@/lib/orders/address-change-request', () => ({ ORDER_ADDRESS_SELECT: 'SELECT 1' }))
vi.mock('@/lib/orders/orders', () => ({ CANCELLABLE_STATUSES: ['pending', 'confirmed', 'processing'] }))
vi.mock('@/lib/orders/returns', () => ({ monthlyLimitApplies: m.monthlyLimitApplies, RETURN_REASONS: ['defective', 'other'], RETURNABLE_ORDER_STATUSES: ['delivered', 'return_rejected'] }))
vi.mock('@/lib/support/agent/policy-copy', () => ({ supportPolicy: m.supportPolicy }))

import { getSupportTool, runSupportTool } from '@/lib/support/agent/tools'
import { countryLocale } from '@/lib/ai/prompt-locale'
import { INDIA_REGION } from '@jeffi/i18n'

const GERMANY = { ...INDIA_REGION, country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
const ctx = { session: { customer_lang: 'de' } as any, userId: 'u1', brand: 'Acme' }
const order = (o: Record<string, unknown> = {}) => ({
  id: 'o1', order_number: 'A-1', status: 'confirmed', payment_status: 'unpaid', payment_mode: 'prepaid', total_amount: '1234.5', currency: 'EUR',
  created_at: '2026-12-24T23:30:00Z', courier_edd: '2026-12-26', awb_number: null, ...o,
})

beforeEach(() => {
  vi.clearAllMocks()
  m.queryMany.mockResolvedValue([])
})

describe('order amounts and days', () => {
  it("keeps India's rupees and Indian days", async () => {
    m.getStoreRegion.mockResolvedValue(INDIA_REGION)
    m.queryOne.mockResolvedValueOnce(order({ currency: 'INR' }))
    m.queryMany.mockResolvedValueOnce([{ order_item_id: 'i1', product_name: 'Bolt', quantity: 2, total_price: '99.6' }])
    const { data } = (await runSupportTool('get_order_details', { orderNumber: 'A-1' }, ctx)) as any
    expect(data).toMatchObject({ total: '₹1,235', placed: '25 Dec 2026', expectedDelivery: '26 Dec 2026' })
    expect(data.items[0].total_price).toBe('₹100')
  })

  it("shows the order's currency and the store's day abroad", async () => {
    m.getStoreRegion.mockResolvedValue(GERMANY)
    m.queryOne.mockResolvedValueOnce(order())
    m.queryMany.mockResolvedValueOnce([{ order_item_id: 'i1', product_name: 'Bolt', quantity: 2, total_price: '99.6' }])
    const { data } = (await runSupportTool('get_order_details', { orderNumber: 'A-1' }, ctx)) as any
    expect(data).toMatchObject({ total: '€1,234.50', placed: '25 Dec 2026', expectedDelivery: '26 Dec 2026' })
    expect(data.items[0].total_price).toBe('€99.60')
    expect(JSON.stringify(data)).not.toContain('₹')
  })

  it("names the order's currency when a cancellation is proposed abroad", async () => {
    m.getStoreRegion.mockResolvedValue(GERMANY)
    m.queryOne.mockResolvedValueOnce(order())
    const res = await runSupportTool('propose_cancel_order', { orderNumber: 'A-1' }, ctx)
    expect(res.proposal?.detail).toBe('€1,234.50 · confirmed')
  })
})

describe('a parcel in the assistant\'s answers', () => {
  const sent = order({ status: 'shipped', awb_number: '00340434', courier_name: 'DHL Paket' })
  const at = (day: number) => ({ date: `2026-12-${day}T10:00:00Z`, location: null, activity: `Day ${day}`, instructions: null, scanType: null })

  it("is an AWB in India, whose courier lists the oldest scan first", async () => {
    m.getStoreRegion.mockResolvedValue(INDIA_REGION)
    m.queryOne.mockResolvedValueOnce({ ...sent, currency: 'INR' })
    m.trackOrder.mockResolvedValueOnce({ awb: '00340434', status: 'In transit', scans: [14, 15, 16, 17, 18, 19].map(at) })
    const { data } = (await runSupportTool('track_order', { orderNumber: 'A-1' }, ctx)) as any
    expect(data.awb).toBe('00340434')
    expect(data).not.toHaveProperty('trackingNumber')
    expect(data.latestScans.map((s: any) => s.activity)).toEqual(['Day 19', 'Day 18', 'Day 17', 'Day 16', 'Day 15'])
  })

  it("is a tracking number with its carrier abroad, where staff's latest update comes first", async () => {
    m.getStoreRegion.mockResolvedValue(GERMANY)
    m.queryOne.mockResolvedValueOnce(sent)
    m.trackOrder.mockResolvedValueOnce({
      awb: '00340434', status: 'In transit', carrier: 'DHL Paket', trackingUrl: 'https://dhl.example/00340434', manual: true, scans: [19, 18, 17, 16, 15, 14].map(at),
    })
    const { data } = (await runSupportTool('track_order', { orderNumber: 'A-1' }, ctx)) as any
    expect(data).toMatchObject({ trackingNumber: '00340434', carrier: 'DHL Paket', trackingLink: 'https://dhl.example/00340434' })
    expect(data).not.toHaveProperty('awb')
    expect(data.latestScans.map((s: any) => s.activity)).toEqual(['Day 19', 'Day 18', 'Day 17', 'Day 16', 'Day 15'])
    expect(getSupportTool('get_my_orders')!.abroad!(countryLocale('DE')).description).not.toContain('AWB')
  })
})

describe('get_return_options', () => {
  const delivered = (status = 'delivered') => {
    m.queryOne
      .mockResolvedValueOnce(order({ status, delivered_at: '2026-12-20T10:00:00Z' }))
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ n: '3' })
    m.getOrderItemsPolicy.mockResolvedValue([])
    m.getBusinessValues.mockResolvedValue({ returnStandardCharge: 50 })
  }

  it('reports the monthly limit where it applies', async () => {
    m.getStoreRegion.mockResolvedValue(INDIA_REGION)
    m.monthlyLimitApplies.mockResolvedValue(true)
    delivered()
    const { data } = (await runSupportTool('get_return_options', { orderNumber: 'A-1' }, ctx)) as any
    expect(data).toMatchObject({ monthlyLimitReached: true, returnCharge: '₹50' })
  })

  it('answers for an order whose return was refused as for a delivered one, and not for one on its way', async () => {
    m.getStoreRegion.mockResolvedValue(INDIA_REGION)
    m.monthlyLimitApplies.mockResolvedValue(true)
    delivered('return_rejected')
    const { data } = (await runSupportTool('get_return_options', { orderNumber: 'A-1' }, ctx)) as any
    expect(data).toMatchObject({ number: 'A-1', openRequest: null, returnCharge: '₹50' })
    m.queryOne.mockResolvedValueOnce(order({ status: 'shipped' }))
    expect(((await runSupportTool('get_return_options', { orderNumber: 'A-1' }, ctx)) as any).data).toMatchObject({ eligible: false })
  })

  it('never reports it in a store in Europe', async () => {
    m.getStoreRegion.mockResolvedValue(GERMANY)
    m.monthlyLimitApplies.mockResolvedValue(false)
    delivered()
    const { data } = (await runSupportTool('get_return_options', { orderNumber: 'A-1' }, ctx)) as any
    expect(data).toMatchObject({ monthlyLimitReached: false, returnCharge: '€50.00' })
  })
})

describe('check_pincode', () => {
  it("keeps India's six-digit pincode and asks the store's delivery setup", async () => {
    m.getStoreRegion.mockResolvedValue(INDIA_REGION)
    expect((await runSupportTool('check_pincode', { pincode: '4110' }, ctx)).data).toEqual({ error: 'A pincode has 6 digits.' })
    m.checkoutServiceability.mockResolvedValue({ serviceable: true, pickup: true, cod: true, prepaid: true })
    const { data } = await runSupportTool('check_pincode', { pincode: '411 001' }, ctx)
    expect(m.checkoutServiceability).toHaveBeenCalledWith('411001')
    expect(data).toEqual({ pincode: '411001', delivers: true, cod: true, district: null, state: null, note: null })
  })

  it("takes a postal code abroad, in the store's country unless one is named", async () => {
    m.getStoreRegion.mockResolvedValue(GERMANY)
    m.checkoutServiceability.mockResolvedValueOnce({ serviceable: true, pickup: false, cod: false, prepaid: true })
    expect((await runSupportTool('check_pincode', { pincode: ' 10115 ' }, ctx)).data).toEqual({ postalCode: '10115', country: 'DE', delivers: true, note: null })
    expect(m.checkoutServiceability).toHaveBeenLastCalledWith('10115', { country: 'DE' })
    m.checkoutServiceability.mockResolvedValueOnce({ serviceable: false, pickup: false, cod: false, prepaid: false, miss: 'country' })
    const { data } = await runSupportTool('check_pincode', { pincode: '1010', country: 'at' }, ctx)
    expect(m.checkoutServiceability).toHaveBeenLastCalledWith('1010', { country: 'AT' })
    expect(data).toEqual({ postalCode: '1010', country: 'AT', delivers: false, note: "The store doesn't deliver to this country." })
  })

  it('describes a postal code to the assistant of a store abroad', () => {
    const tool = getSupportTool('check_pincode')!
    const abroad = tool.abroad!(countryLocale('DE'))
    expect(abroad.description).toContain('postal code: in Germany')
    expect(Object.keys(abroad.inputSchema!.properties)).toEqual(['pincode', 'country'])
    expect(tool.description).toContain('6-digit pincode')
  })
})

describe('get_store_policies', () => {
  it("quotes the store's own policy in the customer's language", async () => {
    m.getStoreRegion.mockResolvedValue(GERMANY)
    m.supportPolicy.mockResolvedValue({ slug: 'return-refund-policy', title: 'Widerruf', sections: [{ heading: 'Frist', body: ['14 Tage.', 'Ohne Grund.'] }] })
    const { data } = await runSupportTool('get_store_policies', { topic: 'returns' }, ctx)
    expect(m.supportPolicy).toHaveBeenCalledWith('return-refund-policy', GERMANY, 'de')
    expect(data).toEqual({ title: 'Widerruf', text: 'Frist\n14 Tage.\nOhne Grund.', link: '/legal/return-refund-policy' })
  })

  it('answers an unknown topic without a lookup', async () => {
    const { data } = await runSupportTool('get_store_policies', { topic: 'shoes' }, ctx)
    expect(data).toEqual({ error: 'Unknown topic' })
    expect(m.supportPolicy).not.toHaveBeenCalled()
  })
})
