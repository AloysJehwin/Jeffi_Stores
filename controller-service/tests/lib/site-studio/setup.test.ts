import { describe, it, expect, vi, beforeEach } from 'vitest'

// A store's free AI design, built by its setup once the plan is paid: which sessions count, and one start at a time.

vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ unbuilt: vi.fn(), claim: vi.fn(), aiUp: vi.fn(), run: vi.fn(), draft: vi.fn() }))
vi.mock('@controller/lib/site-studio/sessions', () => ({
  unbuiltStudioForTenant: m.unbuilt,
  claimBuild: m.claim,
  buildRunning: (s: { status: string }) => s.status === 'building',
}))
vi.mock('@controller/lib/site-studio/build', () => ({ runStudioBuild: m.run }))
vi.mock('@/lib/site/ai-status', () => ({ siteAiAvailable: m.aiUp }))
vi.mock('@/lib/tenant-registry', () => ({ getDraft: m.draft }))

import { installedBySetup, savedDesign, startSavedDesign } from '@controller/lib/site-studio/setup'

const session = (over: Record<string, unknown> = {}) =>
  ({ id: 's-1', owner_id: 'o-1', product: 'store', status: 'direction', direction: { id: 'd-1', name: 'Warm Studio' }, pages: {}, free_used_at: null, generated_at: null, spent_inr: 0, tweaks_today: 0, tweaks_day: null, ...over }) as any

beforeEach(() => {
  vi.clearAllMocks()
  m.aiUp.mockResolvedValue(true)
  m.claim.mockImplementation(async (id: string) => session({ id, status: 'building' }))
  m.run.mockResolvedValue(null)
  m.draft.mockResolvedValue({ data: { site: { mode: 'ai' } } })
})

describe('savedDesign', () => {
  it('is the look the AI still has to build, never a ready-made theme', async () => {
    m.unbuilt.mockResolvedValue(session())
    expect(await savedDesign('t-1')).toMatchObject({ id: 's-1' })
    m.unbuilt.mockResolvedValue(session({ direction: { id: 'theme:minimalist.mono-ink', name: 'Minimalist' } }))
    expect(await savedDesign('t-1')).toBeNull()
    m.unbuilt.mockResolvedValue(null)
    expect(await savedDesign('t-1')).toBeNull()
  })
})

describe('startSavedDesign', () => {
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
  it('not for an owner designing it themselves, a restored store, or a theme chosen over an unbuilt design', async () => {
    expect(await installedBySetup(session())).toBe(true)
    for (const data of [{ site: { mode: 'self' } }, { site: { mode: 'ai' }, restore: { database: true } }, { site: { mode: 'theme' } }]) {
      m.draft.mockResolvedValue({ data })
      expect(await installedBySetup(session())).toBe(false)
    }
    expect(await installedBySetup(session({ pages: { 'store:home': {} } }))).toBe(true)
  })
})
