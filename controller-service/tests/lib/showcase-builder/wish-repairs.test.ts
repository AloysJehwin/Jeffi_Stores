// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

// What the sweet shop's preview got wrong, each with a made-up sweet shop: a remark from the call never becomes the
// About text (in the brief, the inferred about or a change), and a wish for more photos is done, not written down.
// Filler services and questions about what the page shows are the trade check's (also checked here).

const h = vi.hoisted(() => ({ now: null as any, saved: [] as any[], hits: [] as any[], stock: vi.fn(), refit: vi.fn(async () => true) }))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/ai/stock', () => ({ seedOf: () => 7, stockPicture: h.stock }))
vi.mock('@/lib/site/studio/ai', () => ({ askJson: vi.fn(), orNull: () => null, StudioBudgetError: class extends Error {}, StudioAiDownError: class extends Error {} }))
vi.mock('@/lib/showcase/store', () => ({
  getShowcaseById: async () => structuredClone(h.now),
  updateShowcase: async (_id: string, patch: any) => (h.saved.push(patch), (h.now = { ...h.now, ...patch })),
}))
vi.mock('@controller/lib/showcase-builder/pictures', () => ({
  photoQuery: (s: string) => (s ?? '').toLowerCase().trim(),
  searchPhotos: async () => h.hits,
  pickPhoto: async (_q: string, _shape: string, id: string) => ({ url: `https://images.example.com/${id}.jpg`, alt: `Photo ${id}`, credit: { name: 'P', url: 'https://example.com/p', source: 'Pexels', pageUrl: `https://example.com/${id}` } }),
}))
vi.mock('@controller/lib/showcase-builder/design', async () => {
  const { kindOfBusiness } = await import('@/lib/site/themes/showcase')
  return { businessKind: (site: any) => kindOfBusiness({ category: site.business.profession }), refitDesign: h.refit, chooseSection: vi.fn(), recipeOf: vi.fn(), whatItHas: vi.fn() }
})
vi.mock('@controller/lib/showcase-builder/studio', () => ({ startShowcaseStudio: vi.fn() }))
vi.mock('@controller/lib/site-studio/sessions', () => ({ getStudioSession: vi.fn() }))
vi.mock('@controller/lib/site-studio/funded', () => ({ funded: vi.fn() }))

import { morePhotos } from '@controller/lib/showcase-builder/change-photo'
import { publicRoute, routeByRules } from '@controller/lib/showcase-builder/change-site'
import { dodgingFaq, fillerService } from '@controller/lib/showcase-builder/trade-check'
import { businessWith, mergeBriefs } from '@controller/lib/outreach/build/brief'
import { kindOfBusiness } from '@/lib/site/themes/showcase'

const NOTE = 'The owner approved the preview and asked for sweet photos to be added.'
const SWEETS = kindOfBusiness({ category: 'Sweet shop' })
const business = { name: 'Sample Sweets', profession: 'Sweet shop', city: 'Madurai', hours: 'Mon to Sat, 9 am to 9 pm', phone: '+91 90000 00000' }
const site = (): any => ({
  id: 'site-1',
  ownerId: 'o-1',
  business,
  content: { services: [{ title: 'Milk sweets', description: 'Peda and burfi.' }, { title: 'Gift boxes' }], work: [], reviews: [], stats: [], faqs: [], pictures: [{ image: 'https://images.example.com/top.jpg', at: 0 }] },
})

beforeEach(() => {
  h.now = site()
  h.saved = []
  h.hits = [{ id: 'a', pageUrl: 'https://example.com/a' }, { id: 'b', pageUrl: 'https://example.com/b' }, { id: 'c', pageUrl: 'https://example.com/c' }, { id: 'd', pageUrl: 'https://example.com/d' }]
  h.stock.mockReset()
  h.stock.mockImplementation(async ({ queries }: { queries: string[] }) => ({ url: `https://images.example.com/${encodeURIComponent(queries[1])}.jpg`, credit: { name: 'P', url: 'https://example.com/p', source: 'Pexels', pageUrl: `https://example.com/s/${queries[1]}` } }))
  h.refit.mockClear()
})

describe('a remark from the call is never the About text', () => {
  it('leaves the brief: what they do keeps only the facts, a remark among the highlights goes', () => {
    const b = mergeBriefs({}, { whatTheyDo: `Sweet shop. ${NOTE}`, highlights: ['Pure ghee sweets', 'Owner wants more photos on the website'] })
    expect(b.whatTheyDo).toBe('Sweet shop.')
    expect(b.highlights).toEqual(['Pure ghee sweets'])
  })

  it('never reaches the site built from that brief, nor from an inferred about', () => {
    const out = businessWith(business as never, { whatTheyDo: `Sweet shop. Milk sweets and laddus. ${NOTE}` }, 'Sweet shop', { about: `Sample Sweets makes milk sweets. ${NOTE}` })
    expect(`${out.about} ${out.tagline}`).not.toMatch(/owner|preview|photos/i)
  })
})

describe('a wish is sorted for what it asks', () => {
  const ctx = { look: 'bazaar', shown: ['opening', 'services', 'story', 'contact'] as any, hidden: [] }
  it('more photos are more photos, not another one at the top', () => {
    expect(routeByRules('Add more photos of the sweets', ctx)).toEqual({ action: 'photo', subject: 'sweets', more: true })
    expect(routeByRules('Use another photo at the top', ctx)).not.toHaveProperty('more')
  })

  it('a call remark sorted as the About text becomes the photos it asks for; one with no order is only noted', () => {
    expect(publicRoute({ action: 'detail', field: 'about', value: NOTE }, NOTE, 'call')).toMatchObject({ action: 'photo', more: true })
    expect(publicRoute({ action: 'detail', field: 'about', value: 'The owner approved the preview.' }, 'The owner approved the preview.', 'call')).toEqual({ action: 'none' })
    expect(publicRoute({ action: 'detail', field: 'about', value: 'We make sweets in pure ghee.' }, 'We make sweets in pure ghee.', 'call')).toEqual({ action: 'none' })
    // Typed by the owner in the portal, their About is theirs, less any line about the job.
    expect(publicRoute({ action: 'detail', field: 'about', value: `We make sweets in pure ghee. ${NOTE}` }, 'x', 'portal')).toEqual({ action: 'detail', field: 'about', value: 'We make sweets in pure ghee.' })
    expect(publicRoute({ action: 'text', key: 'lead', text: NOTE }, `Make the line say ${NOTE}`, 'portal')).toMatchObject({ action: 'photo' })
  })
})

describe('a wish for more photos is done', () => {
  it('gives what they sell its pictures and fills the free picture places, then draws the page again', async () => {
    const done = await morePhotos(site(), 'sweets', { look: 'bazaar', custom: false })
    expect(done).toMatchObject({ ok: true, label: 'more photos', drawn: true, message: { key: 'photosAdded', values: { subject: 'sweets', count: '5', many: 'yes' } } })
    const c = h.now.content
    expect(c.services.every((s: any) => s.image)).toBe(true)
    expect(c.pictures.map((p: any) => p.at)).toEqual([0, 1, 2, 3])
    expect(c.pictures[0].image).toBe('https://images.example.com/top.jpg')
    expect(h.refit).toHaveBeenCalledOnce()
  })

  it('says so when no photo fits, and saves nothing', async () => {
    h.hits = []
    h.stock.mockResolvedValue(null)
    const done = await morePhotos(site(), 'sweets', { look: 'bazaar', custom: false })
    expect(done).toMatchObject({ ok: false, message: { key: 'photosNone' } })
    expect(h.saved).toEqual([])
  })

  it('asks for a design first', async () => {
    expect(await morePhotos(site(), 'sweets', { look: null, custom: false })).toMatchObject({ ok: false, message: { key: 'pickDesign' } })
  })
})

describe('filler and dodged questions', () => {
  it('a service that only repeats the kind is filler; one that says what it is stays', () => {
    expect(fillerService({ title: 'Sweets', description: 'The shop sells sweets.', ai: true }, business as never, SWEETS)).toBe(true)
    expect(fillerService({ title: 'Kaju katli', description: 'Cashew sweets cut by hand.', ai: true }, business as never, SWEETS)).toBe(false)
  })

  it('a question about what the page shows (hours, contact) is not asked', () => {
    expect(dodgingFaq({ q: 'When is the shop open?', a: 'Check the details on this page.', ai: true }, business as never)).toBe(true)
    expect(dodgingFaq({ q: 'How can I get in touch?', a: 'Use the contact details.', ai: true }, business as never)).toBe(true)
    expect(dodgingFaq({ q: 'Do you make sugar-free sweets?', a: 'Yes, on order.', ai: true }, business as never)).toBe(false)
  })
})
