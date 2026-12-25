// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// A redesign asked for on a call or chat for a site its owner claimed: made as a new version beside the site from the
// contact's saved brief (the outreach build's first design: brief, plan, one direction, the page, on the deep model,
// platform-funded within the Showcase free cap), never onto the site or the owner's studio. The same brief again
// leaves what it made; a failure is kept on the version.

const CONTACT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const SITE = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

const h = vi.hoisted(() => ({
  contact: null as any,
  site: null as any,
  events: [] as { kind: string; data: any }[],
  models: [] as string[],
  budgets: [] as number[],
  ai: { down: false },
  getShowcaseById: vi.fn(),
  updateShowcase: vi.fn(),
  createRevision: vi.fn(),
  failRevision: vi.fn(),
  finishRevision: vi.fn(),
  getRevision: vi.fn(),
  latestRevision: vi.fn(),
  revisionsToday: vi.fn(),
  addRevisionSpend: vi.fn(),
  showcaseBrief: vi.fn(),
  planShowcase: vi.fn(),
  directions: vi.fn(),
  generatePage: vi.fn(),
  showcaseStarter: vi.fn(),
  showcasePictures: vi.fn(),
}))

vi.mock('@/lib/site/studio', () => ({
  cleanAnswers: (a: Record<string, unknown>) => a,
  showcaseBrief: h.showcaseBrief,
  planShowcase: h.planShowcase,
  directions: h.directions,
  generatePage: h.generatePage,
  showcaseStarter: h.showcaseStarter,
  showcasePictures: h.showcasePictures,
  studioSpentInr: () => 12.5,
  StudioAiDownError: class StudioAiDownError extends Error {},
  runStudioFunded: (fn: () => unknown, budget: number) => {
    h.budgets.push(budget)
    return fn()
  },
  runStudioWithModel: (m: string, fn: () => unknown) => {
    h.models.push(m)
    return fn()
  },
}))
vi.mock('@/lib/site/ai-status', () => ({ siteAiKnownDown: () => h.ai.down }))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: h.getShowcaseById, updateShowcase: h.updateShowcase }))
vi.mock('@controller/lib/showcase-builder/studio', () => ({ detailsAnswers: (s: { business: { name: string } }) => ({ storeName: s.business.name }) }))
vi.mock('@controller/lib/showcase-builder/revisions', () => ({
  addRevisionSpend: h.addRevisionSpend,
  createRevision: h.createRevision,
  failRevision: h.failRevision,
  finishRevision: h.finishRevision,
  getRevision: h.getRevision,
  latestRevision: h.latestRevision,
  revisionsToday: h.revisionsToday,
}))
vi.mock('@controller/lib/site-studio/allowance', () => ({ SHOWCASE_FREE_CAP_INR: () => 150 }))
vi.mock('@controller/lib/outreach/contacts', () => ({ getContact: async () => structuredClone(h.contact) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: async (_c: string, kind: string, o: { data?: unknown }) => void h.events.push({ kind, data: o?.data }) }))
vi.mock('@controller/lib/outreach/build/facts', () => ({ contactFacts: () => ({}), studioFactsOf: () => undefined }))
vi.mock('@controller/lib/outreach/build/state', () => ({ readBuild: (extra: any) => extra?.build ?? { state: 'idle', builds: 0 } }))
vi.mock('@controller/lib/outreach/build/sketch', () => ({ pickTheme: () => 'glass.mint', directionOf: (id: string) => ({ id, name: id, theme: {} }) }))
vi.mock('@controller/lib/outreach/build/run', () => ({ outreachModel: () => 'deep' }))

import { requestRevision, runRevision } from '@controller/lib/outreach/build/revision'
import { briefHash } from '@controller/lib/outreach/build/brief'
import { StudioAiDownError } from '@/lib/site/studio'

const BRIEF = { whatTheyDo: 'Sweets across Karnataka', style: 'simple and clear' }
const PAGE = { key: 'showcase:home', label: 'Your page', sections: [] }
const DOC = { order: ['hero'], blocks: { hero: {} } }
const DIRECTION = { id: 'mithai', name: 'Mithai', theme: { colors: { primary: '#b5523b' } } }
const events = (kind: string) => h.events.filter(e => e.kind === kind)

beforeEach(() => {
  vi.clearAllMocks()
  h.events.length = 0
  h.models.length = 0
  h.budgets.length = 0
  h.ai.down = false
  h.contact = { id: CONTACT, status: 'claimed', category: 'Sweet shop', city: 'Bangalore', language: 'en', extra: { brief: BRIEF, build: { hash: 'built-before' } }, showcase_site_id: SITE }
  h.site = {
    id: SITE,
    status: 'live',
    theme: {},
    business: { name: 'Apple Store', profession: 'Refurbished phone seller', city: 'Whitefield' },
    content: { services: [{ title: 'Phone repair', ai: true }], faqs: [{ q: 'Do you fix phones?', a: 'Yes.', ai: true }], work: [], reviews: [], stats: [], pictures: [{ image: 'https://x/sketch.webp', sketch: true, at: 1 }] },
  }
  h.getShowcaseById.mockImplementation(async () => structuredClone(h.site))
  h.latestRevision.mockResolvedValue(null)
  h.addRevisionSpend.mockResolvedValue(undefined)
  h.failRevision.mockResolvedValue(undefined)
  h.revisionsToday.mockResolvedValue(0)
  h.createRevision.mockResolvedValue('rev-1')
  h.getRevision.mockResolvedValue(null)
  h.finishRevision.mockResolvedValue(true)
  h.showcaseBrief.mockResolvedValue({ storeName: 'Apple Store', category: 'Sweet shop' })
  h.planShowcase.mockResolvedValue({ approach: 'one', pages: [PAGE], themed: [] })
  h.directions.mockResolvedValue([DIRECTION])
  h.generatePage.mockResolvedValue(DOC)
  h.showcaseStarter.mockResolvedValue({ services: [{ title: 'Mysore pak', description: 'Ghee-rich.', ai: true }], faqs: [{ q: 'Do you deliver?', a: 'Call us to ask.', ai: true }] })
  h.showcasePictures.mockResolvedValue({ pictures: [{ image: 'https://x/mood.webp', ai: true }] })
})

describe('requestRevision', () => {
  it('starts a new version from the saved brief and makes it beside the site, on the deep model within the free cap', async () => {
    h.getRevision.mockResolvedValue({ id: 'rev-1', siteId: SITE, contactId: CONTACT, status: 'building' })
    expect(await requestRevision(CONTACT, 'call')).toBe('started')
    expect(h.createRevision).toHaveBeenCalledWith({ siteId: SITE, contactId: CONTACT, source: 'call', briefHash: briefHash(BRIEF), request: BRIEF })
    expect(events('revision_started')[0].data).toEqual({ site_id: SITE, revision_id: 'rev-1' })
    await vi.waitFor(() => expect(h.finishRevision).toHaveBeenCalled())
    const [id, made] = h.finishRevision.mock.calls[0]
    expect(id).toBe('rev-1')
    expect(made.page).toBe(DOC)
    expect(made.studio).toMatchObject({ direction: DIRECTION, directions: [DIRECTION] })
    expect(made.business.profession).toBeTruthy()
    expect(made.business.profession).not.toBe('Refurbished phone seller')
    // The old trade's suggestions and the sketch's picture go; the new kind's fill their place.
    expect(made.content.services).toEqual([{ title: 'Mysore pak', description: 'Ghee-rich.', ai: true }])
    expect(JSON.stringify(made.content.faqs)).not.toContain('fix phones')
    expect(made.content.pictures).toEqual([{ image: 'https://x/mood.webp', ai: true }])
    expect(h.models).toEqual(['deep'])
    expect(h.budgets).toEqual([150])
    expect(h.addRevisionSpend).toHaveBeenCalledWith('rev-1', 12.5)
    expect(h.directions).toHaveBeenCalledWith(expect.anything(), 1, { ask: 'A look like: simple and clear' })
    await vi.waitFor(() => expect(events('revision_ready')).toHaveLength(1))
    expect(h.updateShowcase).not.toHaveBeenCalled()
  })

  it('the same brief again leaves what it made: one ready or being made, one set aside, the design they have', async () => {
    const hash = briefHash(BRIEF)
    for (const [status, want] of [['ready', 'ready'], ['building', 'building'], ['discarded', 'discarded'], ['published', 'same']] as const) {
      h.latestRevision.mockResolvedValueOnce({ id: 'rev-0', status, briefHash: hash })
      expect(await requestRevision(CONTACT, 'chat')).toBe(want)
    }
    h.contact.extra.build.hash = hash
    expect(await requestRevision(CONTACT, 'chat')).toBe('same')
    expect(h.createRevision).not.toHaveBeenCalled()
    // One that failed is made again.
    h.latestRevision.mockResolvedValueOnce({ id: 'rev-0', status: 'failed', briefHash: hash })
    expect(await requestRevision(CONTACT, 'chat')).toBe('started')
  })

  it('starts nothing without what they do, while the site AI is down, past the day\'s versions, or when another request took the site', async () => {
    h.contact.extra.brief = { style: 'bold' }
    expect(await requestRevision(CONTACT, 'call')).toBe('not_ready')
    h.contact.extra.brief = BRIEF
    h.ai.down = true
    expect(await requestRevision(CONTACT, 'call')).toBe('ai_down')
    h.ai.down = false
    h.revisionsToday.mockResolvedValueOnce(3)
    expect(await requestRevision(CONTACT, 'call')).toBe('limit')
    expect(events('revision_limit')).toHaveLength(1)
    expect(h.createRevision).not.toHaveBeenCalled()
    h.createRevision.mockResolvedValueOnce(null)
    expect(await requestRevision(CONTACT, 'call')).toBe('building')
    expect(events('revision_started')).toHaveLength(0)
  })
})

describe('runRevision', () => {
  beforeEach(() => {
    h.getRevision.mockResolvedValue({ id: 'rev-1', siteId: SITE, contactId: CONTACT, status: 'building' })
  })

  it('keeps a failed design on the version and leaves the site alone', async () => {
    h.generatePage.mockRejectedValueOnce(new Error('model refused'))
    expect(await runRevision('rev-1')).toBe(false)
    expect(h.failRevision).toHaveBeenCalledWith('rev-1', 'model refused')
    expect(h.finishRevision).not.toHaveBeenCalled()
    expect(events('revision_failed')[0].data).toMatchObject({ site_id: SITE, revision_id: 'rev-1', error: 'model refused' })
    h.showcaseBrief.mockRejectedValueOnce(new StudioAiDownError())
    expect(await runRevision('rev-1')).toBe(false)
    expect(events('revision_failed')[1].data).toMatchObject({ ai_down: true })
    expect(h.updateShowcase).not.toHaveBeenCalled()
  })

  it('makes nothing for a version no longer being made, and reports one replaced meanwhile', async () => {
    h.getRevision.mockResolvedValueOnce({ id: 'rev-1', siteId: SITE, contactId: CONTACT, status: 'discarded' })
    expect(await runRevision('rev-1')).toBe(false)
    expect(h.showcaseBrief).not.toHaveBeenCalled()
    h.finishRevision.mockResolvedValueOnce(false)
    expect(await runRevision('rev-1')).toBe(false)
    expect(events('revision_ready')).toHaveLength(0)
  })
})
