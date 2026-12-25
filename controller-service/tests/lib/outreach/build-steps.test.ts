import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => {
  class OutreachBuildError extends Error {
    constructor(
      readonly code: string,
      message: string
    ) {
      super(message)
    }
  }
  return {
    OutreachBuildError,
    contactOrThrow: vi.fn(),
    mergeBrief: vi.fn(),
    updateSketch: vi.fn(),
    sitePictures: vi.fn(),
    getContact: vi.fn(),
    getShowcaseById: vi.fn(),
    findPhotos: vi.fn(),
    getStudioSession: vi.fn(),
    checkPage: vi.fn(),
    withContact: vi.fn(),
    writeExtra: vi.fn(),
  }
})

vi.mock('@controller/lib/outreach/build', () => ({ contactOrThrow: h.contactOrThrow, mergeBrief: h.mergeBrief, updateSketch: h.updateSketch, sitePictures: h.sitePictures, OutreachBuildError: h.OutreachBuildError }))
vi.mock('@controller/lib/outreach/contacts', () => ({ getContact: h.getContact }))
vi.mock('@controller/lib/outreach/build/state', () => ({ readBuild: (e: any) => e?.build ?? { state: 'idle', builds: 0 }, withContact: h.withContact, writeExtra: h.writeExtra }))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: h.getShowcaseById }))
vi.mock('@/lib/showcase/types', () => ({ SHOWCASE_PAGE_KEY: 'showcase' }))
vi.mock('@controller/lib/outreach/build/sketch-content', () => ({ findPhotos: h.findPhotos }))
vi.mock('@controller/lib/outreach/build/run', () => ({ checkPage: h.checkPage }))
vi.mock('@controller/lib/site-studio/sessions', () => ({ getStudioSession: h.getStudioSession }))

import { readSteps, recordStep, runCopy, runFacts, runPictures, runQa } from '@controller/lib/outreach/build/steps'

const contact = { id: 'c1', showcase_site_id: 's1', category: 'Sweets', city: 'Madurai', extra: { brief: { whatTheyDo: 'Sweet shop' } } }

beforeEach(() => {
  vi.clearAllMocks()
  h.contactOrThrow.mockResolvedValue(contact)
})

describe('step results on the contact', () => {
  it('reads only well-formed results', () => {
    const at = '2026-12-07T06:00:00.000Z'
    expect(readSteps({ steps: { facts: { at, ok: true, siteId: 's1' }, copy: { ok: true }, bogus: { at, ok: true }, qa: 'x' } })).toEqual({ facts: { at, ok: true, siteId: 's1' } })
    expect(readSteps(null)).toEqual({})
  })

  it('records a step next to the others under the contact lock, and never throws', async () => {
    const at = new Date('2026-12-07T06:00:00.000Z')
    h.withContact.mockImplementation(async (_id: string, fn: any) => fn({ id: 'c1', extra: { steps: { facts: { at: 'a', ok: true } } } }, 'tx'))
    await recordStep('c1', 'copy', true, { tagline: 'Fresh' }, at)
    expect(h.writeExtra).toHaveBeenCalledWith('tx', 'c1', { steps: { facts: { at: 'a', ok: true }, copy: { tagline: 'Fresh', at: at.toISOString(), ok: true } } })
    h.withContact.mockRejectedValue(new Error('db down'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(recordStep('c1', 'qa', false)).resolves.toBeUndefined()
    warn.mockRestore()
  })
})

describe('runFacts', () => {
  it('saves the brief without starting the design or touching the sketch', async () => {
    h.mergeBrief.mockResolvedValue({ building: false, missing: ['audience'] })
    h.getContact.mockResolvedValue(contact)
    const r = await runFacts('c1', { whatTheyDo: 'Sweet shop' }, { businessName: 'Sri Ganesh' })
    expect(h.mergeBrief).toHaveBeenCalledWith('c1', { whatTheyDo: 'Sweet shop' }, { businessName: 'Sri Ganesh' }, { hold: true, sketch: false })
    expect(r).toMatchObject({ siteId: 's1', ready: true, missing: ['audience'], brief: { whatTheyDo: 'Sweet shop' } })
  })

  it('is not ready while the brief lacks what they do', async () => {
    h.mergeBrief.mockResolvedValue({ building: false, missing: ['whatTheyDo'] })
    h.getContact.mockResolvedValue({ ...contact, extra: {} })
    expect((await runFacts('c1', {}, {})).ready).toBe(false)
  })
})

describe('runCopy', () => {
  it('rewrites the sketch copy without the photos and reads the result back', async () => {
    h.getShowcaseById.mockResolvedValue({ business: { tagline: 'Fresh', about: 'Story' }, content: { services: [1, 2] } })
    const r = await runCopy('c1', { language: 'ta' })
    expect(h.updateSketch).toHaveBeenCalledWith(contact, { whatTheyDo: 'Sweet shop' }, { state: 'idle', builds: 0 }, { language: 'ta' }, { photos: false })
    expect(r).toEqual({ siteId: 's1', tagline: 'Fresh', about: 'Story', services: 2 })
  })

  it('refuses a contact with no draft and names the step that makes one', async () => {
    h.contactOrThrow.mockResolvedValue({ ...contact, showcase_site_id: null })
    await expect(runCopy('c1', {})).rejects.toMatchObject({ code: 'no_site', message: expect.stringContaining('Business facts') })
  })
})

describe('runPictures', () => {
  it('counts every picture, sketch ones included, and says how many are still coming', async () => {
    h.getShowcaseById.mockResolvedValue({ id: 's1', content: {} })
    h.findPhotos.mockResolvedValue({ searched: true, coming: 1 })
    h.sitePictures.mockResolvedValue(3)
    expect(await runPictures('c1')).toEqual({ siteId: 's1', pictures: 3, searched: true, coming: 1 })
    expect(h.findPhotos).toHaveBeenCalledWith({ id: 's1', content: {} }, { whatTheyDo: 'Sweet shop' }, { id: 'c1', category: 'Sweets', city: 'Madurai' })
    expect(h.sitePictures).toHaveBeenCalledWith('s1', true)
  })

  it('looks for no trade the old business had once they named another', async () => {
    h.contactOrThrow.mockResolvedValue({ ...contact, business_name: 'Refone', extra: { provenance: { businessName: { source: 'call', at: '2026-12-07T06:00:00.000Z', was: 'Sri Ganesh Sweets' } } } })
    h.getShowcaseById.mockResolvedValue({ id: 's1', content: {} })
    h.findPhotos.mockResolvedValue({ searched: false, coming: 0 })
    await runPictures('c1')
    expect(h.findPhotos).toHaveBeenCalledWith(expect.anything(), expect.anything(), { id: 'c1', category: null, city: 'Madurai' })
  })

  it('a search that throws is not a failure: the count says what the site has', async () => {
    h.getShowcaseById.mockResolvedValue({ id: 's1', content: {} })
    h.findPhotos.mockRejectedValue(new Error('providers down'))
    h.sitePictures.mockResolvedValue(0)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await runPictures('c1')).toEqual({ siteId: 's1', pictures: 0, searched: false, coming: 0 })
    warn.mockRestore()
  })

  it('fails without a site', async () => {
    h.getShowcaseById.mockResolvedValue(null)
    await expect(runPictures('c1')).rejects.toMatchObject({ code: 'no_site' })
  })
})

describe('runQa', () => {
  it('runs the checks on the built page and returns the report', async () => {
    h.getShowcaseById.mockResolvedValue({ id: 's1', ownerId: 'o1' })
    h.getStudioSession.mockResolvedValue({ pages: { showcase: {} } })
    h.checkPage.mockResolvedValue({ session: {}, report: { found: 3, fixed: 2, left: ['wide text'] } })
    expect(await runQa('c1')).toEqual({ siteId: 's1', checked: true, found: 3, fixed: 2, left: ['wide text'] })
    expect(h.checkPage).toHaveBeenCalledWith('c1', 's1', { pages: { showcase: {} } })
  })

  it('a page that is not built yet is "not checked", not an error', async () => {
    h.getShowcaseById.mockResolvedValue({ id: 's1', ownerId: 'o1' })
    h.getStudioSession.mockResolvedValue({ pages: {} })
    expect(await runQa('c1')).toEqual({ siteId: 's1', checked: false, found: 0, fixed: 0, left: [] })
    expect(h.checkPage).not.toHaveBeenCalled()
  })
})
