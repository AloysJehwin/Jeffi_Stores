// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// A new Showcase draft joins the owner's workspace of the same business only; another business's draft has none
// until it is published and gets its own.

const m = vi.hoisted(() => ({ createShowcaseDraft: vi.fn(), businessWorkspace: vi.fn(), getOwnedShowcase: vi.fn(), updateShowcase: vi.fn(), refitDesign: vi.fn() }))
vi.mock('@/lib/showcase/store', () => ({ createShowcaseDraft: m.createShowcaseDraft, getOwnedShowcase: m.getOwnedShowcase, updateShowcase: m.updateShowcase }))
vi.mock('@/lib/showcase/builder-data', () => ({ setShowcaseSlug: vi.fn() }))
vi.mock('@/lib/showcase/workspace', () => ({ businessWorkspace: m.businessWorkspace }))
vi.mock('@controller/lib/showcase-builder/design', () => ({ refitDesign: m.refitDesign }))

import { saveShowcaseDetails } from '@controller/lib/showcase-builder/site'

beforeEach(() => {
  vi.clearAllMocks()
  m.createShowcaseDraft.mockImplementation(async (d: object) => ({ ok: true, site: d }))
})

describe('saveShowcaseDetails, a new draft', () => {
  it('joins the owner’s workspace of the same business', async () => {
    m.businessWorkspace.mockResolvedValue('store-1')
    await saveShowcaseDetails('owner-1', null, { slug: 'lens', business: { name: 'Lens & Light' } })
    expect(m.businessWorkspace).toHaveBeenCalledWith('owner-1', 'Lens & Light')
    expect(m.createShowcaseDraft.mock.calls[0][0]).toMatchObject({ ownerId: 'owner-1', tenantId: 'store-1' })
  })

  it('has no workspace for another business, nor when the lookup fails', async () => {
    m.businessWorkspace.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('db down'))
    await saveShowcaseDetails('owner-1', null, { slug: 'sweet', business: { name: 'Sweet Spot' } })
    await saveShowcaseDetails('owner-1', null, { slug: 'sweet', business: { name: 'Sweet Spot' } })
    expect(m.createShowcaseDraft.mock.calls.map(c => c[0].tenantId)).toEqual([null, null])
  })
})

describe('saveShowcaseDetails, the content', () => {
  it('keeps the page\'s words and the wishes kept for a custom design when the details form saves the content', async () => {
    const SITE = '7a1f2c52-1b7e-4a39-9a4f-0d6c0b7c2d12'
    const wishes = [{ text: 'an online booking calendar', at: '2026-12-29T10:00:00.000Z', from: 'call' }]
    m.getOwnedShowcase.mockResolvedValue({ id: SITE, slug: 'lens', business: { name: 'Lens & Light' }, content: { services: [], work: [], reviews: [], stats: [], faqs: [], words: { headline: 'Light, done well' }, wishes } })
    m.updateShowcase.mockImplementation(async (_id: string, patch: object) => ({ id: SITE, slug: 'lens', ...patch }))
    await saveShowcaseDetails('owner-1', SITE, { content: { services: [{ title: 'Portraits' }] } })
    expect(m.updateShowcase.mock.calls[0][1].content).toMatchObject({ services: [{ title: 'Portraits' }], words: { headline: 'Light, done well' }, wishes })
  })

  it('draws the worn design again for what the site has now, as a call does, and a failed redraw does not fail the save', async () => {
    const SITE = '8b2f2c52-1b7e-4a39-9a4f-0d6c0b7c2d13'
    m.getOwnedShowcase.mockResolvedValue({ id: SITE, slug: 'lens', business: { name: 'Lens & Light' }, content: { services: [], work: [], reviews: [], stats: [], faqs: [] } })
    m.updateShowcase.mockImplementation(async (_id: string, patch: object) => ({ id: SITE, slug: 'lens', ...patch }))
    const reviews = [{ name: 'Asha R', quote: 'Lovely', hidden: true }]
    expect(await saveShowcaseDetails('owner-1', SITE, { content: { reviews } })).toMatchObject({ ok: true })
    expect(m.refitDesign.mock.calls[0][0]).toMatchObject({ id: SITE, content: { reviews: [{ name: 'Asha R', hidden: true }] } })
    m.refitDesign.mockRejectedValueOnce(new Error('db down'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await saveShowcaseDetails('owner-1', SITE, { business: { name: 'Lens & Light', hours: '9 to 6' } })).toMatchObject({ ok: true })
    expect(m.refitDesign).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('design not drawn again'), 'db down')
    warn.mockRestore()
    // Nothing saved, nothing drawn.
    await saveShowcaseDetails('owner-1', SITE, {})
    expect(m.refitDesign).toHaveBeenCalledTimes(2)
  })
})

describe('saveShowcaseDetails, a copy older than the site', () => {
  it('keeps what the owner did not change since their copy, and takes what they did, emptied too', async () => {
    const SITE = '9c3f2c52-1b7e-4a39-9a4f-0d6c0b7c2d14'
    // "Write it for me" wrote a profession, an about, a description and a question after the form was loaded.
    m.getOwnedShowcase.mockResolvedValue({
      id: SITE,
      slug: 'tailor',
      business: { name: 'Sample Tailors', phone: '+91 90000 00000', profession: 'Tailor', about: 'Shirts made to measure.' },
      content: { services: [{ title: 'Shirts', description: 'Made to measure.', ai: true }], work: [], reviews: [], stats: [], faqs: [{ q: 'Do you alter?', a: 'Yes.', ai: true }] },
    })
    m.updateShowcase.mockImplementation(async (_id: string, patch: object) => ({ id: SITE, slug: 'tailor', ...patch }))
    const base = { business: { name: 'Sample Tailors', phone: '+91 90000 00000', profession: '', about: '' }, content: { services: [{ title: 'Shirts' }], work: [], reviews: [], stats: [], faqs: [] } }
    await saveShowcaseDetails('owner-1', SITE, { base, business: { ...base.business, hours: '9 to 7' }, content: { ...base.content, reviews: [{ name: 'Asha R', quote: 'Lovely fit' }] } })
    const patch = m.updateShowcase.mock.calls[0][1]
    expect(patch.business).toMatchObject({ profession: 'Tailor', about: 'Shirts made to measure.', hours: '9 to 7', phone: '+91 90000 00000' })
    expect(patch.content).toMatchObject({ services: [{ title: 'Shirts', description: 'Made to measure.' }], faqs: [{ q: 'Do you alter?' }], reviews: [{ name: 'Asha R' }] })
    await saveShowcaseDetails('owner-1', SITE, { base: { business: { name: 'Sample Tailors', about: 'Shirts made to measure.' } }, business: { name: 'Sample Tailors', about: '' } })
    expect(m.updateShowcase.mock.calls[1][1].business).toMatchObject({ profession: 'Tailor' })
    expect(m.updateShowcase.mock.calls[1][1].business.about).toBeUndefined()
  })
})

describe('saveShowcaseDetails, their own words', () => {
  it('shows a tagline, About or profession changed here at once: the page word stored over it goes, the others stay', async () => {
    const SITE = 'ad4f2c52-1b7e-4a39-9a4f-0d6c0b7c2d15'
    const business = { name: 'Sample Bakes', tagline: 'Bakes for every table', about: 'We bake.', profession: 'Bakery' }
    m.getOwnedShowcase.mockResolvedValue({ id: SITE, slug: 'bakes', business, content: { services: [], work: [], reviews: [], stats: [], faqs: [], words: { headline: 'Fresh bakes daily', story_text: 'We bake for families.', cta: 'Order a cake' } } })
    m.updateShowcase.mockImplementation(async (_id: string, patch: object) => ({ id: SITE, slug: 'bakes', ...patch }))
    await saveShowcaseDetails('owner-1', SITE, { business: { ...business, tagline: 'Bread the way my grandmother made it' } })
    const words = m.updateShowcase.mock.calls[0][1].content.words
    expect(words).toMatchObject({ story_text: 'We bake for families.', cta: 'Order a cake' })
    expect(words.headline).toBeUndefined()
    await saveShowcaseDetails('owner-1', SITE, { business: { ...business, hours: '8 to 8' } })
    expect(m.updateShowcase.mock.calls[1][1].content).toBeUndefined()
  })
})

describe('saveShowcaseDetails, the map link', () => {
  const SITE = '6f0f1c52-1b7e-4a39-9a4f-0d6c0b7c2d11'
  const PLACE = 'https://www.google.com/maps/place/Lens/@13.05,80.25,17z/data=!3m1!4b1!8m2!3d13.0512!4d80.2489'
  const SHORT = 'https://maps.app.goo.gl/AbCd1234'

  it('pins the place a map link names', async () => {
    m.businessWorkspace.mockResolvedValue(null)
    await saveShowcaseDetails('owner-1', null, { slug: 'lens', business: { name: 'Lens & Light', mapUrl: PLACE } })
    expect(m.createShowcaseDraft.mock.calls[0][0].business.mapPin).toEqual({ from: PLACE, lat: 13.0512, lng: 80.2489 })
  })

  it('keeps the pin it had while the link stays, and drops it with the link', async () => {
    const pin = { from: SHORT, lat: 13.0512, lng: 80.2489 }
    m.getOwnedShowcase.mockResolvedValue({ id: SITE, slug: 'lens', business: { name: 'Lens & Light', mapUrl: SHORT, mapPin: pin } })
    m.updateShowcase.mockImplementation(async (_id: string, patch: object) => ({ id: SITE, slug: 'lens', ...patch }))
    await saveShowcaseDetails('owner-1', SITE, { business: { name: 'Lens & Light', mapUrl: SHORT } })
    expect(m.updateShowcase.mock.calls[0][1].business.mapPin).toEqual(pin)
    await saveShowcaseDetails('owner-1', SITE, { business: { name: 'Lens & Light', address: '9 Main Rd' } })
    expect(m.updateShowcase.mock.calls[1][1].business.mapPin).toBeUndefined()
  })
})
