import { beforeEach, describe, expect, it, vi } from 'vitest'

// The Showcase prices a page reads once and passes down (_ui/page-prices.ts): a store's own, else the visitor's country's.
const h = vi.hoisted(() => ({ book: vi.fn(), open: vi.fn(), country: 'IN' as string | null }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: async () => ({ rows: [{ country: h.country }] }) }) }))
vi.mock('@controller/lib/region/plan-prices', () => ({ planPricesFor: h.book }))
vi.mock('@controller/lib/region/intl-signups', () => ({ intlSignupsEnabled: h.open }))

import { pagePrices, visitorPrices, type PagePrices } from '@controller/app/(ecom)/ecom/_ui/page-prices'

const month = (total: number) => ({ net: total, tax: 0, total })
const bookOf = (currency: string, [site, languages, design, picture, change]: number[]) => ({
  currency,
  fx: null,
  plans: [],
  addons: [{ id: 'showcase_site', month: month(site) }, { id: 'showcase_multilingual', month: month(languages) }],
  units: [{ id: 'showcase_redesign', amount: design }, { id: 'showcase_picture', amount: picture }, { id: 'studio_change', amount: change, freePerWeek: 1 }],
})
const RUPEES = bookOf('INR', [200, 99, 199, 20, 20])
const INDIA = { showcase_site: '₹200', showcase_multilingual: '₹99', showcase_redesign: '₹199', showcase_picture: '₹20', studio_change: '₹20' }
const texts = (p: PagePrices) => Object.fromEntries(Object.entries(p).map(([id, price]) => [id, price.text]))

beforeEach(() => {
  h.country = 'IN'
  h.book.mockReset().mockResolvedValue(RUPEES)
  h.open.mockReset().mockResolvedValue(false)
})

describe('the Showcase prices of a page', () => {
  it("are India's in rupees", async () => {
    const p = await pagePrices({}, 'en')
    expect(texts(p)).toEqual(INDIA)
    expect(p.showcase_site).toEqual({ amount: 200, currency: 'INR', text: '₹200' })
    expect(h.book.mock.calls).toEqual([['IN', { tenantId: null }]])
  })

  it("are a store's own once it is billed in its currency, as the reader's language writes them", async () => {
    h.country = 'DE'
    h.book.mockResolvedValue(bookOf('EUR', [3, 1.5, 2.5, 0.25, 0.3]))
    expect((await pagePrices({ tenantId: 't1' }, 'en')).showcase_multilingual).toEqual({ amount: 1.5, currency: 'EUR', text: '€1.50' })
    expect((await pagePrices({ tenantId: 't1' }, 'de')).showcase_multilingual.text.replace(/\s/g, ' ')).toBe('1,50 €')
    expect(h.book).toHaveBeenLastCalledWith('DE', { tenantId: 't1' })
  })

  it('stay in rupees for a store abroad while billing there is off', async () => {
    h.country = 'DE'
    expect(texts(await pagePrices({ tenantId: 't1' }, 'en'))).toEqual(INDIA)
    expect(h.book).toHaveBeenCalledWith('DE', { tenantId: 't1' })
  })

  it("are India's list while the price book can't be read, so the page still opens", async () => {
    h.book.mockRejectedValue(new Error('price list away'))
    expect(texts(await pagePrices({ tenantId: 't1' }, 'en'))).toEqual(INDIA)
  })
})

describe('the Showcase prices for a visitor', () => {
  it("are India's without a country in the address, and nothing else is read for them", async () => {
    expect(texts(await visitorPrices(undefined, 'en'))).toEqual(INDIA)
    expect(h.open).not.toHaveBeenCalled()
    expect(h.book.mock.calls).toEqual([['IN', { tenantId: null }]])
  })

  it.each([
    ['de', true, 'DE'],
    ['de', false, 'IN'],
    ['BR', true, 'IN'],
  ])('for ?country=%s, sign-ups from abroad open: %s, are those of %s', async (asked, open, country) => {
    h.open.mockResolvedValue(open)
    await visitorPrices(asked, 'en')
    expect(h.book.mock.calls).toEqual([[country, { tenantId: null }]])
  })
})
