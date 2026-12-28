// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// The background generation: the page the preview link showed keeps its look, and the design writes its words inside
// it (the site's free generation first, platform-funded; a follow-up queued meanwhile writes them again from the newer
// brief); another look only when they named one; a failure leaves the page alone and is recorded, never thrown.

const SYSTEM = { id: '99999999-9999-4999-8999-999999999999' }
const CONTACT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const SITE = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

const h = vi.hoisted(() => ({
  contact: null as any,
  writes: [] as any[],
  events: [] as { kind: string; data: any }[],
  session: null as any,
  models: [] as string[],
  budgets: [] as number[],
  getShowcaseById: vi.fn(),
  getStudioSession: vi.fn(),
  getStudioSessionById: vi.fn(),
  updateStudioSession: vi.fn(),
  claimBuild: vi.fn(),
  claimRebuild: vi.fn(),
  settleRebuild: vi.fn(),
  runWordsBuild: vi.fn(),
  runWordsRebuild: vi.fn(),
  applyTheme: vi.fn(),
  showcaseBrief: vi.fn(),
  copyStudioPage: vi.fn(),
  publishOwnerShowcase: vi.fn(),
  recordShowcaseGeneration: vi.fn(),
  qa: vi.fn(),
  reconcile: vi.fn(),
}))

vi.mock('@controller/lib/outreach/workflows/engine', () => ({
  emitWorkflowEvent: vi.fn(async () => ({ resumed: 0 })),
  emitSiteEvent: vi.fn(async () => ({ resumed: 0 })),
  findWaitingContactByPhone: vi.fn(async () => null),
  advanceRun: vi.fn(async () => null),
  runDueWorkflows: vi.fn(async () => ({ listStarted: 0, resumed: 0, timedOut: 0, failed: 0 })),
  startEventTriggeredRuns: vi.fn(async () => ({ workflows: 0, candidates: 0, started: 0, skipped: 0 })),
}))
vi.mock('@controller/lib/outreach/contacts', () => ({ getContact: async () => structuredClone(h.contact) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: async (_c: string, kind: string, o: { data?: unknown }) => void h.events.push({ kind, data: o?.data }) }))
vi.mock('@controller/lib/outreach/claim', () => ({ ensureOutreachSystemOwner: async () => SYSTEM, siteHolderId: async (c: any) => c?.owner_id ?? SYSTEM.id }))
vi.mock('@controller/lib/outreach/build/reconcile', () => ({ reconcileBrief: h.reconcile }))
vi.mock('@controller/lib/outreach/build/auto-publish', () => ({ publishWhenBuilt: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/build/state', async orig => ({
  ...(await orig<typeof import('@controller/lib/outreach/build/state')>()),
  withContact: async (_id: string, fn: (c: unknown, tx: unknown) => unknown) => fn(structuredClone(h.contact), {}),
  writeExtra: async (_tx: unknown, _id: string, patch: Record<string, unknown>) => {
    h.writes.push(patch)
    h.contact.extra = { ...h.contact.extra, ...patch }
  },
}))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: h.getShowcaseById, recordShowcaseGeneration: h.recordShowcaseGeneration, checkShowcaseSlug: vi.fn(), createShowcaseDraft: vi.fn() }))
vi.mock('@controller/lib/site-studio/themes', () => ({ applyTheme: h.applyTheme }))
vi.mock('@controller/lib/showcase-builder/words', () => ({ runWordsBuild: h.runWordsBuild, runWordsRebuild: h.runWordsRebuild }))
vi.mock('@controller/lib/showcase-builder/qa', () => ({ qaShowcasePage: h.qa }))
vi.mock('@controller/lib/showcase-builder/publish', () => ({ copyStudioPage: h.copyStudioPage, publishOwnerShowcase: h.publishOwnerShowcase }))
vi.mock('@controller/lib/showcase-builder/studio', () => ({ detailsAnswers: () => ({ storeName: 'Lens & Light' }), startShowcaseStudio: vi.fn() }))
vi.mock('@controller/lib/site-studio/funded', () => ({
  freeBudgetLeft: (s: { spent_inr: number }) => 150 - s.spent_inr,
  funded: (_id: string, budget: number, fn: () => unknown) => {
    h.budgets.push(budget)
    return fn()
  },
}))
vi.mock('@controller/lib/site-studio/sessions', () => ({
  claimBuild: h.claimBuild,
  claimRebuild: h.claimRebuild,
  settleRebuild: h.settleRebuild,
  getStudioSession: h.getStudioSession,
  getStudioSessionById: h.getStudioSessionById,
  updateStudioSession: h.updateStudioSession,
}))
vi.mock('@/lib/site/ai-status', () => ({ AI_UNAVAILABLE_MESSAGE: 'AI site generation isn’t available right now.', siteAiKnownDown: () => false }))
vi.mock('@/lib/site/studio', () => ({
  cleanAnswers: (a: Record<string, unknown>) => a,
  showcaseBrief: h.showcaseBrief,
  StudioAiDownError: class StudioAiDownError extends Error {},
  runStudioWithModel: (m: string, fn: () => unknown) => {
    h.models.push(m)
    return fn()
  },
}))

import { runLoop } from '@controller/lib/outreach/build/run'
import { briefHash } from '@controller/lib/outreach/build/brief'
import { directionOf } from '@controller/lib/outreach/build/sketch'

const BRIEF = { whatTheyDo: 'Wedding photography', audience: 'Couples' }
const site = { id: SITE, ownerId: SYSTEM.id, status: 'draft', slug: 'lens', business: { name: 'Lens & Light' }, content: {} }
const running = (over: Record<string, unknown> = {}) => ({ state: 'running', runId: 'run-1', builds: 1, hash: briefHash(BRIEF), startedAt: new Date().toISOString(), ...over })

beforeEach(() => {
  vi.clearAllMocks()
  h.writes.length = 0
  h.events.length = 0
  h.models.length = 0
  h.budgets.length = 0
  delete process.env.OUTREACH_STUDIO_MODEL
  h.contact = { id: CONTACT, status: 'building', showcase_site_id: SITE, extra: { brief: BRIEF, build: running() } }
  h.session = { id: 'sess-1', status: 'ready', generated_at: null, spent_inr: 0, answers: { sell: 'old' }, direction: directionOf('minimalist.sage'), pages: { 'showcase:home': { order: ['a'], blocks: {} } } }
  h.getShowcaseById.mockResolvedValue(site)
  h.getStudioSession.mockImplementation(async () => h.session)
  h.getStudioSessionById.mockImplementation(async () => ({ ...h.session, spent_inr: 42.5 }))
  h.updateStudioSession.mockImplementation(async (_id: string, patch: any) => (h.session = { ...h.session, ...patch }))
  h.showcaseBrief.mockResolvedValue({ storeName: 'Lens & Light', kind: 'showcase' })
  h.qa.mockResolvedValue(null)
  h.claimBuild.mockImplementation(async () => ({ ...h.session, status: 'building' }))
  h.claimRebuild.mockImplementation(async () => ({ ...h.session, status: 'building' }))
  h.settleRebuild.mockImplementation(async () => ({ ...h.session, status: 'ready' }))
  h.runWordsBuild.mockResolvedValue({ status: 'ready', pages: { 'showcase:home': { order: ['a'] } } })
  h.runWordsRebuild.mockResolvedValue({ changed: 4 })
  h.applyTheme.mockResolvedValue({ ok: true })
  h.publishOwnerShowcase.mockResolvedValue({ ok: true })
  h.recordShowcaseGeneration.mockResolvedValue(2)
  h.copyStudioPage.mockResolvedValue(true)
  h.reconcile.mockResolvedValue(null)
})

describe('the background generation', () => {
  it('writes the words of the page they saw as the site’s free generation, on the ecom studio’s model', async () => {
    await runLoop(CONTACT, 'run-1')
    expect(h.models).toEqual(['deep'])
    expect(h.updateStudioSession).toHaveBeenCalledWith('sess-1', {
      answers: expect.objectContaining({ sell: 'Wedding photography', audience: 'Couples', storeName: 'Lens & Light' }),
      brief: { storeName: 'Lens & Light', kind: 'showcase' },
    })
    expect(h.runWordsBuild).toHaveBeenCalledWith(expect.objectContaining({ status: 'building' }), site, { notes: undefined })
    expect(h.runWordsRebuild).not.toHaveBeenCalled()
    expect(h.events.map(e => e.kind)).toEqual(['build_finished'])
    expect(h.events[0].data).toMatchObject({ kind: 'first', spent_inr: 42.5 })
    expect(h.contact.extra.build).toMatchObject({ state: 'done', queued: false, builds: 1 })
    expect(h.contact.extra.build.builtAt).toBeTruthy()
  })

  it('keeps the look they saw: no new theme, direction, plan or order of sections', async () => {
    const before = structuredClone(h.session)
    await runLoop(CONTACT, 'run-1')
    expect(h.applyTheme).not.toHaveBeenCalled()
    for (const [, patch] of h.updateStudioSession.mock.calls) expect(Object.keys(patch).sort()).toEqual(['answers', 'brief'])
    expect(h.session.direction).toEqual(before.direction)
    expect(h.session.pages).toEqual(before.pages)
  })

  it('puts on another look only when they named one, before writing its words', async () => {
    h.contact.extra.brief = { ...BRIEF, style: 'bold and colourful' }
    h.contact.extra.build = running({ hash: briefHash(h.contact.extra.brief) })
    await runLoop(CONTACT, 'run-1')
    expect(h.applyTheme).toHaveBeenCalledTimes(1)
    expect(h.applyTheme.mock.calls[0][1]).not.toBe('minimalist.sage')
    expect(h.applyTheme.mock.calls[0][2]).toEqual({ replace: true })
    expect(h.applyTheme.mock.invocationCallOrder[0]).toBeLessThan(h.runWordsBuild.mock.invocationCallOrder[0])
  })

  it('a style that names no look keeps the one worn', async () => {
    h.contact.extra.brief = { ...BRIEF, style: 'something nice' }
    h.contact.extra.build = running({ hash: briefHash(h.contact.extra.brief) })
    await runLoop(CONTACT, 'run-1')
    expect(h.applyTheme).not.toHaveBeenCalled()
  })

  it('a studio whose sketch never landed gets the theme for its kind of business first', async () => {
    h.session = { ...h.session, direction: null, pages: {} }
    await runLoop(CONTACT, 'run-1')
    expect(h.applyTheme).toHaveBeenCalledWith(expect.objectContaining({ id: 'sess-1' }), expect.stringMatching(/^glass\./), { replace: true })
    expect(h.runWordsBuild).toHaveBeenCalledTimes(1)
  })

  it('gives the answers a design style for the kind of business', async () => {
    await runLoop(CONTACT, 'run-1')
    expect(h.updateStudioSession).toHaveBeenCalledWith('sess-1', expect.objectContaining({ answers: expect.objectContaining({ uiStyle: expect.any(String) }) }))
  })

  it('checks the built page without AI, records what it found and puts a fixed page on the site again', async () => {
    const fixed = { ...h.session, status: 'ready', pages: { 'showcase:home': { order: ['a', 'b'] } } }
    h.qa.mockResolvedValue({ session: fixed, report: { found: 2, fixed: 1, left: ['a heading is long'] } })
    await runLoop(CONTACT, 'run-1')
    expect(h.qa).toHaveBeenCalledTimes(1)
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
    expect(h.models).toEqual(['fast'])
  })

  it('records a failed generation and leaves the page alone', async () => {
    h.runWordsBuild.mockResolvedValue({ status: 'failed', error: 'The AI stopped before your page was finished.', pages: {} })
    await runLoop(CONTACT, 'run-1')
    expect(h.copyStudioPage).not.toHaveBeenCalled()
    expect(h.events[0]).toMatchObject({ kind: 'build_failed', data: { error: 'The AI stopped before your page was finished.' } })
    expect(h.contact.extra.build).toMatchObject({ state: 'failed' })
    expect(h.contact.extra.build.builtAt).toBeUndefined()
  })

  it('never throws, even when the AI is down before the build', async () => {
    h.showcaseBrief.mockRejectedValue(new Error('Claude is unavailable'))
    await expect(runLoop(CONTACT, 'run-1')).resolves.toBeUndefined()
    expect(h.events[0]).toMatchObject({ kind: 'build_failed', data: { error: 'Claude is unavailable' } })
  })

  it('refunds a run that failed because the site AI is down, and publishes nothing from it', async () => {
    h.contact.extra.build = running({ queued: true })
    h.showcaseBrief.mockRejectedValue(new Error('AI site generation isn’t available right now.'))
    await runLoop(CONTACT, 'run-1')
    expect(h.events[0]).toMatchObject({ kind: 'build_failed', data: { ai_down: true } })
    expect(h.contact.extra.build).toMatchObject({ state: 'failed', builds: 0, waitingOnAi: true, queued: false })
    expect(h.runWordsBuild).not.toHaveBeenCalled()
  })

  it('runs one queued follow-up as the words again from the newer brief, on the same page, then stops', async () => {
    h.contact.extra.build = running({ queued: true })
    h.runWordsBuild.mockImplementation(async () => {
      // The call added highlights while the first design ran.
      h.contact.extra.brief = { ...BRIEF, highlights: ['Drone shots'] }
      h.session = { ...h.session, generated_at: '2026-11-24T10:02:00Z' }
      return { status: 'ready', pages: { 'showcase:home': { order: ['a'] } } }
    })
    await runLoop(CONTACT, 'run-1')
    expect(h.runWordsBuild).toHaveBeenCalledTimes(1)
    expect(h.runWordsRebuild).toHaveBeenCalledTimes(1)
    const [claimed, budget, opts] = h.runWordsRebuild.mock.calls[0]
    expect(claimed.status).toBe('building')
    // Platform-funded within the free design's cap, never charged.
    expect(budget).toBe(150)
    expect(opts.notes).toContain('Drone shots')
    expect(h.applyTheme).not.toHaveBeenCalled()
    expect(h.settleRebuild).toHaveBeenCalledWith('sess-1')
    // A draft took the words already; nothing is published.
    expect(h.copyStudioPage).not.toHaveBeenCalled()
    expect(h.publishOwnerShowcase).not.toHaveBeenCalled()
    expect(h.recordShowcaseGeneration).toHaveBeenCalledWith(SITE)
    expect(h.events.map(e => e.kind)).toEqual(['build_finished', 'build_started', 'build_finished'])
    expect(h.contact.extra.build).toMatchObject({ state: 'done', builds: 2, queued: false, hash: briefHash({ ...BRIEF, highlights: ['Drone shots'] }) })
  })

  it("gives a later design what is left of the lead's free ₹150, and none once too little is", async () => {
    h.session = { ...h.session, generated_at: '2026-11-24T10:02:00Z', spent_inr: 120 }
    await runLoop(CONTACT, 'run-1')
    expect(h.runWordsRebuild.mock.calls[0][1]).toBe(30)
    expect(h.budgets[0]).toBe(25)
    h.session = { ...h.session, spent_inr: 135 }
    h.runWordsRebuild.mockClear()
    h.budgets.length = 0
    h.contact.extra.build = running()
    await runLoop(CONTACT, 'run-1')
    expect(h.runWordsRebuild).not.toHaveBeenCalled()
    expect(h.budgets).toEqual([])
    expect(h.events.at(-1)).toMatchObject({ kind: 'build_failed', data: { kind: 'follow_up', error: 'the free design budget is used up' } })
  })

  it('ends the wishes its design carried with it, and starts the waiting ones with the follow-up', async () => {
    const at = new Date().toISOString()
    h.contact.extra.build = running({ queued: true, wishes: [{ id: 'w1', asked: 'more photos', what: 'text', label: 'the texts on the page', at, runId: 'run-1' }, { id: 'w2', asked: 'bigger headline', what: 'text', label: 'the texts on the page', at }] })
    h.runWordsBuild.mockImplementation(async () => {
      h.contact.extra.brief = { ...BRIEF, changes: ['bigger headline'] }
      h.session = { ...h.session, generated_at: '2026-11-24T10:02:00Z' }
      return { status: 'ready', pages: { 'showcase:home': { order: ['a'] } } }
    })
    await runLoop(CONTACT, 'run-1')
    expect(h.events.filter(e => e.kind.startsWith('change_')).map(e => [e.kind, (e.data as { change_id: string }).change_id])).toEqual([
      ['change_applied', 'w1'],
      ['change_started', 'w2'],
      ['change_applied', 'w2'],
    ])
    expect(h.contact.extra.build.wishes).toBeUndefined()
  })

  it('publishes a follow-up on a live site again, and settles the studio when the words fail', async () => {
    h.session = { ...h.session, generated_at: '2026-11-24T10:02:00Z' }
    h.getShowcaseById.mockResolvedValue({ ...site, status: 'live' })
    await runLoop(CONTACT, 'run-1')
    expect(h.publishOwnerShowcase).toHaveBeenCalledWith(SYSTEM.id, SITE)
    h.runWordsRebuild.mockRejectedValue(new Error('no words came back'))
    h.contact.extra.build = running()
    await runLoop(CONTACT, 'run-1')
    expect(h.settleRebuild).toHaveBeenLastCalledWith('sess-1', 'no words came back')
    expect(h.events.at(-1)).toMatchObject({ kind: 'build_failed', data: { error: 'no words came back' } })
  })

  it('stops when another run took over, and when the site was claimed', async () => {
    h.contact.extra.build = running({ runId: 'run-2' })
    await runLoop(CONTACT, 'run-1')
    expect(h.writes).toHaveLength(0)
    h.getShowcaseById.mockResolvedValue({ ...site, ownerId: 'someone-else' })
    h.contact.extra.build = running()
    await runLoop(CONTACT, 'run-1')
    expect(h.runWordsBuild).toHaveBeenCalledTimes(1)
    expect(h.events.at(-1)).toMatchObject({ kind: 'build_failed', data: { error: 'the site was claimed' } })
  })
})
