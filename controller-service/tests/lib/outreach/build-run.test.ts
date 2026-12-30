// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// The words run in the background once a person has spoken: the design they saw stays (its first only when none
// landed), the words come in one call on the site's budget, the page is drawn again for what the site has then, and the
// checks run without AI. Another trade writes the words again around the texts the person asked for. A failure leaves
// the page alone and is recorded, never thrown.

const SYSTEM = { id: '99999999-9999-4999-8999-999999999999' }
const CONTACT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const SITE = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

const h = vi.hoisted(() => ({
  contact: null as any,
  writes: [] as any[],
  events: [] as { kind: string; data: any }[],
  session: null as any,
  models: [] as string[],
  getShowcaseById: vi.fn(),
  getStudioSession: vi.fn(),
  getStudioSessionById: vi.fn(),
  writeWords: vi.fn(),
  checkTrade: vi.fn(async () => ({ fixed: [] as string[], checked: true, dropped: 0 })),
  firstDesign: vi.fn(),
  redraw: vi.fn(),
  copyStudioPage: vi.fn(),
  publishOwnerShowcase: vi.fn(),
  recordShowcaseGeneration: vi.fn(),
  qa: vi.fn(),
  reconcile: vi.fn(),
  updateSketch: vi.fn(),
  factStats: vi.fn(),
}))

vi.mock('@controller/lib/outreach/workflows/engine', () => ({ emitSiteEvent: vi.fn(async () => ({ resumed: 0 })) }))
vi.mock('@controller/lib/outreach/contacts', () => ({ getContact: async () => structuredClone(h.contact) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: async (_c: string, kind: string, o: { data?: unknown }) => void h.events.push({ kind, data: o?.data }) }))
vi.mock('@controller/lib/outreach/claim', () => ({ siteHolderId: async (c: any) => c?.owner_id ?? SYSTEM.id }))
vi.mock('@controller/lib/outreach/build/reconcile', () => ({ reconcileBrief: h.reconcile }))
vi.mock('@controller/lib/outreach/build/auto-publish', () => ({ publishWhenBuilt: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/build', () => ({ updateSketch: h.updateSketch }))
vi.mock('@controller/lib/outreach/build/facts', async orig => ({ ...(await orig<typeof import('@controller/lib/outreach/build/facts')>()), writeFactStats: h.factStats }))
vi.mock('@controller/lib/outreach/build/state', async orig => ({
  ...(await orig<typeof import('@controller/lib/outreach/build/state')>()),
  withContact: async (_id: string, fn: (c: unknown, tx: unknown) => unknown) => fn(structuredClone(h.contact), {}),
  writeExtra: async (_tx: unknown, _id: string, patch: Record<string, unknown>) => {
    h.writes.push(patch)
    h.contact.extra = { ...h.contact.extra, ...patch }
  },
}))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: h.getShowcaseById, recordShowcaseGeneration: h.recordShowcaseGeneration }))
vi.mock('@controller/lib/showcase-builder/qa', () => ({ qaShowcasePage: h.qa }))
vi.mock('@controller/lib/showcase-builder/publish', () => ({ copyStudioPage: h.copyStudioPage, publishOwnerShowcase: h.publishOwnerShowcase }))
vi.mock('@controller/lib/showcase-builder/studio', () => ({ startShowcaseStudio: async () => h.session }))
vi.mock('@controller/lib/showcase-builder/write-words', () => ({ writeWords: h.writeWords }))
vi.mock('@controller/lib/showcase-builder/trade-check', () => ({ checkTrade: h.checkTrade }))
vi.mock('@controller/lib/showcase-builder/pick', () => ({ firstDesign: h.firstDesign }))
vi.mock('@controller/lib/showcase-builder/design', () => ({ recipeOf: (s: any) => s?.direction?.design ?? null }))
vi.mock('@controller/lib/outreach/build/site-queue', () => ({ redraw: h.redraw }))
vi.mock('@controller/lib/site-studio/sessions', () => ({ getStudioSession: h.getStudioSession, getStudioSessionById: h.getStudioSessionById }))
vi.mock('@/lib/site/ai-status', () => ({ AI_UNAVAILABLE_MESSAGE: 'AI site generation isn’t available right now.', siteAiKnownDown: () => false }))
vi.mock('@/lib/site/studio', () => ({
  StudioAiDownError: class StudioAiDownError extends Error {},
  runStudioWithModel: (m: string, fn: () => unknown) => {
    h.models.push(m)
    return fn()
  },
}))

import { runLoop } from '@controller/lib/outreach/build/run'
import { wordsHash } from '@controller/lib/outreach/build/brief'

const BRIEF = { whatTheyDo: 'Wedding photography', audience: 'Couples', highlights: ['Drone shots'] }
const site = { id: SITE, ownerId: SYSTEM.id, status: 'draft', slug: 'lens', business: { name: 'Lens & Light' }, content: {} }
const running = (over: Record<string, unknown> = {}) => ({ state: 'running', runId: 'run-1', builds: 1, hash: wordsHash(BRIEF), startedAt: new Date().toISOString(), ...over })
const PAGE = { 'showcase:home': { order: ['a'], blocks: {} } }
const written = (over: Record<string, unknown> = {}) => ({ ok: true, site: { ...site, content: { words: { headline: 'Your day, kept' } } }, written: 12, ...over })

beforeEach(() => {
  vi.clearAllMocks()
  h.writes.length = 0
  h.events.length = 0
  h.models.length = 0
  delete process.env.OUTREACH_STUDIO_MODEL
  h.contact = { id: CONTACT, status: 'building', category: 'Photographer', showcase_site_id: SITE, extra: { brief: BRIEF, build: running() } }
  h.session = { id: 'sess-1', status: 'ready', spent_inr: 0, direction: { design: { id: 'glass-local', colours: 'mint' } }, pages: PAGE }
  h.getShowcaseById.mockResolvedValue(site)
  h.getStudioSession.mockImplementation(async () => h.session)
  h.getStudioSessionById.mockImplementation(async () => ({ ...h.session, spent_inr: 6.5 }))
  h.writeWords.mockResolvedValue(written())
  h.redraw.mockResolvedValue(false)
  h.qa.mockResolvedValue(null)
  h.publishOwnerShowcase.mockResolvedValue({ ok: true })
  h.recordShowcaseGeneration.mockResolvedValue(2)
  h.copyStudioPage.mockResolvedValue(true)
  h.reconcile.mockResolvedValue(null)
  h.factStats.mockResolvedValue(true)
})

describe('the words run', () => {
  it('writes the words of the design they saw in one call, from what they said, on the studio’s model', async () => {
    await runLoop(CONTACT, 'run-1')
    // The words, then the one check against the kind of business, both on the studio's model.
    expect(h.models).toEqual(['deep', 'deep'])
    expect(h.writeWords).toHaveBeenCalledTimes(1)
    expect(h.checkTrade).toHaveBeenCalledTimes(1)
    const [to, opts] = h.writeWords.mock.calls[0]
    expect(to).toMatchObject({ id: SITE })
    expect(opts.notes).toContain('Wedding photography')
    expect(opts.notes).toContain('Drone shots')
    expect(opts.fresh).toBeUndefined()
    expect(h.factStats).toHaveBeenCalledTimes(1)
    expect(h.events.map(e => e.kind)).toEqual(['build_finished'])
    expect(h.events[0].data).toMatchObject({ kind: 'first', spent_inr: 6.5 })
    expect(h.contact.extra.build).toMatchObject({ state: 'done', queued: false, builds: 1 })
    expect(h.contact.extra.build.builtAt).toBeTruthy()
    expect(h.recordShowcaseGeneration).not.toHaveBeenCalled()
  })

  it('keeps the design they saw, and draws it again only for what the site has once the words are in', async () => {
    await runLoop(CONTACT, 'run-1')
    expect(h.firstDesign).not.toHaveBeenCalled()
    expect(h.redraw).toHaveBeenCalledWith(SITE)
    expect(h.redraw.mock.invocationCallOrder[0]).toBeGreaterThan(h.writeWords.mock.invocationCallOrder[0])
  })

  it('a site whose design never landed gets its first design, then its words', async () => {
    h.session = { ...h.session, direction: null, pages: {} }
    h.firstDesign.mockResolvedValue({ ok: true, site, session: h.session })
    await runLoop(CONTACT, 'run-1')
    expect(h.firstDesign).toHaveBeenCalledWith(site, { wish: undefined })
    expect(h.firstDesign.mock.invocationCallOrder[0]).toBeLessThan(h.writeWords.mock.invocationCallOrder[0])
    h.firstDesign.mockResolvedValue({ ok: false, status: 500, error: 'no design' })
    h.contact.extra.build = running()
    await runLoop(CONTACT, 'run-1')
    expect(h.events.at(-1)).toMatchObject({ kind: 'build_failed', data: { error: 'no design' } })
  })

  it('checks the page without AI, records what it found and puts a fixed page on the site again', async () => {
    const fixed = { ...h.session, pages: { 'showcase:home': { order: ['a', 'b'], blocks: {} } } }
    h.qa.mockResolvedValue({ session: fixed, report: { found: 2, fixed: 1, left: ['a heading is long'] } })
    await runLoop(CONTACT, 'run-1')
    expect(h.events.map(e => e.kind)).toEqual(['build_qa', 'build_finished'])
    expect(h.events[0].data).toMatchObject({ found: 2, fixed: 1, left: ['a heading is long'] })
    expect(h.copyStudioPage).toHaveBeenCalledWith(site, fixed)
  })

  it('leaves the page alone when the checks fixed nothing', async () => {
    h.qa.mockResolvedValue({ session: h.session, report: { found: 1, fixed: 0, left: ['x'] } })
    await runLoop(CONTACT, 'run-1')
    expect(h.events.map(e => e.kind)).toEqual(['build_qa', 'build_finished'])
    expect(h.copyStudioPage).not.toHaveBeenCalled()
  })

  it('honours OUTREACH_STUDIO_MODEL', async () => {
    process.env.OUTREACH_STUDIO_MODEL = 'fast'
    await runLoop(CONTACT, 'run-1')
    expect(h.models).toEqual(['fast', 'fast'])
  })

  it('records words that did not come, and leaves the page alone', async () => {
    h.writeWords.mockResolvedValue({ ok: false, status: 502, error: 'No words came back. Try again in a little while.', code: 'no_words' })
    await runLoop(CONTACT, 'run-1')
    expect(h.redraw).not.toHaveBeenCalled()
    expect(h.events[0]).toMatchObject({ kind: 'build_failed', data: { error: 'No words came back. Try again in a little while.' } })
    expect(h.contact.extra.build).toMatchObject({ state: 'failed' })
    expect(h.contact.extra.build.builtAt).toBeUndefined()
  })

  it('at the limit of the site budget the page keeps its ready-made words and the run ends', async () => {
    h.writeWords.mockResolvedValue({ ok: false, status: 402, error: 'The AI for this site is used up. Every text can still be changed by hand, for free.', code: 'budget' })
    await runLoop(CONTACT, 'run-1')
    expect(h.events[0]).toMatchObject({ kind: 'build_failed', data: { error: expect.stringMatching(/used up/) } })
    expect(h.events[0].data.ai_down).toBeUndefined()
    expect(h.contact.extra.build).toMatchObject({ state: 'failed', builds: 1 })
  })

  it('never throws', async () => {
    h.writeWords.mockRejectedValue(new Error('Claude is unavailable'))
    await expect(runLoop(CONTACT, 'run-1')).resolves.toBeUndefined()
    expect(h.events[0]).toMatchObject({ kind: 'build_failed', data: { error: 'Claude is unavailable' } })
  })

  it('refunds a run that failed because the site AI is down', async () => {
    h.contact.extra.build = running({ queued: true })
    h.writeWords.mockResolvedValue({ ok: false, status: 503, error: 'AI site generation isn’t available right now. Try again in a little while.', code: 'ai_down' })
    await runLoop(CONTACT, 'run-1')
    expect(h.events[0]).toMatchObject({ kind: 'build_failed', data: { ai_down: true } })
    expect(h.contact.extra.build).toMatchObject({ state: 'failed', builds: 0, waitingOnAi: true, queued: false })
  })

  it('for another trade writes every text again but the ones the person asked for, and counts it', async () => {
    h.contact.extra.build = running({ builtAt: '2026-12-29T10:02:00.000Z', ownWords: ['cta'] })
    await runLoop(CONTACT, 'run-1')
    expect(h.writeWords.mock.calls[0][1]).toMatchObject({ fresh: true, keep: ['cta'] })
    expect(h.factStats).not.toHaveBeenCalled()
    expect(h.recordShowcaseGeneration).toHaveBeenCalledWith(SITE)
    expect(h.events[0].data).toMatchObject({ kind: 'follow_up' })
  })

  it('runs one queued run for a trade named meanwhile, then stops', async () => {
    h.contact.extra.build = running({ queued: true })
    const other = { ...BRIEF, whatTheyDo: 'Baby and family portraits' }
    h.writeWords.mockImplementationOnce(async () => ((h.contact.extra.brief = other), written()))
    await runLoop(CONTACT, 'run-1')
    expect(h.writeWords).toHaveBeenCalledTimes(2)
    expect(h.writeWords.mock.calls[1][1]).toMatchObject({ fresh: true })
    expect(h.events.map(e => e.kind)).toEqual(['build_finished', 'build_started', 'build_finished'])
    expect(h.contact.extra.build).toMatchObject({ state: 'done', builds: 2, queued: false, hash: wordsHash(other) })
  })

  it('a live site takes a page drawn again by publishing again; one not drawn again is left as it is', async () => {
    h.getShowcaseById.mockResolvedValue({ ...site, status: 'live' })
    h.writeWords.mockResolvedValue(written({ site: { ...site, status: 'live', content: {} } }))
    await runLoop(CONTACT, 'run-1')
    expect(h.publishOwnerShowcase).not.toHaveBeenCalled()
    h.redraw.mockResolvedValue(true)
    h.contact.extra.build = running()
    await runLoop(CONTACT, 'run-1')
    expect(h.publishOwnerShowcase).toHaveBeenCalledWith(SYSTEM.id, SITE)
  })

  it('reads everything again after the check corrected the brief', async () => {
    h.reconcile.mockResolvedValue({ audience: 'Couples planning a wedding' })
    await runLoop(CONTACT, 'run-1')
    expect(h.reconcile).toHaveBeenCalledWith(CONTACT, site)
    expect(h.updateSketch).toHaveBeenCalledTimes(1)
    expect(h.updateSketch.mock.invocationCallOrder[0]).toBeLessThan(h.writeWords.mock.invocationCallOrder[0])
  })

  it('stops when another run took over, and when the site was claimed', async () => {
    h.contact.extra.build = running({ runId: 'run-2' })
    await runLoop(CONTACT, 'run-1')
    expect(h.writes).toHaveLength(0)
    h.getShowcaseById.mockResolvedValue({ ...site, ownerId: 'someone-else' })
    h.contact.extra.build = running()
    await runLoop(CONTACT, 'run-1')
    expect(h.writeWords).toHaveBeenCalledTimes(1)
    expect(h.events.at(-1)).toMatchObject({ kind: 'build_failed', data: { error: 'the site was claimed' } })
  })
})
