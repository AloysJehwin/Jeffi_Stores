import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlanPriceBook } from '@controller/lib/region/plan-price-book'

const s = vi.hoisted(() => ({ book: null as PlanPriceBook | null, asked: [] as string[] }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/tenant-registry', () => ({
  listPlans: async () => [{ slug: 'grow', name: 'Grow', tier: 2 }, { slug: 'scale', name: 'Scale', tier: 3 }],
  planFeatureMatrix: async () => ({}),
}))
vi.mock('@controller/lib/region/plan-prices', () => ({
  planPricesFor: async (country: string) => {
    s.asked.push(country)
    if (!s.book) throw new Error('down')
    return s.book
  },
}))

import { getTranslations } from 'next-intl/server'
import { faqs } from '@controller/app/(ecom)/ecom/_sections/faq-items'
import { fromLabel, loadPlanFacts, plansLine } from '@controller/app/(ecom)/ecom/_sections/plan-facts'
import { splitTax } from '@controller/lib/region/plan-price-book'

const GST = { name: 'GST', rate: 0.18, shown: true }
const size = (n: number) => ({ size: 'small' as const, month: splitTax(n, GST), year: splitTax(n * 10, GST) })
const t = ((key: string, v?: Record<string, unknown>) => `${key}:${v?.price ?? ''}`) as never

beforeEach(() => {
  s.asked = []
  s.book = {
    country: 'IN', currency: 'INR', fx: null, tax: GST, yearlyMonths: 10, at: '', offer: null, addons: [], units: [],
    plans: [
      { slug: 'starter', name: 'Starter', tier: 1, defaultSize: 'small', sizes: [size(500)] },
      { slug: 'grow', name: 'Grow', tier: 2, defaultSize: 'small', sizes: [size(1180)] },
      { slug: 'scale', name: 'Scale', tier: 3, defaultSize: 'small', sizes: [size(2950)] },
    ],
  }
})

describe('the plan facts on the first page and the apps pages', () => {
  it('start from the lowest month of India’s price book among the plans on sale, GST in it', async () => {
    const facts = await loadPlanFacts()
    expect(s.asked).toEqual(['IN'])
    expect(facts.fromInr).toBe(1180)
    expect(fromLabel(t, 1180)).toMatch(/^site\.planFacts\.from:/)
    expect(plansLine(t, facts.fromInr)).toMatch(/^site\.planFacts\.plansFrom:/)
  })

  it('give no figure when the prices can’t be made', async () => {
    s.book = null
    const facts = await loadPlanFacts()
    expect(facts.fromInr).toBeNull()
    expect(facts.plans).toHaveLength(2)
  })
})

describe('the questions on the first page', () => {
  it.each(['₹200', '$3'])('name the Showcase month the page read: %s', async price => {
    const list = faqs(await getTranslations('controller.ecom'), 'Your own domain.', 'Plans vary.', price)
    expect(list.find(x => x.q === 'Is there a free trial?')?.a).toContain(`7 days free from the day you publish it, then ${price} a month.`)
  })
})
