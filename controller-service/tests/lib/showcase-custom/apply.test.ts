// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// A custom design onto the owner's site and the design before it back: the design leaving the site is kept as the
// owner left it (page, look, words); while another design shows, only the words it shares with every design not the
// custom one. The new design's pictures go onto the site with the first take-over only.

const m = vi.hoisted(() => ({
  site: null as Record<string, any> | null,
  session: null as Record<string, any> | null,
  copy: vi.fn(),
  update: vi.fn(),
  follow: vi.fn(),
  keepPrior: vi.fn(),
  move: vi.fn(),
}))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: async () => structuredClone(m.site), updateShowcase: m.update }))
vi.mock('@controller/lib/site-studio/sessions', () => ({ getStudioSession: async () => structuredClone(m.session), buildRunning: () => false }))
vi.mock('@controller/lib/showcase-builder/publish', () => ({ copyStudioPage: m.copy }))
vi.mock('@controller/lib/showcase-builder/studio', () => ({ startShowcaseStudio: vi.fn() }))
vi.mock('@controller/lib/showcase-builder/revisions', () => ({
  followStudio: m.follow,
  revisedSite: (site: any, rev: any) => ({ business: { ...site.business, ...rev.business }, content: rev.content && Object.keys(rev.content).length ? { ...site.content, ...rev.content } : site.content }),
}))
vi.mock('@controller/lib/showcase-custom/store', () => ({ keepPrior: m.keepPrior, move: m.move }))

import { applyDesign, keepShowing, priorOf, showsOwn } from '@controller/lib/showcase-custom/apply'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'

const doc = (...ids: string[]) => ({ schemaVersion: 1, blocks: Object.fromEntries(ids.map(id => [id, { id, type: 'code_section', v: 1, props: {} }])), order: ids }) as any
const PICTURES = [{ image: 'https://cdn.example.com/shop.jpg' }]
const SITE = { id: 's1', page: doc('o1', 'o2'), theme: { primary: '#111111' }, business: { name: 'Werkbank Café' }, content: { about: 'Since 1998', words: { headline: 'Old words' }, pictures: PICTURES } }
const SESSION = { id: 'st1', pages: { [SHOWCASE_PAGE_KEY]: doc('o1', 'o2') }, theme: { primary: '#111111' }, answers: {}, brief: { storeName: 'Werkbank Café' }, plan: { pages: [] }, direction: { id: 'old' } }
const NEW_PICTURES = [{ image: 'https://cdn.example.com/own.jpg' }, ...PICTURES]
const design = (o: Record<string, any> = {}) => ({
  id: 'd1', ownerId: 'u1', stage: 'ready', page: doc('n1', 'n2'), theme: { primary: '#222222' }, business: {}, studio: { direction: { id: 'new' } },
  content: { words: { headline: 'Made new' }, pictures: NEW_PICTURES }, prior: null, custom: {}, ...o,
}) as any
const PRIOR = { page: doc('o1', 'o2'), theme: { primary: '#111111' }, studio: { direction: { id: 'old' } }, content: { words: { headline: 'Old words' } } }
const RECIPE = { id: 'new', design: { id: 'custom:d1', colours: '' } }
const taken = (live: 'new' | 'old' | 'other', o: Record<string, any> = {}) => design({ stage: 'taken', prior: PRIOR, custom: { live }, ...o })
const sentContent = () => m.update.mock.calls.at(-1)?.[1].content
const copied = () => m.copy.mock.calls.at(-1)?.[1].pages[SHOWCASE_PAGE_KEY]

beforeEach(() => {
  vi.clearAllMocks()
  m.site = structuredClone(SITE)
  m.session = structuredClone(SESSION)
  m.copy.mockResolvedValue(true)
  m.update.mockImplementation(async (_id: string, next: object) => ({ ...m.site, ...next }))
  m.follow.mockResolvedValue(undefined)
  m.keepPrior.mockResolvedValue(true)
  m.move.mockResolvedValue({})
})

describe('the first take-over', () => {
  it('keeps the design it replaces with its words, and puts the new page, words and pictures on the site', async () => {
    expect(await applyDesign('u1', SITE as any, design(), 'new')).toMatchObject({ ok: true })
    expect(m.keepPrior).toHaveBeenCalledWith('d1', expect.objectContaining({ page: doc('o1', 'o2'), theme: { primary: '#111111' }, content: { words: { headline: 'Old words' } } }))
    expect(copied()).toEqual(doc('n1', 'n2'))
    expect(sentContent()).toMatchObject({ about: 'Since 1998', words: { headline: 'Made new' }, pictures: NEW_PICTURES })
    expect(m.move).not.toHaveBeenCalled()
    expect(m.follow).toHaveBeenCalledWith(expect.objectContaining({ id: 'st1' }), { page: doc('n1', 'n2'), theme: { primary: '#222222' }, studio: { direction: RECIPE } }, expect.anything())
  })

  it('keeps no words for a design that brings none', () => {
    expect(priorOf(SESSION as any, SITE as any, { content: null }).content).toBeNull()
    expect(priorOf(SESSION as any, { ...SITE, content: {} } as any, { content: { words: {} } }).content).toEqual({ words: {} })
  })
})

describe('back to the old design and to the new one again', () => {
  it('keeps the new design as the owner left it, and brings the old page and its words back, the pictures as they are', async () => {
    m.session = { ...SESSION, pages: { [SHOWCASE_PAGE_KEY]: doc('n2', 'n1', 'n3') }, theme: { primary: '#333333' } }
    m.site = { ...SITE, page: doc('n2', 'n1', 'n3'), content: { ...SITE.content, words: { headline: 'Made new, by hand' }, pictures: [{ image: 'https://cdn.example.com/later.jpg' }] } }
    expect(await applyDesign('u1', m.site as any, taken('new'), 'old')).toMatchObject({ ok: true })
    expect(m.move).toHaveBeenCalledWith('d1', { from: ['taken'], by: 'any', set: { page: doc('n2', 'n1', 'n3'), theme: { primary: '#333333' }, content: { words: { headline: 'Made new, by hand' }, pictures: NEW_PICTURES } } })
    expect(copied()).toEqual(doc('o1', 'o2'))
    expect(sentContent()).toEqual({ about: 'Since 1998', words: { headline: 'Old words' }, pictures: [{ image: 'https://cdn.example.com/later.jpg' }] })
  })

  it('keeps the old design as the owner left it, and brings the new one back with its own words, the pictures as they are', async () => {
    m.session = { ...SESSION, pages: { [SHOWCASE_PAGE_KEY]: doc('o1') } }
    m.site = { ...SITE, content: { ...SITE.content, words: { headline: 'Old words, changed' } } }
    expect(await applyDesign('u1', m.site as any, taken('old'), 'new')).toMatchObject({ ok: true })
    expect(m.move).toHaveBeenCalledWith('d1', { from: ['taken'], by: 'any', set: { prior: { ...PRIOR, page: doc('o1'), content: { words: { headline: 'Old words, changed' } } } } })
    expect(m.keepPrior).not.toHaveBeenCalled()
    expect(copied()).toEqual(doc('n1', 'n2'))
    expect(sentContent()).toEqual({ about: 'Since 1998', words: { headline: 'Made new' }, pictures: PICTURES })
  })

  it('keeps nothing while the custom design’s words may still be on the site, and only the words while another design shows', async () => {
    m.session = { ...SESSION, pages: { [SHOWCASE_PAGE_KEY]: doc('r1', 'r2') } }
    m.site = { ...SITE, content: { ...SITE.content, words: { headline: 'Words of another design' } } }
    expect(await applyDesign('u1', m.site as any, taken('new'), 'old')).toMatchObject({ ok: true })
    expect(m.move).not.toHaveBeenCalled()
    expect(sentContent()).toMatchObject({ words: { headline: 'Old words' } })
    for (const live of ['old', 'other'] as const) {
      m.move.mockClear()
      expect(await applyDesign('u1', m.site as any, taken(live), 'new')).toMatchObject({ ok: true })
      expect(m.move).toHaveBeenCalledWith('d1', { from: ['taken'], by: 'any', set: { prior: { ...PRIOR, content: { words: { headline: 'Words of another design' } } } } })
      expect(sentContent()).toMatchObject({ words: { headline: 'Made new' } })
    }
  })

  it('goes by the recipe the studio wears, and leaves the words on the site once the custom design left it', async () => {
    const own = { direction: RECIPE }
    expect(showsOwn(design(), own as any, doc('x1'))).toBe(true)
    expect(showsOwn(design(), { direction: { id: 'warm', design: { id: 'warm' } } } as any, doc('n1'))).toBe(false)
    expect(showsOwn(design(), { direction: { id: 'old' } } as any, doc('n1'))).toBe(true)
    m.session = { ...SESSION, pages: { [SHOWCASE_PAGE_KEY]: doc('o1', 'o2') }, direction: PRIOR.studio.direction }
    m.site = { ...SITE, content: { ...SITE.content, words: { headline: 'Old words, changed since' } } }
    expect(await applyDesign('u1', m.site as any, taken('old'), 'old')).toMatchObject({ ok: true })
    expect(m.update).not.toHaveBeenCalled()
    expect(m.move).not.toHaveBeenCalled()
  })

  it('refuses without an old page, and changes nothing when the page cannot be put on the site', async () => {
    expect(await applyDesign('u1', SITE as any, design({ stage: 'taken', custom: { live: 'new' } }), 'old')).toEqual({ ok: false, status: 409, code: 'no_old' })
    m.copy.mockResolvedValueOnce(false)
    expect(await applyDesign('u1', SITE as any, taken('new'), 'old')).toEqual({ ok: false, status: 422, code: 'apply_failed' })
    expect(m.move).not.toHaveBeenCalled()
    expect(m.update).not.toHaveBeenCalled()
  })
})

describe('keepShowing', () => {
  it('only for a design on the site: taken, or changing after it was taken', async () => {
    await keepShowing(design(), SITE as any, SESSION as any)
    await keepShowing(design({ stage: 'changing', custom: { changes: { from: 'ready' } } }), SITE as any, SESSION as any)
    expect(m.move).not.toHaveBeenCalled()
    m.session = { ...SESSION, pages: { [SHOWCASE_PAGE_KEY]: doc('n1') } }
    await keepShowing(design({ stage: 'changing', prior: PRIOR, custom: { changes: { from: 'taken' } } }), SITE as any)
    expect(m.move).toHaveBeenCalledWith('d1', { from: ['changing'], by: 'any', set: expect.objectContaining({ page: doc('n1') }) })
  })
})
