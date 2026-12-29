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
