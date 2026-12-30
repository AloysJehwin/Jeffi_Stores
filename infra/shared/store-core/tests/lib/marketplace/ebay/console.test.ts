import { describe, it, expect, vi, beforeEach } from 'vitest'

const save = vi.hoisted(() => vi.fn())
vi.mock('@/lib/integrations/resolve', () => ({ saveMarketplaceCreds: save }))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []) }))
vi.mock('@/lib/billing/fx', () => ({ loadUsdInr: async () => 84 }))

import { saveSiteSettings, sendRefund } from '@/lib/marketplace/ebay/console'

const creds = (fields: Record<string, string>) => ({ mode: 'live', fields: { sites: 'EBAY_US,EBAY_DE', ...fields } }) as any
const saved = () => save.mock.calls.at(-1)![1].fields

describe('eBay console settings', () => {
  beforeEach(() => save.mockReset())

  it("keeps a site's rule, and the day a rate was typed until the rate itself changes", async () => {
    const c = creds({ typed_rates: JSON.stringify({ EUR: { rate: 90, on: '2026-12-01' } }) })
    await saveSiteSettings(c, { site: 'EBAY_DE', percent: 12.5, ending: '.95', typedRate: 90 }, 'INR', '2026-12-26')
    expect(JSON.parse(saved().price_rules)).toEqual({ EBAY_DE: { percent: 12.5, ending: '.95' } })
    expect(JSON.parse(saved().typed_rates)).toEqual({ EUR: { rate: 90, on: '2026-12-01' } })
    await saveSiteSettings(c, { site: 'EBAY_DE', percent: 0, ending: 'none', typedRate: 91 }, 'INR', '2026-12-26')
    expect(JSON.parse(saved().typed_rates).EUR).toEqual({ rate: 91, on: '2026-12-26' })
    await saveSiteSettings(c, { site: 'EBAY_DE', percent: 0, ending: 'none', typedRate: null }, 'INR')
    expect(JSON.parse(saved().typed_rates)).toEqual({})
  })

  it('refuses a site not ticked, an unknown ending and a wild percentage', async () => {
    await expect(saveSiteSettings(creds({}), { site: 'EBAY_GB', percent: 0, ending: 'none' }, 'INR')).rejects.toThrow(/not ticked/)
    await expect(saveSiteSettings(creds({}), { site: 'EBAY_US', percent: 0, ending: '.49' }, 'INR')).rejects.toThrow(/end/)
    await expect(saveSiteSettings(creds({}), { site: 'EBAY_US', percent: 500, ending: 'none' }, 'INR')).rejects.toThrow(/-50 to 200/)
    expect(save).not.toHaveBeenCalled()
  })
})

describe('eBay refund from the console', () => {
  const ret = { returnId: 'R1', orderId: 'O1', lines: [{ returnLineItemId: 'RL1', orderLineItemId: '10001', quantity: 1 }] }
  const order = { lineItems: [{ lineItemId: '10001', quantity: 1, lineItemCost: { value: '20.00', currency: 'USD' }, deliveryCost: { shippingCost: { value: '0' } } }] }
  const adapter = (refundReturn = vi.fn()) =>
    ({ client: { json: async () => order }, afterSale: () => ({ returnById: async () => ret, refundReturn }) }) as any

  it('sends only the sum staff confirmed, and says the new one when it changed', async () => {
    const refund = vi.fn()
    expect((await sendRefund(adapter(refund), creds({}), { returnId: 'R1', confirmedAmount: 20 }, 'INR')).amount).toBe(20)
    expect(refund).toHaveBeenCalledOnce()
    const stale = vi.fn()
    await expect(sendRefund(adapter(stale), creds({}), { returnId: 'R1', confirmedAmount: 25 }, 'INR')).rejects.toThrow('The refund is now 20.00 USD')
    expect(stale).not.toHaveBeenCalled()
  })
})
