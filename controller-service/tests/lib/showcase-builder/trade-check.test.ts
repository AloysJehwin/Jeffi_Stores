// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The build's one check against the kind of business: rules first (talk about making the site, a service that only
// repeats the kind, a question about what the page shows), then one small AI check on the build's limit and its one
// repair, pictures for what they sell, and the repair laid onto the site as it is now. Also the build's limit itself
// and the line a page without a picture leaves in the build's report.

const h = vi.hoisted(() => {
  class StudioBudgetError extends Error {}
  class StudioAiDownError extends Error {}
  return { StudioBudgetError, StudioAiDownError, ask: vi.fn(), stock: vi.fn(), now: null as any, saved: [] as any[], funded: [] as { max: number; build?: boolean }[] }
})

vi.mock('server-only', () => ({}))
vi.mock('@/lib/ai/stock', async orig => ({ onTopic: (await orig<typeof import('@/lib/ai/stock')>()).onTopic, seedOf: () => 7, stockPicture: h.stock }))
vi.mock('@/lib/site/studio/ai', () => ({ askJson: h.ask, orNull: () => null, StudioBudgetError: h.StudioBudgetError, StudioAiDownError: h.StudioAiDownError }))
vi.mock('@/lib/showcase/store', () => ({
  getShowcaseById: async () => structuredClone(h.now),
  updateShowcase: async (_id: string, patch: any) => (h.saved.push(patch), { ...h.now, ...patch }),
}))
vi.mock('@controller/lib/showcase-builder/budget', async orig => ({
  ...(await orig<typeof import('@controller/lib/showcase-builder/budget')>()),
  siteFunded: async (_site: unknown, fn: () => Promise<unknown>, max: number, o: { build?: boolean } = {}) => (h.funded.push({ max, build: o.build }), fn()),
}))
vi.mock('@controller/lib/showcase-builder/design', async () => {
  const { kindOfBusiness } = await import('@/lib/site/themes/showcase')
  return { businessKind: (site: any) => kindOfBusiness({ category: site.business.profession }) }
})
vi.mock('@controller/lib/showcase-builder/studio', () => ({ startShowcaseStudio: vi.fn() }))
vi.mock('@controller/lib/site-studio/sessions', () => ({ getStudioSession: vi.fn() }))
vi.mock('@controller/lib/site-studio/funded', () => ({ funded: vi.fn() }))

import { checkTrade, dodgingFaq, fillerService, mergeRepair, ruleRepairs, servicePictures } from '@controller/lib/showcase-builder/trade-check'
import { onTopic } from '@/lib/ai/stock'
import { READING } from '@/lib/showcase/words'
import { jobTalk } from '@/lib/showcase/public-text'
import { buildLeftOf, leftOf, SHOWCASE_BUILD_LIMIT_INR } from '@controller/lib/showcase-builder/budget'
import { noPictureLine } from '@controller/lib/showcase-builder/qa'
import { kindOfBusiness } from '@/lib/site/themes/showcase'

const SWEETS = kindOfBusiness({ category: 'Sweet shop' })
const credit = { name: 'P', url: 'https://example.com/p', source: 'Pexels' }

const site = (): any => ({
  id: 'site-1',
  ownerId: 'o-1',
  business: { name: 'Lakshmi Sweets', profession: 'Sweet shop', city: 'Madurai', hours: 'Mon to Sat, 9 am to 9 pm', about: 'Lakshmi Sweets makes ghee sweets every morning. The owner approved the preview and asked for sweet photos.' },
  content: {
    services: [
      { title: 'Sweets', description: 'The shop sells sweets.', ai: true },
      { title: 'Kaju katli', description: 'Cashew sweets cut by hand.', ai: true },
      { title: 'Haircuts', description: 'Trims and styling.', ai: true },
      { title: 'Festival boxes', description: 'Boxes for every festival.' },
    ],
    faqs: [
      { q: 'What time do you open?', a: 'Please call us to ask.', ai: true },
      { q: 'Do you take bulk orders?', a: 'Yes, a day ahead.', ai: true },
    ],
    pictures: [
      { image: 'https://s/sweets.jpg', alt: 'Indian sweets on a tray', credit, sketch: true },
      { image: 'https://s/car.jpg', alt: 'A car engine', credit, sketch: true },
      { image: 'https://own/shop.jpg', alt: 'Our counter' },
      { image: 'https://s/chosen.jpg', alt: 'A brass lamp', credit },
    ],
    words: { headline: 'Sweets for every day', lead: 'Your preview is ready with the photos you asked for.', cta: 'Call to order', story_title: 'Our salon' },
    typed: ['cta'],
  },
})

beforeEach(() => {
  h.ask.mockReset()
  h.stock.mockReset()
  h.stock.mockResolvedValue(null)
  h.saved.length = 0
  h.funded.length = 0
  h.now = site()
})

describe('the rules, free', () => {
  it('know talk about making the site, a service that only names the kind and a question the page answers', () => {
    expect(['Your preview is ready', 'The owner approved it', 'We added the photos you asked for'].every(jobTalk)).toBe(true)
    expect(['Fresh ghee sweets every morning', 'Order for your wedding', 'Boxes for every festival', 'Visit our website'].some(jobTalk)).toBe(false)
    const b = site().business
    expect(fillerService({ title: 'Sweets', description: 'The shop sells sweets.', ai: true }, b, SWEETS)).toBe(true)
    expect(fillerService({ title: 'Sweets', ai: false } as any, b, SWEETS)).toBe(false)
    expect(fillerService({ title: 'Kaju katli', description: 'Cashew sweets cut by hand.', ai: true }, b, SWEETS)).toBe(false)
    expect(dodgingFaq({ q: 'What time do you open?', a: 'Call us.', ai: true }, b)).toBe(true)
    expect(dodgingFaq({ q: 'What time do you open?', a: 'Call us.', ai: true }, { ...b, hours: undefined })).toBe(false)
    expect(dodgingFaq({ q: 'Do you take bulk orders?', a: 'Yes.', ai: true }, b)).toBe(false)
  })

  it('take out what they find, and keep what the owner typed', () => {
    const r = ruleRepairs(site(), SWEETS, 'call')
    expect(r.content.words!.lead).toBeUndefined()
    expect(r.content.words!.cta).toBe('Call to order')
    expect(r.business.about).toBe('Lakshmi Sweets makes ghee sweets every morning.')
    expect(r.content.services.map(s => s.title)).toEqual(['Kaju katli', 'Haircuts', 'Festival boxes'])
    expect(r.content.faqs!.map(f => f.q)).toEqual(['Do you take bulk orders?'])
    expect(r.fixed.length).toBe(4)
  })

  it('never touch an About the owner typed, nor a true one written from a call', () => {
    expect(ruleRepairs(site(), SWEETS).business.about).toBe(site().business.about)
    for (const about of ['DTCP approved plots near the bus stand.', 'An RTO approved driving school.', 'We design websites for small shops.', 'We visit the site before we quote.'])
      expect(ruleRepairs({ ...site(), business: { ...site().business, about } }, SWEETS, 'call').business.about).toBe(about)
  })
})

describe('the check and its one repair', () => {
  it('asks once on the build’s limit and repairs what does not fit, never the owner’s own', async () => {
    h.ask.mockResolvedValue({ words: ['story_title', 'cta'], services: [1], pictures: [1, 2, 3] })
    h.stock.mockImplementation(async (r: any) => ({ url: `https://s/${encodeURIComponent(r.queries[1])}.jpg`, credit }))
    const pictures = vi.fn()
    const r = await checkTrade(site(), { pictures, from: 'call' })
    expect(h.ask).toHaveBeenCalledTimes(1)
    expect(h.funded).toEqual([{ max: 2, build: true }])
    expect(h.ask.mock.calls[0][1]).toMatch(/Kind of business: Sweet shop/)
    expect(r).toMatchObject({ checked: true, dropped: 1 })
    expect(h.saved).toHaveLength(1)
    const c = h.saved[0].content
    // A typed word stays whatever the check says; the shop's own picture too.
    expect(c.words.cta).toBe('Call to order')
    expect(c.words.story_title).toBeUndefined()
    expect(c.services.map((s: any) => s.title)).toEqual(['Kaju katli', 'Festival boxes'])
    expect(c.services.every((s: any) => s.image)).toBe(true)
    expect(c.pictures.map((p: any) => p.image)).toEqual(['https://s/sweets.jpg', 'https://own/shop.jpg', 'https://s/chosen.jpg'])
    expect(pictures).toHaveBeenCalledTimes(1)
  })

  it('still repairs by the rules when the AI cannot run, and never throws', async () => {
    h.ask.mockRejectedValue(new Error('down'))
    const r = await checkTrade(site())
    expect(r.checked).toBe(false)
    expect(r.fixed.length).toBeGreaterThan(0)
    expect(h.saved[0].content.services.map((s: any) => s.title)).toEqual(['Kaju katli', 'Haircuts', 'Festival boxes'])
  })

  it('saves nothing when all fits', async () => {
    const clean = site()
    clean.business.about = 'Lakshmi Sweets makes ghee sweets every morning.'
    clean.content = { ...clean.content, services: clean.content.services.slice(1, 2).map((s: any) => ({ ...s, image: 'https://s/k.jpg' })), faqs: clean.content.faqs.slice(1), words: { headline: 'Sweets for every day' } }
    h.ask.mockResolvedValue({ words: [], services: [], pictures: [] })
    expect(await checkTrade(clean)).toEqual({ fixed: [], checked: true, dropped: 0 })
    expect(h.saved).toHaveLength(0)
  })

  it('lays the repair onto the site as it is now: a text the owner changed meanwhile and pictures that landed stay', () => {
    const was = site()
    const fixed = ruleRepairs(was, SWEETS)
    const now = site()
    now.content.words.lead = 'Fresh sweets, made today.'
    now.content.pictures = [...now.content.pictures, { image: 'https://s/new.jpg', credit }]
    const out = mergeRepair(was, fixed, now)
    expect(out.content.words!.lead).toBe('Fresh sweets, made today.')
    expect(out.content.pictures!.map(p => p.image)).toContain('https://s/new.jpg')
    expect(out.content.services.map(s => s.title)).not.toContain('Sweets')
  })
})

describe('a card’s picture', () => {
  // A small library: what each search finds, filtered as the real search filters (onTopic against topic or search).
  const LIBRARY: Record<string, { url: string; alt: string }[]> = {
    'Savouries Sweet shop': [{ url: 'https://s/pink-milk-sweets.jpg', alt: 'pink milk sweets, indian sweet, dessert' }],
    Savouries: [{ url: 'https://s/pink-milk-sweets-2.jpg', alt: 'indian sweet, mithai' }],
    Mixture: [{ url: 'https://s/murukku.jpg', alt: 'murukku, mixture, indian snack' }],
    'Milk sweets Sweet shop': [{ url: 'https://s/peda.jpg', alt: 'milk sweets, peda, sweet' }],
    'Gift wrapping Sweet shop': [{ url: 'https://s/laddu.jpg', alt: 'laddu, sweets, festival' }],
  }
  const library = async (r: any) => {
    for (const q of r.queries) {
      const hit = (LIBRARY[q] ?? []).find(x => !r.onTopic || onTopic(x.alt, r.topic ?? q))
      if (hit) return { url: hit.url, credit }
    }
    return null
  }
  const services = [
    { title: 'Milk sweets', description: 'Peda and barfi made fresh each morning.', ai: true },
    { title: 'Savouries', description: 'Mixture, murukku and ribbon pakoda by the kilo.', ai: true },
    { title: 'Gift wrapping', description: 'Ribbons and paper for your parcel.', ai: true },
  ]

  it('on a site drawn now fits its own item, or the card has none', async () => {
    h.stock.mockImplementation(library)
    const out = await servicePictures(services, SWEETS, 'site-1', true)
    expect(out.map(s => s.image ?? null)).toEqual(['https://s/peda.jpg', 'https://s/murukku.jpg', null])
  })

  it('on a site drawn before is searched as it was', async () => {
    h.stock.mockImplementation(library)
    const out = await servicePictures(services, SWEETS, 'site-1')
    expect(out.map(s => s.image ?? null)).toEqual(['https://s/peda.jpg', 'https://s/pink-milk-sweets.jpg', 'https://s/laddu.jpg'])
  })

  it('reads which from the mark when the build checks the site', async () => {
    h.stock.mockImplementation(library)
    h.ask.mockResolvedValue({ words: [], services: [], pictures: [] })
    const marked = site()
    marked.content = { ...marked.content, services, words: { ...marked.content.words, reading: READING } }
    h.now = structuredClone(marked)
    await checkTrade(marked)
    expect(h.saved[0].content.services.map((s: any) => s.image ?? null)).toEqual(['https://s/peda.jpg', 'https://s/murukku.jpg', null])
  })
})

describe('the build’s limit', () => {
  it('is ₹30 of the site’s ₹50, and what a site spent before its budget is set aside', () => {
    expect(SHOWCASE_BUILD_LIMIT_INR).toBe(30)
    expect(buildLeftOf({ spent_inr: 0, spent_before_inr: 0 } as any)).toBe(30)
    expect(buildLeftOf({ spent_inr: 25, spent_before_inr: 0 } as any)).toBe(5)
    expect(buildLeftOf({ spent_inr: 31, spent_before_inr: 0 } as any)).toBe(0)
    expect(leftOf({ spent_inr: 31, spent_before_inr: 0 } as any)).toBe(19)
    expect(buildLeftOf({ spent_inr: 40, spent_before_inr: 20 } as any)).toBe(10)
  })
})

describe('a page without a picture', () => {
  it('never goes out silently', () => {
    const bare = site()
    bare.content.pictures = []
    expect(noPictureLine(bare)).toMatch(/no picture/)
    expect(noPictureLine(site())).toBeNull()
    bare.content.services[0].image = 'https://s/x.jpg'
    expect(noPictureLine(bare)).toBeNull()
  })
})
