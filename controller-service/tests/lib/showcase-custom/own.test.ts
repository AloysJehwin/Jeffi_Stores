// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// A paid custom design is never lost, with the switch off too: taken over, then a ready-made design from the design list,
// then "Your own design" again, it is back as the owner left it, words changed in between included, and the ready-made
// design keeps its own. The design list is a stand-in for showcase-builder/design.ts wearDesign making the agreed call.

const KEY = 'showcase:home'
const m = vi.hoisted(() => {
  const m: { site: any; session: any; rows: any[]; fail: boolean; find: (id: string) => any } = { site: null, session: null, rows: [], fail: false, find: id => m.rows.find(r => r.id === id) }
  return m
})
vi.mock('@/lib/showcase/store', () => ({
  getShowcaseById: async () => structuredClone(m.site),
  updateShowcase: async (_id: string, patch: object) => (Object.assign(m.site, structuredClone(patch)), structuredClone(m.site)),
}))
vi.mock('@controller/lib/site-studio/sessions', () => ({ getStudioSession: async () => structuredClone(m.session), buildRunning: () => false }))
vi.mock('@controller/lib/showcase-builder/publish', () => ({
  copyStudioPage: async (_site: unknown, next: any) => (Object.assign(m.site, { page: structuredClone(next.pages['showcase:home']), theme: structuredClone(next.theme) }), true),
}))
vi.mock('@controller/lib/showcase-builder/studio', () => ({ startShowcaseStudio: vi.fn() }))
vi.mock('@controller/lib/showcase-builder/revisions', () => ({
  // As followStudio: the page, and the direction carrying the look.
  followStudio: async (_s: unknown, rev: any) => {
    const s = rev.studio
    m.session = { ...m.session, pages: { ...m.session.pages, 'showcase:home': rev.page }, theme: s?.direction ? null : (rev.theme ?? null), ...(s ? { answers: s.answers, brief: s.brief, plan: s.plan, direction: s.direction } : {}) }
  },
  revisedSite: (site: any, rev: any) => ({ business: { ...site.business, ...rev.business }, content: rev.content ? { ...site.content, ...rev.content } : site.content }),
}))
vi.mock('@controller/lib/showcase-custom/store', () => ({
  getCustom: async (id: string) => {
    if (m.fail) throw new Error('the database is away')
    return structuredClone(m.find(id) ?? null)
  },
  takenCustoms: async (siteId: string) => m.rows.filter((r: any) => r.siteId === siteId && r.stage === 'taken').reverse().map((r: any) => structuredClone(r)),
  keepPrior: async (id: string, prior: object) => {
    const r = m.find(id)
    if (!r || r.prior) return false
    r.prior = structuredClone(prior)
    return true
  },
  move: async (id: string, mv: any) => {
    const r = m.find(id)
    if (!r || !mv.from.includes(r.stage)) return null
    if (mv.to) r.stage = mv.to
    const { custom, ...fields } = mv.set ?? {}
    if (custom) r.custom = { ...r.custom, ...structuredClone(custom) }
    for (const [k, v] of Object.entries(fields)) if (v !== undefined) r[k] = structuredClone(v)
    return structuredClone(r)
  },
}))

import { applyDesign } from '@controller/lib/showcase-custom/apply'
import { ownDesigns, ownDesignWorn } from '@controller/lib/showcase-custom/own'
import { move } from '@controller/lib/showcase-custom/store'

const doc = (...ids: string[]) => ({ schemaVersion: 1, blocks: Object.fromEntries(ids.map(id => [id, { id, type: 'code_section', v: 1, props: {} }])), order: ids }) as any
const recipe = (id: string) => ({ id, colours: '' })
const OWN_LOOK = { primary: '#5b3a29' }
const READY: Record<string, { page: any; theme: any; direction: any }> = {
  calm: { page: doc('a1', 'a2'), theme: { primary: '#101010' }, direction: { name: 'Calm', theme: { primary: '#101010' } } },
  bold: { page: doc('b1', 'b2'), theme: { primary: '#303030' }, direction: { name: 'Bold', theme: { primary: '#303030' } } },
}
const PICTURES = [{ image: 'https://cdn.example.com/oven.jpg' }]
const EDITED = doc('c2', 'c1', 'c3')

/** The design list (wearDesign): draw, save the studio, copy the page of a site not live yet, then the agreed call. */
async function wear(id: string) {
  const site = structuredClone(m.site)
  const before = structuredClone(m.session)
  const drawn = id.startsWith('custom:') ? drawCustom(id.slice('custom:'.length)) : READY[id]
  m.session = { ...before, status: 'ready', pages: { ...before.pages, [KEY]: drawn.page }, theme: drawn.theme, direction: { ...drawn.direction, design: recipe(id) } }
  Object.assign(m.site, { page: structuredClone(drawn.page), theme: structuredClone(drawn.theme) })
  const kept = await ownDesignWorn(site, before, structuredClone(m.session)).catch(() => null)
  return kept ?? site
}
/** As drawCustom reads it: the row's page and look, in its own direction. */
function drawCustom(id: string) {
  const r = structuredClone(m.find(id))
  return { page: r.page, theme: r.theme, direction: { ...r.studio.direction, theme: r.theme } }
}
const shown = () => ({ page: m.session.pages[KEY], recipe: m.session.direction?.design?.id, sitePage: m.site.page, look: m.site.theme, words: m.site.content.words, pictures: m.site.content.pictures })

beforeEach(() => {
  delete process.env.SHOWCASE_CUSTOM_DESIGN
  m.fail = false
  m.site = { id: 's1', page: READY.calm.page, theme: READY.calm.theme, business: { name: 'Kornblume Bäckerei' }, content: { about: 'Bread since 1984', words: { headline: 'Fresh every morning' }, pictures: PICTURES } }
  m.session = { id: 'st1', status: 'ready', pages: { [KEY]: READY.calm.page }, theme: READY.calm.theme, answers: {}, brief: { storeName: 'Kornblume Bäckerei' }, plan: { pages: [] }, direction: { ...READY.calm.direction, design: recipe('calm') } }
  m.rows = [{
    id: 'd1', siteId: 's1', ownerId: 'u1', stage: 'ready', page: doc('c1', 'c2'), theme: OWN_LOOK, business: {}, prior: null, custom: {},
    content: { words: { headline: 'Baked by hand' }, pictures: PICTURES }, studio: { answers: {}, direction: { name: 'Your look', theme: OWN_LOOK } },
    createdAt: '2026-12-29T09:00:00Z', readyAt: '2026-12-29T09:20:00Z',
  }]
})

/** As takeNewDesign: onto the site, then taken. */
async function takeOver() {
  const d = structuredClone(m.rows[0])
  expect(await applyDesign('u1', structuredClone(m.site), d, 'new')).toMatchObject({ ok: true })
  await move(d.id, { from: [d.stage], to: 'taken', by: 'free', set: { custom: { live: 'new' } } })
}

describe('Your own design', () => {
  it('comes back from a ready-made design as the owner left it, words changed in between included', async () => {
    await takeOver()
    expect(shown()).toMatchObject({ recipe: 'custom:d1', words: { headline: 'Baked by hand' }, look: OWN_LOOK })
    m.site.content.words = { headline: 'Baked by hand, since dawn' }
    m.session.pages[KEY] = EDITED
    m.site.page = EDITED
    const before = shown()

    await wear('bold')
    expect(shown()).toMatchObject({ page: READY.bold.page, recipe: 'bold', look: READY.bold.theme, words: { headline: 'Fresh every morning' } })
    expect(m.rows[0]).toMatchObject({ page: EDITED, theme: OWN_LOOK, content: { words: { headline: 'Baked by hand, since dawn' } }, custom: { live: 'other' } })
    m.site.content.words = { headline: 'Fresh every morning, and on Sundays' }

    await wear('custom:d1')
    expect(shown()).toEqual(before)
    expect(m.rows[0].custom.live).toBe('new')

    await wear('bold')
    expect(shown().words).toEqual({ headline: 'Fresh every morning, and on Sundays' })
    expect(await ownDesigns('s1')).toEqual([{ id: 'custom:d1', at: '2026-12-29T09:20:00Z' }])
  })

  it('goes back to the design it replaced from a ready-made one, and is worn again with its words', async () => {
    await takeOver()
    await wear('bold')
    expect(m.rows[0].custom.live).toBe('other')
    m.site.content.words = { headline: 'Fresh every morning, edited on Bold' }
    expect(await applyDesign('u1', structuredClone(m.site), structuredClone(m.rows[0]), 'old')).toMatchObject({ ok: true })
    expect(shown()).toMatchObject({ page: READY.calm.page, recipe: 'calm', words: { headline: 'Fresh every morning, edited on Bold' } })
    await move('d1', { from: ['taken'], by: 'free', set: { custom: { live: 'old' } } })
    await wear('custom:d1')
    expect(shown()).toMatchObject({ page: doc('c1', 'c2'), recipe: 'custom:d1', words: { headline: 'Baked by hand' } })
    expect(m.rows[0].prior.content.words).toEqual({ headline: 'Fresh every morning, edited on Bold' })
  })

  it('changes nothing for the same design, another site’s design, or when it cannot read the design', async () => {
    await takeOver()
    const row = structuredClone(m.rows[0])
    expect(await ownDesignWorn(m.site, m.session, m.session)).toBeNull()
    m.rows[0].siteId = 's2'
    await wear('bold')
    m.rows[0].siteId = 's1'
    expect(m.rows[0]).toEqual(row)
    m.fail = true
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await ownDesignWorn(m.site, { ...m.session, direction: { design: recipe('custom:d1') } }, m.session)).toBeNull()
    expect(warn).toHaveBeenCalledWith('[showcase-custom] design change not kept:', 'the database is away')
    warn.mockRestore()
    expect(await ownDesigns('s2')).toEqual([])
  })
})
