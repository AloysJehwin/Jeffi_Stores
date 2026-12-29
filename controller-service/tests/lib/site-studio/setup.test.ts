import { describe, it, expect, vi, beforeEach } from 'vitest'

// A store's AI design left for its setup to build: paid for in Your site, promised free before that, or from abroad
// while online payment there is off; and one start at a time.

vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ unbuilt: vi.fn(), claim: vi.fn(), aiUp: vi.fn(), run: vi.fn(), draft: vi.fn(), pay: vi.fn(), studio: vi.fn(), intl: vi.fn(), region: vi.fn() }))
vi.mock('@controller/lib/site-studio/sessions', () => ({
  unbuiltStudioForTenant: m.unbuilt,
  getStudioSession: m.studio,
  claimBuild: m.claim,
  buildRunning: (s: { status: string }) => s.status === 'building',
}))
vi.mock('@controller/lib/site-studio/build', () => ({ runStudioBuild: m.run }))
vi.mock('@/lib/site/ai-status', () => ({ siteAiAvailable: m.aiUp }))
vi.mock('@/lib/tenant-registry', () => ({ getDraft: m.draft }))
vi.mock('@controller/lib/region/intl-billing', () => ({ platformPay: m.pay, intlBillingEnabled: m.intl }))
vi.mock('@controller/lib/region/draft-region', () => ({ ownerDraftRegion: m.region }))

import { installedBySetup, savedDesign, setupSiteAllowed, startSavedDesign } from '@controller/lib/site-studio/setup'

const session = (over: Record<string, unknown> = {}) =>
  ({ id: 's-1', owner_id: 'o-1', product: 'store', status: 'direction', direction: { id: 'd-1', name: 'Warm Studio' }, pages: {}, free_used_at: null, generated_at: null, spent_inr: 0, tweaks_today: 0, tweaks_day: null, ...over }) as any

beforeEach(() => {
  vi.clearAllMocks()
  m.aiUp.mockResolvedValue(true)
  m.claim.mockImplementation(async (id: string) => session({ id, status: 'building' }))
  m.run.mockResolvedValue(null)
  m.draft.mockResolvedValue({ data: { site: { mode: 'ai' } } })
  m.pay.mockResolvedValue('india')
  m.studio.mockResolvedValue(null)
  m.intl.mockResolvedValue(false)
  m.region.mockResolvedValue({ isIndia: true })
})

describe('savedDesign', () => {
  it('is the look the AI still has to build, never a ready-made theme', async () => {
    m.unbuilt.mockResolvedValue(session({ design_paid_at: '2026-12-25T10:00:00Z', design_kind: 'ai' }))
    expect(await savedDesign('t-1')).toMatchObject({ id: 's-1' })
    m.unbuilt.mockResolvedValue(session({ direction: { id: 'theme:minimalist.mono-ink', name: 'Minimalist' } }))
    expect(await savedDesign('t-1')).toBeNull()
    m.unbuilt.mockResolvedValue(null)
    expect(await savedDesign('t-1')).toBeNull()
  })

  it('only when paid for, promised free before payment moved into Your site, begun, or from abroad without online payment', async () => {
    m.unbuilt.mockResolvedValue(session())
    expect(await savedDesign('t-1')).toBeNull()
    m.unbuilt.mockResolvedValue(session({ design_paid_at: '2026-12-25T10:00:00Z', design_kind: 'theme' }))
    expect(await savedDesign('t-1')).toBeNull()
    m.unbuilt.mockResolvedValue(session({ free_promised_at: '2026-12-25T10:00:00Z' }))
    expect(await savedDesign('t-1')).toMatchObject({ id: 's-1' })
    m.unbuilt.mockResolvedValue(session({ free_used_at: '2026-12-25T10:00:00Z' }))
    expect(await savedDesign('t-1')).toMatchObject({ id: 's-1' })
    m.unbuilt.mockResolvedValue(session())
    m.pay.mockResolvedValue('ask')
    expect(await savedDesign('t-1')).toMatchObject({ id: 's-1' })
  })
})

describe('setupSiteAllowed', () => {
  it('anything when promised free, the AI paid for, or abroad without online payment; a paid theme only the default theme', async () => {
    expect(await setupSiteAllowed('o-1', 't-1')).toBeNull()
    m.studio.mockResolvedValue(session({ free_promised_at: '2026-12-25T10:00:00Z' }))
    expect(await setupSiteAllowed('o-1', 't-1')).toBe('any')
    m.studio.mockResolvedValue(session({ design_paid_at: '2026-12-25T10:00:00Z', design_kind: 'ai' }))
    expect(await setupSiteAllowed('o-1', 't-1')).toBe('any')
    m.studio.mockResolvedValue(session({ design_paid_at: '2026-12-25T10:00:00Z', design_kind: 'theme' }))
    expect(await setupSiteAllowed('o-1', 't-1')).toBe('theme')
    m.studio.mockResolvedValue(session())
    m.pay.mockResolvedValue('ask')
    expect(await setupSiteAllowed('o-1', 't-1')).toBe('any')
  })
})

describe('startSavedDesign', () => {
  it('leaves a ready-made theme alone, so a payment for the AI’s design is not used up by it', async () => {
    expect(await startSavedDesign(session({ direction: { id: 'theme:minimalist.mono-ink', name: 'Minimalist' }, pages: { 'store:home': {} } }))).toBe(false)
    expect(m.claim).not.toHaveBeenCalled()
  })

  it('claims it and builds in the background', async () => {
    expect(await startSavedDesign(session())).toBe(true)
    expect(m.claim).toHaveBeenCalledWith('s-1')
    expect(m.run).toHaveBeenCalledTimes(1)
  })

  it('starts nothing while it runs, while the AI is unreachable, or when another request has it', async () => {
    expect(await startSavedDesign(session({ status: 'building' }))).toBe(false)
    m.aiUp.mockResolvedValue(false)
    expect(await startSavedDesign(session())).toBe(false)
    expect(m.claim).not.toHaveBeenCalled()
    m.aiUp.mockResolvedValue(true)
    m.claim.mockResolvedValue(null)
    expect(await startSavedDesign(session())).toBe(false)
    expect(m.run).not.toHaveBeenCalled()
  })
})

describe('installedBySetup', () => {
  it('not for our standard design, a restored store, or a theme chosen over an unbuilt design', async () => {
    const paid = { design_paid_at: '2026-12-25T10:00:00Z', design_kind: 'ai' }
    expect(await installedBySetup(session(paid))).toBe(true)
    for (const data of [{ site: { mode: 'self' } }, { site: { skip: true } }, { site: { mode: 'ai' }, restore: { database: true } }, { site: { mode: 'ai' }, restorePreviousData: true }, { site: { mode: 'theme' } }]) {
      m.draft.mockResolvedValue({ data })
      expect(await installedBySetup(session(paid))).toBe(false)
    }
    expect(await installedBySetup(session({ pages: { 'store:home': {} } }))).toBe(true)
  })

  it('no choice on the draft is our standard design, unless one is paid for, promised or begun and in no store yet', async () => {
    const made = { pages: { 'store:home': {} } }
    for (const draft of [{ data: { site: {} } }, { data: {} }, null]) {
      m.draft.mockResolvedValue(draft)
      expect(await installedBySetup(session(made))).toBe(false)
      const owed = [{ design_paid_at: 'x', design_kind: 'ai' }, { free_promised_at: 'x' }, { free_used_at: 'x' }, { ...made, design_paid_at: 'x', design_kind: 'theme' }]
      for (const over of owed) expect(await installedBySetup(session(over))).toBe(true)
      expect(await installedBySetup(session({ ...made, free_used_at: 'x', installed_at: 'x' }))).toBe(false)
    }
  })

  it('not for an AI design nobody paid for, unless from abroad while online payment is off', async () => {
    expect(await installedBySetup(session())).toBe(false)
    expect(await installedBySetup(session({ design_paid_at: '2026-12-25T10:00:00Z', design_kind: 'theme' }))).toBe(false)
    expect(await installedBySetup(session({ free_promised_at: '2026-12-25T10:00:00Z' }))).toBe(true)
    m.region.mockResolvedValue({ isIndia: false })
    expect(await installedBySetup(session())).toBe(true)
    m.intl.mockResolvedValue(true)
    expect(await installedBySetup(session())).toBe(false)
  })
})
