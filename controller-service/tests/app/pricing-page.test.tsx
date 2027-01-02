import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { BookOffer, PlanPriceBook } from '@controller/lib/region/plan-price-book'

const s = vi.hoisted(() => ({ intl: false, book: null as PlanPriceBook | null, asked: [] as string[], ld: [] as any[], faq: [] as { q: string; a: string }[] }))

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/pricing', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ id, value, options }: { id?: string; value?: string; options: { value: string; label: string }[] }) => (
    <select id={id} value={value} onChange={() => {}}>{options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
  ),
}))
vi.mock('@/lib/tenant-registry', () => ({
  listPlans: async () => [
    { slug: 'scale', name: 'Scale', tier: 3, monthly_price_inr: '1999', max_custom_domains: 1 },
    { slug: 'grow', name: 'Grow', tier: 2, monthly_price_inr: '499', max_custom_domains: 0 },
  ],
  planFeatureMatrix: async () => ({ grow: new Set(['store']), scale: new Set(['store', 'forms']) }),
  COMPARISON_ROWS: [{ group: 'Apps', label: 'Store', scopeKey: 'store' }, { group: 'Apps', label: 'Forms builder', scopeKey: 'forms' }],
  SIGNUP_CREDIT_INR: 100,
}))
vi.mock('@/lib/billing/fx', () => ({ loadUsdInr: async () => ({ rate: 88 }) }))
// Rates other than the usual 5% and 10%, so the page is seen to read them rather than type them.
vi.mock('@/lib/payments/razorpay-route', () => ({ commissionPct: (daily?: boolean) => (daily ? 0.12 : 0.07) }))
vi.mock('@controller/lib/billing/lines', () => ({ YEARLY_MULTIPLIER: 10 }))
vi.mock('@controller/lib/region/intl-signups', () => ({ intlSignupsEnabled: async () => s.intl }))
vi.mock('@controller/lib/region/plan-prices', () => ({
  planPricesFor: async (country: string) => {
    s.asked.push(country)
    if (!s.book) throw new Error('down')
    return { ...s.book, country }
  },
}))
vi.mock('@controller/lib/ecom/seo', () => ({
  ecomMetadata: (m: unknown) => m,
  ecomOrigin: async () => 'https://ecom.example',
  faqLd: (items: { q: string; a: string }[]) => {
    s.faq = items
    return {}
  },
  softwareLd: (o: unknown) => {
    s.ld.push(o)
    return {}
  },
}))
// An async server component: the page test only checks it is handed the book.
vi.mock('@controller/app/(ecom)/ecom/pricing/UnitPrices', () => ({ default: ({ book }: { book: PlanPriceBook }) => <p>{`units ${book.units.length}`}</p> }))

import PricingPage, { generateMetadata } from '@controller/app/(ecom)/ecom/pricing/page'
import { bookMoney, splitTax } from '@controller/lib/region/plan-price-book'

const GST = { name: 'GST', rate: 0.18, shown: true }
const NONE = { name: null, rate: 0, shown: false }
const book = (tax: PlanPriceBook['tax'], offer: BookOffer | null = null): PlanPriceBook => {
  const m = (n: number) => splitTax(n, tax)
  return {
    country: 'IN', currency: 'INR', fx: null, tax, yearlyMonths: 10, at: '2026-12-28T00:00:00.000Z', offer,
    plans: [
      { slug: 'grow', name: 'Grow', tier: 2, defaultSize: 'small', sizes: [{ size: 'small', month: m(1180), year: m(11800), dedicatedDb: { month: m(2360), year: m(23600) } }] },
      { slug: 'scale', name: 'Scale', tier: 3, defaultSize: 'medium', sizes: [{ size: 'medium', month: m(2950), year: m(29500) }] },
    ],
    addons: [{ id: 'messaging', month: m(499) }, { id: 'ad_free', month: m(299) }, { id: 'showcase_site', month: m(200) }],
    units: [{ id: 'sms', amount: 0.3 }, { id: 'invoice', amount: 1 }],
  }
}
const page = async (country?: string) => render(await PricingPage({ searchParams: Promise.resolve(country ? { country } : {}) }))
/** The countries whose prices were read, each once: the plans and the Showcase prices both ask for theirs. */
const asked = () => [...new Set(s.asked)]

beforeEach(() => {
  vi.unstubAllEnvs()
  s.intl = false
  s.book = book(GST)
  s.asked = []
  s.ld = []
  s.faq = []
})

describe('the pricing page', () => {
  it('shows India’s prices from the book: plans from their smallest size, the managed database’s extra, GST in the prices', async () => {
    await page()
    expect(asked()).toEqual(['IN'])
    expect(document.querySelector('[data-plan-price="grow"]')?.textContent).toContain(bookMoney(s.book!, 1180))
    expect(document.querySelector('[data-plan-price="scale"]')?.textContent).toContain(bookMoney(s.book!, 2950))
    expect(screen.getAllByText(`+${bookMoney(s.book!, 1180)}/mo`).length).toBeGreaterThan(0)
    expect(screen.getByText('units 2')).toBeTruthy()
    expect(screen.queryByLabelText('Prices for')).toBeNull()
    expect(s.faq.map(f => f.a).join(' ')).toMatch(/Prices include 18% GST/)
    expect(s.faq.some(f => /12 months for the price of 10/.test(f.a))).toBe(true)
    expect(s.ld.at(-1)).toMatchObject({ currency: 'INR', taxIncluded: true, plans: [{ name: 'Grow', monthly: 1180 }, { name: 'Scale', monthly: 2950 }] })
    // A phone gets a smaller title that wraps, so the plans start higher up.
    expect(screen.getByRole('heading', { level: 1 }).className).toMatch(/break-words.* text-\[2\.5rem\] /)
  })

  it('shows a country’s prices when sign-ups from abroad are open to it, with the country picker and no GST', async () => {
    s.intl = true
    s.book = book(NONE)
    await page('de')
    expect(asked()).toEqual(['DE'])
    expect((screen.getByLabelText('Prices for') as HTMLSelectElement).value).toBe('DE')
    expect(s.faq.map(f => f.a).join(' ')).toMatch(/No tax is added outside India/)
    expect(s.faq.map(f => f.a).join(' ')).not.toMatch(/GST/)
    expect(s.ld.at(-1)).toMatchObject({ taxIncluded: false })
  })

  it('stays on India when sign-ups from abroad are closed, or the country is not open', async () => {
    await page('DE')
    s.intl = true
    await page('BR')
    expect(asked()).toEqual(['IN'])
  })

  it('says the prices come at sign-up when the book can’t be made, and quotes no tax rate', async () => {
    s.book = null
    await page()
    expect(screen.getByText("Prices can't be shown right now. You'll see them when you sign up.")).toBeTruthy()
    expect(s.faq.map(f => f.a).join(' ')).not.toMatch(/0% GST/)
    expect(s.ld.at(-1).plans.every((p: { monthly: number | null }) => p.monthly == null)).toBe(true)
  })

  it('announces the offer anyone new may take: what it takes off, until when and how many are left', async () => {
    s.book = book(GST, { code: 'WELCOME', percentOff: 50, amountOff: null, months: 3, plans: null, endsAt: '2027-01-31T00:00:00.000Z', left: 6 })
    await page()
    expect(screen.getByText(/Code WELCOME: 50% off your plan for the first 3 months/)).toBeTruthy()
    expect(screen.getByText(/6 places left/)).toBeTruthy()
    s.book = book(GST, { code: 'FLAT', percentOff: null, amountOff: 200, months: 1, plans: ['grow'], endsAt: null, left: null })
    await page()
    expect(screen.getByText(new RegExp(`Code FLAT: ${bookMoney(s.book, 200).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} off your plan for the first month`))).toBeTruthy()
  })

  it('the yearly view gives the first year with the offer as the payment works it out, never the month’s offer price', async () => {
    const b = book(GST, { code: 'WELCOME', percentOff: 50, amountOff: null, months: 3, plans: null, endsAt: null, left: null })
    b.plans[0].sizes[0].offer = { month: splitTax(590, GST), months: 3 }
    s.book = b
    await page()
    const grow = () => document.querySelector('[data-plan-price="grow"]')?.textContent ?? ''
    expect(grow()).toContain(`With WELCOME: ${bookMoney(b, 590)} a month for the first 3 months`)
    fireEvent.click(screen.getByRole('tab', { name: /Yearly/ }))
    // Ten months' price, less half of three twelfths of it: 11,800 − 1,475.
    expect(grow()).toContain(`With WELCOME: ${bookMoney(b, 10325)} for the first year`)
    expect(grow()).not.toContain('a month for the first')
    // A plan without an offer price of its own gets no line.
    expect(document.querySelector('[data-plan-price="scale"] [data-offer-line]')).toBeNull()
  })

  it('lists what a Showcase site costs: the site after its free days and more languages; no redesign', async () => {
    await page()
    expect(screen.getByText('Your site')).toBeTruthy()
    expect(screen.getByText(`Free for 7 days, then ${bookMoney(s.book!, 200)}/month`)).toBeTruthy()
    expect(screen.getByText('Add more languages')).toBeTruthy()
    expect(screen.getByText(`+${bookMoney(s.book!, 99)}/month`)).toBeTruthy()
    expect(screen.queryByText('Add a design made only for you')).toBeNull()
    expect(screen.queryByText(/redesign/i)).toBeNull()
  })

  it('prices the design made only for the owner, once, while its switch is on', async () => {
    vi.stubEnv('SHOWCASE_CUSTOM_DESIGN', 'on')
    await page()
    expect(screen.getByText('Add a design made only for you')).toBeTruthy()
    expect(screen.getByText(`${bookMoney(s.book!, 199)} once`)).toBeTruthy()
  })

  it('lists them in the country’s own money once its prices are billed, with no dollar figure beside them', async () => {
    const options = Intl.DateTimeFormat.prototype.resolvedOptions
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
      return { ...options.call(this), timeZone: 'America/New_York' }
    })
    vi.stubEnv('SHOWCASE_CUSTOM_DESIGN', 'on')
    s.intl = true
    s.book = {
      ...book(NONE),
      currency: 'USD',
      fx: { perInr: 0.01, asOf: '2026-12-28' },
      addons: [{ id: 'showcase_site', month: splitTax(3, NONE) }, { id: 'showcase_multilingual', month: splitTax(1.5, NONE) }],
      units: [{ id: 'showcase_redesign', amount: 2.5 }],
    }
    await page('us')
    expect(asked()).toEqual(['US'])
    const costs = screen.getByText('Your site').closest('dl')!.textContent
    expect(costs).toContain('Free for 7 days, then $3/month')
    expect(costs).toContain('+$1.50/month')
    expect(costs).toContain('$2.50 once')
    expect(costs).not.toMatch(/₹|≈/)
  })

  it('lists them in rupees to a visitor abroad while billing there is off, and when the prices can’t be made', async () => {
    s.intl = true
    s.book = book(NONE)
    await page('de')
    expect(screen.getByText('Free for 7 days, then ₹200/month')).toBeTruthy()
    cleanup()
    s.book = null
    await page('de')
    expect(screen.getByText('Free for 7 days, then ₹200/month')).toBeTruthy()
    expect(screen.getByText('+₹99/month')).toBeTruthy()
  })

  it('says nothing about a cut of each sale while its switch is off', async () => {
    await page()
    expect(screen.queryByText(/On top of the plan/)).toBeNull()
    expect(s.faq.some(f => f.q === 'How much do you take of each sale?')).toBe(false)
  })

  it('says what we keep of each sale, at the rate settlements use, once its switch is on; not abroad', async () => {
    vi.stubEnv('ECOM_PRICING_SALE_FEE', 'on')
    await page()
    expect(screen.getByText(/^On top of the plan: 7% of each sale paid through our payment account, plus the payment company's fee\./)).toBeTruthy()
    const a = s.faq.find(f => f.q === 'How much do you take of each sale?')?.a ?? ''
    expect(a).toMatch(/^We keep 7% of each sale/)
    expect(a).toMatch(/with daily payouts it is 12%/)
    expect(a).toMatch(/We take nothing from payments into your own payment account, your UPI ID or your bank account/)
    // Payments through our account exist only in India.
    s.intl = true
    s.book = book(NONE)
    cleanup()
    await page('de')
    expect(screen.queryByText(/On top of the plan/)).toBeNull()
    expect(s.faq.some(f => f.q === 'How much do you take of each sale?')).toBe(false)
  })

  it('describes the yearly deal with billing’s months', async () => {
    const meta = (await generateMetadata()) as { description: string }
    expect(meta.description).toContain('12 months for the price of 10')
  })
})
