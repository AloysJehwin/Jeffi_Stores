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
vi.mock('@controller/app/(ecom)/ecom/(home)/AskProvider', () => ({ default: () => null, useAsk: () => ({}) }))
vi.mock('@controller/app/(ecom)/ecom/(home)/HomeDesk', () => ({ default: () => null }))
const jar = vi.hoisted(() => ({ kept: {} as Record<string, string> }))
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (k: string) => (k in jar.kept ? { value: jar.kept[k] } : undefined) }),
  headers: async () => new Headers(),
}))
const session = vi.hoisted(() => ({ resolveOwnerSession: vi.fn(async (): Promise<object | null> => null) }))
vi.mock('@/lib/auth/owner-session', () => ({ OWNER_COOKIE: 'o', ...session }))
vi.mock('@controller/app/(ecom)/ecom/(home)/Proof', () => ({ default: () => null }))

import EcomLandingPage from '@controller/app/(ecom)/ecom/(home)/page'
import AskProvider from '@controller/app/(ecom)/ecom/(home)/AskProvider'
import HomeDesk from '@controller/app/(ecom)/ecom/(home)/HomeDesk'
import JsonLd from '@controller/app/(ecom)/ecom/JsonLd'
import Faq from '@controller/app/(ecom)/ecom/_sections/Faq'

/** The props of a component in what the page drew. */
function propsOf(node: any, type: unknown): any {
  if (Array.isArray(node)) return node.map(n => propsOf(n, type)).find(Boolean)
  if (!node?.props) return undefined
  return node.type === type ? node.props : propsOf(node.props.children, type)
}

const textOf = (n: any): string => (Array.isArray(n) ? n.map(textOf).join(' ') : typeof n === 'string' ? n : n?.props ? textOf(n.props.children) : '')

describe('the ecom first page', () => {
  it.each<[string, { country?: string }]>([
    ['₹200', {}],
    ["DE's month in en", { country: 'DE' }],
  ])('tells this visitor the Showcase month: %s', async (price, q) => {
    const page = await EcomLandingPage({ searchParams: Promise.resolve(q) })
    expect(propsOf(page, Faq).showcasePrice).toBe(price)
    expect(JSON.stringify(propsOf(page, JsonLd).data)).toContain(`then ${price} a month.`)
    expect(propsOf(page, HomeDesk).faqs).toHaveLength(10)
  })

  it('asks a visitor to sign in, and not an owner who is', async () => {
    const open = async () => propsOf(await EcomLandingPage({ searchParams: Promise.resolve({}) }), AskProvider).signedIn
    expect(await open()).toBe(false)
    session.resolveOwnerSession.mockResolvedValueOnce({ id: 'o-1' })
    expect(await open()).toBe(true)
  })

  it.each<[string, boolean, Record<string, string>, Record<string, string>]>([
    ['our mail', true, { utm_source: 'jeffi_campaign', utm_medium: 'email' }, {}],
    ['our film', true, { utm_source: 'youtube', utm_medium: 'social' }, {}],
    ['our mail, on an earlier visit', true, {}, { utm_source: 'jeffi_campaign' }],
    ['an ad', false, { utm_source: 'google', utm_medium: 'cpc' }, {}],
    ['nothing of ours', false, {}, {}],
  ])('came by %s: the demo without a sign-in is %s', async (_, open, query, earlier) => {
    jar.kept = Object.keys(earlier).length ? { jeffi_attr: JSON.stringify({ utm: earlier, seenAt: '2026-12-31T07:00:00Z' }) } : {}
    const page = await EcomLandingPage({ searchParams: Promise.resolve(query) })
    expect(propsOf(page, AskProvider)).toMatchObject({ signedIn: false, demoOpen: open })
    expect(textOf(page).includes('no sign-up')).toBe(open)
  })
})
