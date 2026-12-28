import { beforeEach, describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'

// The owner's custom design page: nothing while the switch is off or for a site that is not theirs; else the heading
// with the price, and the design as it stands with the wishes from the call and the live site to compare with.

const m = vi.hoisted(() => ({ on: true, site: null as Record<string, any> | null, state: null as Record<string, any> | null, owned: vi.fn() }))

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not found')
  },
}))
vi.mock('@controller/lib/showcase-custom/switch', () => ({ CUSTOM_PRICE_INR: 199, customDesignOn: () => m.on }))
vi.mock('@controller/lib/ecom/owner-context', () => ({ loadOwnerContext: async () => ({ owner: { id: 'o-1' }, tenant: { slug: 'werkbank' } }) }))
vi.mock('@/lib/showcase/store', () => ({ getOwnedShowcase: async (id: string, ownerId: string) => (m.owned(id, ownerId), m.site) }))
vi.mock('@/lib/showcase/host', () => ({ showcasePreviewUrl: (slug: string) => `https://${slug}.example.test/?preview=1` }))
vi.mock('@controller/lib/showcase-custom/flow', () => ({ customState: async () => m.state }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/CustomDesign', () => ({
  default: (p: Record<string, unknown>) => `design ${JSON.stringify(p)}`,
}))

import Page, { generateMetadata } from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/page'

const SITE_ID = '5a5a5a5a-0000-4000-8000-000000000001'
const open = async (siteId = SITE_ID) => renderToStaticMarkup(await Page({ params: Promise.resolve({ siteId }), searchParams: Promise.resolve({ tenant: 'werkbank' }) }))
const props = (html: string) => JSON.parse(html.slice(html.indexOf('design {') + 7).replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/<\/[\s\S]*$/, ''))
const DESIGN = {
  id: 'd-1', siteId: SITE_ID, ownerId: 'o-1', tenantId: 't-1', stage: 'wishes', custom: {}, page: null, theme: null, business: null, content: null, studio: null, prior: null,
  wishes: { text: 'More bookings', looks: [], colours: [], likes: [], must: '', mustNot: '', photos: [] },
  chargeRef: null, chargedInr: 0, refundedAt: null, attempts: 0, workerId: null, working: false, spentInr: 0, error: null,
  createdAt: '2026-12-29T09:00:00.000Z', updatedAt: '2026-12-29T09:00:00.000Z', readyAt: null,
}

beforeEach(() => {
  m.on = true
  m.site = { id: SITE_ID, slug: 'werkbank-cafe', status: 'live', business: { name: 'Werkbank Café' }, content: { wishes: [{ from: 'call', text: 'Warm, and quick to book a table', at: '2026-12-28T09:00:00Z' }] } }
  m.state = { ok: true, design: DESIGN }
  m.owned.mockClear()
})

describe('ecom/dashboard/showcase/[siteId]/custom', () => {
  it('is not there while the switch is off', async () => {
    m.on = false
    await expect(open()).rejects.toThrow('not found')
    expect(m.owned).not.toHaveBeenCalled()
  })

  it("is not there for a site that is not the owner's, or a malformed id", async () => {
    m.site = null
    await expect(open()).rejects.toThrow('not found')
    expect(m.owned).toHaveBeenCalledWith(SITE_ID, 'o-1')
    m.owned.mockClear()
    await expect(open('nope')).rejects.toThrow('not found')
    expect(m.owned).not.toHaveBeenCalled()
  })

  it('heads the page with the price and leads back to the site', async () => {
    const html = await open()
    expect(html).toContain('Your own design')
    expect(html).toContain(`A design made only for your business, from what you tell us. ${formatPlatformMoney(199, { fractionDigits: 0, locale: 'en' })} once, from your wallet.`)
    expect(html).toContain(`href="/dashboard/showcase/${SITE_ID}?tenant=werkbank"`)
    expect((await generateMetadata()).title).toBe('Your own design')
  })

  it('hands over the design as it stands, the wishes from the call and the live site', async () => {
    const p = props(await open())
    expect(p).toMatchObject({ siteId: SITE_ID, tenantSlug: 'werkbank', siteName: 'Werkbank Café', priceInr: 199, nowUrl: 'https://werkbank-cafe.example.test/?preview=1' })
    expect(p.initial).toMatchObject({ id: 'd-1', stage: 'wishes', wishes: { text: 'More bookings' } })
    expect(p.callWishes.text).toBe('Warm, and quick to book a table')
  })

  it('a site not live has nothing to compare with, and no design yet starts empty', async () => {
    m.site = { ...m.site!, status: 'draft' }
    m.state = { ok: true, design: null }
    const p = props(await open())
    expect(p.nowUrl).toBeNull()
    expect(p.initial).toBeNull()
  })
})
