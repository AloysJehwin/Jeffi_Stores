import { describe, it, expect, vi, beforeEach } from 'vitest'

// Applying a ready-made theme over what the studio already holds: the same theme again is kept as it is (the payment's
// confirmation applies the one it bought, then the browser asks for it too); another one asks before it replaces a site.

vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ save: vi.fn() }))
vi.mock('@controller/lib/site-studio/sessions', () => ({
  updateStudioSession: m.save,
  getStudioSession: vi.fn(),
  startStudioSession: vi.fn(),
  buildRunning: (s: { status: string }) => s.status === 'building',
}))
vi.mock('@controller/lib/site-studio/context', () => ({ studioStoreContext: vi.fn(), studioStoreAnswers: vi.fn() }))
vi.mock('@controller/lib/showcase-builder/site', () => ({ ownedShowcase: vi.fn(), sessionShowcase: vi.fn() }))
vi.mock('@controller/lib/showcase-builder/publish', () => ({ copyStudioPage: vi.fn() }))
vi.mock('@controller/lib/showcase-builder/studio', () => ({ detailsAnswers: vi.fn(), startShowcaseStudio: vi.fn() }))
vi.mock('@controller/lib/provisioning/seed-catalog', () => ({ SEED_CATALOGS: {} }))

import { applyTheme } from '@controller/lib/site-studio/themes'
import { THEME_PALETTES, THEME_STYLES, parseThemeId, themeDirection, themeIdOf } from '@/lib/site/themes/catalog'

const [first, second] = THEME_PALETTES[THEME_STYLES[0]].map(p => themeIdOf(THEME_STYLES[0], p.id))
const worn = (id: string, over: Record<string, unknown> = {}) => {
  const t = parseThemeId(id)!
  return { id: 's-1', product: 'store', status: 'ready', direction: themeDirection(t.style, t.palette), pages: { 'store:home': {} }, ...over } as any
}

beforeEach(() => vi.clearAllMocks())

describe('applyTheme over a site', () => {
  it('keeps the theme that is already there', async () => {
    const session = worn(first)
    expect(await applyTheme(session, first)).toEqual({ ok: true, session })
    expect(m.save).not.toHaveBeenCalled()
  })

  it('asks before another theme, or a theme over an AI design, replaces it', async () => {
    expect(await applyTheme(worn(first), second)).toMatchObject({ ok: false, status: 409, code: 'has_site' })
    expect(await applyTheme(worn(first, { direction: { id: 'd-1', name: 'Warm Studio' } }), first)).toMatchObject({ ok: false, code: 'has_site' })
    expect(await applyTheme(worn(first), 'nope')).toMatchObject({ ok: false, status: 400 })
    expect(m.save).not.toHaveBeenCalled()
  })
})
