import { describe, it, expect, vi, beforeEach } from 'vitest'

const region = vi.hoisted(() => ({ getStoreRegion: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => region)

import { amountText } from '@/lib/replies/money'
import { defaultsForCountry, INDIA_REGION } from '@jeffi/i18n'

const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }

beforeEach(() => vi.clearAllMocks())

describe('amountText', () => {
  it("keeps India's own formatter, whatever the record says", async () => {
    region.getStoreRegion.mockResolvedValue(INDIA_REGION)
    expect(await amountText(rupees, 'INR')).toBe(rupees)
    expect((await amountText(rupees))(1234.5)).toBe('₹1,234.50')
  })

  it("abroad uses the record's currency, else the store's", async () => {
    region.getStoreRegion.mockResolvedValue(GERMANY)
    expect((await amountText(rupees, 'USD '))(1234.5)).toBe('$1,234.50')
    expect((await amountText(rupees, null))(1234.5)).toBe('€1,234.50')
  })

  it("falls back to India's text when the region can't be read", async () => {
    region.getStoreRegion.mockRejectedValue(new Error('down'))
    expect(await amountText(rupees)).toBe(rupees)
  })
})
