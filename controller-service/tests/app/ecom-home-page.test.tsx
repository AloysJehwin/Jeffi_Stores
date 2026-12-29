import { describe, expect, it, vi } from 'vitest'

// The first page names the Showcase month this visitor pays: in its questions, and in what search engines read of them.

vi.mock('@controller/lib/region/intl-signups', () => ({ intlSignupsEnabled: async () => true }))
vi.mock('@controller/lib/ecom/seo', () => ({
  ecomOrigin: async () => 'https://ecom.example',
  organizationLd: () => ({}),
  websiteLd: () => ({}),
  faqLd: (items: object[]) => ({ items }),
}))
vi.mock('@controller/app/(ecom)/ecom/_sections/plan-facts', () => ({
  loadPlanFacts: async () => ({ plans: [], matrix: {}, fromInr: null }),
  domainAnswer: () => 'Your own domain.',
  fromLabel: () => '',
  plansLine: () => '',
}))
vi.mock('@controller/app/(ecom)/ecom/_ui/page-prices', () => ({
  visitorPrices: async (country: string | undefined, locale: string) => ({ showcase_site: { text: country ? `${country}'s month in ${locale}` : '₹200' } }),
}))
vi.mock('@controller/app/(ecom)/ecom/_demo/DemoStage', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/_sections/HowItWorks', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/_sections/Faq', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/_sections/AppsGrid', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/_sections/ApiServices', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/(home)/Hero', () => ({ HeroShapes: () => null }))
vi.mock('@controller/app/(ecom)/ecom/(home)/HeroStart', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/(home)/Proof', () => ({ default: () => null }))

import EcomLandingPage from '@controller/app/(ecom)/ecom/(home)/page'
import JsonLd from '@controller/app/(ecom)/ecom/JsonLd'
import Faq from '@controller/app/(ecom)/ecom/_sections/Faq'

/** The props of a component in what the page drew. */
function propsOf(node: any, type: unknown): any {
  if (Array.isArray(node)) return node.map(n => propsOf(n, type)).find(Boolean)
  if (!node?.props) return undefined
  return node.type === type ? node.props : propsOf(node.props.children, type)
}

describe('the ecom first page', () => {
  it.each<[string, { country?: string }]>([
    ['₹200', {}],
    ["DE's month in en", { country: 'DE' }],
  ])('tells this visitor the Showcase month: %s', async (price, q) => {
    const page = await EcomLandingPage({ searchParams: Promise.resolve(q) })
    expect(propsOf(page, Faq).showcasePrice).toBe(price)
    expect(JSON.stringify(propsOf(page, JsonLd).data)).toContain(`then ${price} a month.`)
  })
})
