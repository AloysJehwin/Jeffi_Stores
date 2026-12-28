// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// The words pass of an outreach Showcase: the sketch's sections keep their look, order and ids; only the words a visitor
// reads change, through the console's own word edit; a section whose new words don't compile keeps its old ones.

const m = vi.hoisted(() => ({
  rewordPage: vi.fn(),
  compileSection: vi.fn(),
  saveStudioPage: vi.fn(),
  finishBuild: vi.fn(),
  copyStudioPage: vi.fn(),
  addStarterContent: vi.fn(),
  recordShowcaseGeneration: vi.fn(),
  getShowcaseById: vi.fn(),
  contentSection: vi.fn(),
  applyContentWords: vi.fn(),
  budgets: [] as number[],
}))

vi.mock('@/lib/site/studio', () => ({
  rewordPage: m.rewordPage,
  wordy: (s: string) => /\p{L}/u.test(s) && s.trim().length >= 2,
  StudioAiDownError: class StudioAiDownError extends Error {},
  StudioBudgetError: class StudioBudgetError extends Error {},
}))
vi.mock('@/lib/site/code/compile', () => ({ compileSection: m.compileSection }))
vi.mock('@/lib/showcase/store', () => ({ claimFreeShowcaseGeneration: vi.fn(async () => true), recordShowcaseGeneration: m.recordShowcaseGeneration, getShowcaseById: m.getShowcaseById }))
vi.mock('@controller/lib/site-studio/build', () => ({ studioCtx: (s: { brief?: unknown }) => ({ brief: s.brief ?? {} }) }))
vi.mock('@controller/lib/site-studio/funded', () => ({
  freeBudgetLeft: () => 120,
  funded: (_id: string, budget: number, fn: () => unknown) => {
    m.budgets.push(budget)
    return fn()
  },
}))
vi.mock('@controller/lib/site-studio/sessions', () => ({ finishBuild: m.finishBuild, saveStudioPage: m.saveStudioPage }))
vi.mock('@controller/lib/showcase-builder/publish', () => ({ copyStudioPage: m.copyStudioPage }))
vi.mock('@controller/lib/showcase-builder/starter', () => ({ addStarterContent: m.addStarterContent }))
vi.mock('@controller/lib/showcase-builder/content-words', () => ({ CONTENT_SECTION: 'site-details', contentSection: m.contentSection, applyContentWords: m.applyContentWords }))

import { SHOWCASE_TEMPLATES } from '@/lib/site/themes/templates/index'
import { codeLiterals } from '@/lib/site/code/literals'
import { rewordDoc, runWordsBuild, runWordsRebuild, wordSections } from '@controller/lib/showcase-builder/words'

const sections = (SHOWCASE_TEMPLATES.glass as { pages: Record<string, { sections: { label: string; source: string }[] }> }).pages['showcase:home'].sections
const page = () => ({
  order: sections.map((_, i) => `b${i}`),
  blocks: Object.fromEntries(sections.map((s, i) => [`b${i}`, { id: `b${i}`, type: 'code_section', props: { label: s.label, source: s.source } }])),
})
const site = { id: 'site-1', status: 'draft', ownerId: 'o', content: {} }
const session = (over: Record<string, unknown> = {}) => ({ id: 'sess-1', site_id: 'site-1', spent_inr: 0, brief: { storeName: 'Lens & Light' }, pages: { 'showcase:home': page() }, ...over })
const story = () => wordSections(page() as never).find(s => s.label === 'Our story')!

beforeEach(() => {
  vi.clearAllMocks()
  m.budgets.length = 0
  m.compileSection.mockImplementation(async (source: string) => ({ ok: true, section: { from: source.length } }))
  m.finishBuild.mockImplementation(async (_id: string, ok: boolean, error?: string) => ({ id: 'sess-1', status: ok ? 'ready' : 'failed', error }))
  m.addStarterContent.mockResolvedValue({ services: 2, faqs: 3, pictures: 0 })
  m.copyStudioPage.mockResolvedValue(true)
  m.recordShowcaseGeneration.mockResolvedValue(1)
  m.getShowcaseById.mockResolvedValue(site)
  m.contentSection.mockReturnValue(null)
  m.applyContentWords.mockResolvedValue(0)
})

describe('the words a page shows', () => {
  it('are the visible words and picture descriptions, never links, pictures or stray symbols', () => {
    const all = wordSections(page() as never).flatMap(s => s.words.map(w => w.value))
    expect(all).toEqual(expect.arrayContaining(['Our story', 'Say hello', 'Opening hours', 'Our work']))
    expect(all.some(v => v.startsWith('#') || v === '/' || v === '©')).toBe(false)
  })

  it('know the value the page puts beside them', () => {
    expect(story().words.find(w => w.value === 'Hello from')).toMatchObject({ after: 'b.name' })
  })
})

describe('new words on the page', () => {
  it('change only the words, in place: same sections, order and ids', async () => {
    const doc = page()
    const s = story()
    const hello = s.words.find(w => w.value === 'Hello from')!
    const say = s.words.find(w => w.value === 'Say hello')!
    const r = await rewordDoc(doc as never, { [s.id]: { [hello.id]: 'Meet the team at', [say.id]: 'Book a shoot' } })
    expect(r.changed).toBe(1)
    expect(r.doc.order).toEqual(doc.order)
    const source = String(r.doc.blocks[s.id].props.source)
    expect(codeLiterals(source).map(l => l.value)).toEqual(codeLiterals(String(doc.blocks[s.id].props.source)).map(l => (l.value === 'Hello from' ? 'Meet the team at' : l.value === 'Say hello' ? 'Book a shoot' : l.value)))
    expect(source.replace('Meet the team at', 'Hello from').replace('Book a shoot', 'Say hello')).toBe(doc.blocks[s.id].props.source)
    expect(r.doc.blocks[s.id].props.compiled).toEqual({ from: source.length })
    for (const id of doc.order.filter(id => id !== s.id)) expect(r.doc.blocks[id]).toBe(doc.blocks[id])
  })

  it('leave a section whose new words do not compile as it was', async () => {
    m.compileSection.mockResolvedValue({ ok: false, issues: [{ message: 'broken' }] })
    const doc = page()
    const s = story()
    const r = await rewordDoc(doc as never, { [s.id]: { [s.words[0].id]: 'Who we are' } })
    expect(r.changed).toBe(0)
    expect(r.doc.blocks[s.id]).toBe(doc.blocks[s.id])
  })
})

describe('the free generation as a words pass', () => {
  it('writes the words, saves the page and puts it on the draft, with starter lists that keep the sketch’s pictures', async () => {
    const s = story()
    m.rewordPage.mockResolvedValue({ [s.id]: { [s.words[0].id]: 'Who we are' } })
    const done = await runWordsBuild(session() as never, site as never, { notes: 'The owner asked for: drone shots.' })
    expect(m.rewordPage).toHaveBeenCalledWith({ storeName: 'Lens & Light' }, expect.any(Array), { notes: 'The owner asked for: drone shots.' })
    expect(m.budgets).toEqual([120])
    expect(m.addStarterContent).toHaveBeenCalledWith(site, { storeName: 'Lens & Light' }, { keepPictures: true })
    const saved = m.saveStudioPage.mock.calls[0][2]
    expect(saved.order).toEqual(page().order)
    expect(m.copyStudioPage).toHaveBeenCalledWith(site, expect.objectContaining({ pages: { 'showcase:home': saved } }))
    expect(m.recordShowcaseGeneration).toHaveBeenCalledWith('site-1', { free: true })
    expect(m.finishBuild).toHaveBeenCalledWith('sess-1', true)
    expect(done?.status).toBe('ready')
  })

  it('fails without touching the page when no words were written', async () => {
    m.rewordPage.mockResolvedValue({})
    const done = await runWordsBuild(session() as never, site as never)
    expect(m.saveStudioPage).not.toHaveBeenCalled()
    expect(m.copyStudioPage).not.toHaveBeenCalled()
    expect(m.finishBuild).toHaveBeenCalledWith('sess-1', false, expect.stringContaining('still free'))
    expect(done?.status).toBe('failed')
  })

  it('fails when the AI gave nothing back, and a page with nothing to word fails as not there', async () => {
    m.rewordPage.mockRejectedValue(new Error('no words came back'))
    expect((await runWordsBuild(session() as never, site as never))?.status).toBe('failed')
    await runWordsBuild(session({ pages: {} }) as never, site as never)
    expect(m.finishBuild).toHaveBeenLastCalledWith('sess-1', false, 'Your page is not there yet.')
  })

  it('a later run writes the words again on its own budget, and a live site is not copied as a draft', async () => {
    const s = story()
    m.rewordPage.mockResolvedValue({ [s.id]: { [s.words[0].id]: 'Who we are' } })
    m.getShowcaseById.mockResolvedValue({ ...site, status: 'live' })
    expect(await runWordsRebuild(session() as never, 150)).toEqual({ changed: 1 })
    expect(m.budgets).toEqual([150])
    expect(m.saveStudioPage).toHaveBeenCalledTimes(1)
    expect(m.copyStudioPage).not.toHaveBeenCalled()
  })
})

describe('the site’s own texts in the words pass', () => {
  it('go along when not in the site’s language, and count as words written', async () => {
    const details = { id: 'site-details', label: 'The business’s details', words: [{ id: 'business.tagline', label: 'Tagline', value: 'Wedding photos' }] }
    m.contentSection.mockReturnValue(details)
    m.rewordPage.mockResolvedValue({ 'site-details': { 'business.tagline': 'திருமண புகைப்படங்கள்' } })
    m.applyContentWords.mockResolvedValue(1)
    const r = await runWordsRebuild(session({ status: 'building', brief: { storeName: 'Lens & Light', language: 'ta' } }) as never, 150)
    expect(r).toEqual({ changed: 1 })
    expect(m.contentSection).toHaveBeenCalledWith(site, 'ta')
    expect(m.rewordPage.mock.calls[0][1].at(-1)).toBe(details)
    expect(m.applyContentWords).toHaveBeenCalledWith('site-1', details.words, { 'business.tagline': 'திருமண புகைப்படங்கள்' })
    expect(m.saveStudioPage).not.toHaveBeenCalled()
  })
})
