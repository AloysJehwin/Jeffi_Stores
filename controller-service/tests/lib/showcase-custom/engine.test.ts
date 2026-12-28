// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// The custom design's engine: the studio's answers from the site and the wishes, the plan, two looks and two openings
// in order; the rest drawn from the chosen opening, with the words for its idea and the owner's photos first. The
// drawing itself (lib/site/studio/custom.ts) is stubbed here and tested in store-core.

const s = vi.hoisted(() => ({
  showcaseBrief: vi.fn(),
  showcasePictures: vi.fn(),
  customPlan: vi.fn(),
  customDirections: vi.fn(),
  customOpenings: vi.fn(),
  customRest: vi.fn(),
  customWords: vi.fn(),
  pageFor: vi.fn(),
  customCtx: vi.fn(),
  lookAt: vi.fn(),
  repairSection: vi.fn(),
  customChanges: vi.fn(),
}))
vi.mock('@/lib/site/studio', async original => ({ ...(await original<object>()), showcaseBrief: s.showcaseBrief, showcasePictures: s.showcasePictures }))
vi.mock('@/lib/site/studio/custom', () => ({
  customPlan: s.customPlan,
  customDirections: s.customDirections,
  customOpenings: s.customOpenings,
  customRest: s.customRest,
  customWords: s.customWords,
  pageFor: s.pageFor,
  customCtx: s.customCtx,
}))
vi.mock('@/lib/site/studio/custom-look', () => ({ repairSection: s.repairSection }))
vi.mock('@controller/lib/showcase-custom/look', () => ({ lookAt: s.lookAt }))
vi.mock('@/lib/site/studio/custom-changes', () => ({ customChanges: s.customChanges }))
vi.mock('@controller/lib/showcase-builder/studio', () => ({
  detailsAnswers: (site: { business: { name: string } }) => ({ storeName: site.business.name }),
  whatTheyDo: () => 'Tailoring and alterations',
}))

import { answersOf, customEngine, picturesFor } from '@controller/lib/showcase-custom/engine'
import type { CustomDesign, CustomWishes } from '@controller/lib/showcase-custom/types'

const doc = (id: string) => ({ schemaVersion: 1, blocks: { [id]: { id, type: 'code_section', v: 1, props: {} } }, order: [id] }) as any
const WISHES: CustomWishes = { text: 'More fittings booked', looks: ['minimalist'], colours: ['#1d4ed8'], likes: ['https://example.com/'], must: 'Our tailoring', mustNot: '', photos: ['https://cdn.example.com/own.jpg'] }
const SITE = {
  id: 's1',
  business: { name: 'Stitch & Co' },
  content: { services: [], work: [], reviews: [], stats: [], faqs: [], words: { trade: 'repair', headline: 'Old' }, pictures: [{ image: 'https://cdn.example.com/mood.jpg', ai: true }, { image: 'https://cdn.example.com/sketch.jpg', sketch: true }] },
} as any
const BRIEF = { storeName: 'Stitch & Co', seed: 1 }
const CONCEPTS = [
  { name: 'Measured', idea: 'A fitting', opening: { intent: 'Tape', layout: 'split' }, words: { headline: 'To measure', cta: 'Book' } },
  { name: 'Chalk', idea: 'Chalk marks', opening: { intent: 'Chalk', layout: 'wide' }, words: { headline: 'Cut' } },
]
const CP = { plan: { approach: { id: 'personal' }, pages: [{ key: 'showcase', sections: [] }], themed: [] }, concepts: CONCEPTS, opening: 1, kinds: [], library: [] }
const MADE = (i: number) => ({ ...CONCEPTS[i], look: 'minimalist', direction: { id: `d${i}` }, theme: { primary: `#00000${i}` }, page: doc(`open${i}`) })
const design = (o: Partial<CustomDesign> = {}) => ({ id: 'c1', wishes: WISHES, custom: {}, ...o }) as CustomDesign

beforeEach(() => {
  vi.clearAllMocks()
  s.showcaseBrief.mockResolvedValue(BRIEF)
  s.customPlan.mockResolvedValue(CP)
  s.customDirections.mockResolvedValue([{ direction: { id: 'd0' }, look: 'minimalist' }, { direction: { id: 'd1' }, look: 'minimalist' }])
  s.customOpenings.mockResolvedValue([MADE(0), MADE(1)])
  s.customRest.mockResolvedValue(doc('page'))
  s.customWords.mockResolvedValue({ headline: 'To measure', services_title: 'What we make' })
  s.pageFor.mockReturnValue({ key: 'showcase', sections: [], approach: 'with the idea' })
  s.showcasePictures.mockResolvedValue({ pictures: [{ image: 'https://cdn.example.com/new-mood.jpg', ai: true }] })
})

describe('the openings', () => {
  it('are planned from the site and the wishes, then drawn in two looks', async () => {
    const made = await customEngine.openings(design(), SITE)
    const answers = s.showcaseBrief.mock.calls[0][0]
    expect(answers).toMatchObject({ storeName: 'Stitch & Co', sell: 'Tailoring and alterations', references: ['https://example.com/'], uiStyle: 'minimalist' })
    expect(answers.notes).toContain('What the site should bring them: More fittings booked')
    expect(answers.notes).toContain('Must be on it: Our tailoring')
    const ask = { text: expect.stringContaining('More fittings booked'), looks: ['minimalist'], colours: ['#1d4ed8'] }
    expect(s.customPlan).toHaveBeenCalledWith(BRIEF, ask)
    expect(s.customDirections).toHaveBeenCalledWith(BRIEF, ask, CONCEPTS)
    expect(s.customOpenings.mock.calls[0][4]).toEqual(expect.any(Array))
    expect(made.plan).toBe(CP)
    expect(made.brief).toBe(BRIEF)
    expect(made.openings.map(o => [o.name, o.idea, o.look, o.words?.headline])).toEqual([
      ['Measured', 'A fitting', 'minimalist', 'To measure'],
      ['Chalk', 'Chalk marks', 'minimalist', 'Cut'],
    ])
    expect(made.openings[0]).not.toHaveProperty('opening')
  })

  it('answers without a look picked leave the style to the studio', () => {
    expect(answersOf(SITE, { ...WISHES, looks: [] })).toMatchObject({ uiStyle: null })
  })
})

describe('the rest', () => {
  const chosen = (i: number) => design({ custom: { brief: BRIEF, plan: CP, chosen: i, answers: { storeName: 'Stitch & Co' }, openings: [MADE(0), MADE(1)].map(({ opening: _o, ...o }) => o) as any } })

  it('needs a chosen opening', async () => {
    await expect(customEngine.rest(design(), SITE)).rejects.toThrow('no chosen opening')
    await expect(customEngine.rest(design({ custom: { brief: BRIEF, plan: CP, openings: [] } as any }), SITE)).rejects.toThrow('no chosen opening')
  })

  it('is drawn from the chosen opening, with words for its idea and the owner’s photos first', async () => {
    const made = await customEngine.rest(chosen(1), SITE)
    const [, , opening] = s.customRest.mock.calls[0]
    expect(opening).toMatchObject({ name: 'Chalk', idea: 'Chalk marks', opening: { intent: 'Chalk', layout: 'wide' }, look: 'minimalist', direction: { id: 'd1' }, page: doc('open1') })
    expect(made.page).toEqual(doc('page'))
    expect(made.theme).toEqual({ primary: '#000001' })
    expect(made.content.words).toEqual({ trade: 'repair', headline: 'To measure', services_title: 'What we make' })
    expect(made.content.pictures?.[0]).toEqual({ image: 'https://cdn.example.com/own.jpg' })
    expect(made.studio).toMatchObject({ brief: BRIEF, direction: { id: 'd1' }, plan: { pages: [{ approach: 'with the idea' }] } })
  })

  it('fails when no section could be made', async () => {
    s.customRest.mockResolvedValueOnce({ schemaVersion: 1, blocks: {}, order: [] })
    await expect(customEngine.rest(chosen(0), SITE)).rejects.toThrow('no section')
  })
})

describe('the look check', () => {
  it('repairs sections in the chosen opening’s look', async () => {
    const d = design({ custom: { brief: BRIEF, plan: CP, chosen: 1, openings: [MADE(0), MADE(1)].map(({ opening: _o, ...o }) => o) as any } })
    s.pageFor.mockReturnValue({ key: 'showcase', sections: [] })
    s.customCtx.mockReturnValue({ ctx: true })
    s.lookAt.mockImplementation(async (_d: unknown, _site: unknown, repair: (b: unknown, p: unknown) => unknown) => ({ page: await repair('block', ['problem']), look: { checked: 'code' } }))
    s.repairSection.mockResolvedValue('repaired')
    await expect(customEngine.look(d, SITE)).resolves.toEqual({ page: 'repaired', look: { checked: 'code' } })
    expect(s.customCtx).toHaveBeenCalledWith(BRIEF, CP, { key: 'showcase', sections: [] }, { id: 'd1' }, 'minimalist')
    expect(s.repairSection).toHaveBeenCalledWith({ ctx: true }, { key: 'showcase', sections: [] }, 'block', ['problem'])
    await expect(customEngine.look(design(), SITE)).rejects.toThrow('no chosen opening')
  })
})

describe('the round of changes', () => {
  const ready = (o: Partial<CustomDesign> = {}) =>
    design({ page: doc('page'), content: { words: { headline: 'To measure' } }, studio: { brief: BRIEF, direction: { id: 'green' } } as any, custom: { brief: BRIEF, plan: CP, chosen: 1, openings: [MADE(0), MADE(1)].map(({ opening: _o, ...o }) => o) as any }, ...o })

  beforeEach(() => {
    s.pageFor.mockReturnValue({ key: 'showcase', sections: [] })
    s.customCtx.mockReturnValue({ ctx: true })
  })

  it('changes the page in the design’s look as it stands now, and gives back what changed', async () => {
    s.customChanges.mockResolvedValueOnce({ page: doc('changed'), words: { headline: 'Measured twice' }, direction: { id: 'teal' }, theme: { primary: '#0f766e' }, rewritten: ['page'] })
    expect(await customEngine.changes(ready(), SITE, ['A softer green', 'Say measured twice'])).toEqual({
      page: doc('changed'),
      theme: { primary: '#0f766e' },
      content: { words: { headline: 'Measured twice' } },
      studio: { brief: BRIEF, direction: { id: 'teal' } },
    })
    expect(s.customCtx).toHaveBeenCalledWith(BRIEF, CP, { key: 'showcase', sections: [] }, { id: 'green' }, 'minimalist')
    expect(s.customChanges).toHaveBeenCalledWith({ ctx: true }, { key: 'showcase', sections: [] }, doc('page'), { headline: 'To measure' }, ['A softer green', 'Say measured twice'])
  })

  it('reads the site’s words and the opening’s look when the design has none of its own, and gives back only the page when only it changed', async () => {
    s.customChanges.mockResolvedValueOnce({ page: doc('changed'), words: null, direction: null, theme: null, rewritten: ['page'] })
    expect(await customEngine.changes(ready({ content: null, studio: null }), SITE, ['Bigger photos'])).toEqual({ page: doc('changed') })
    expect(s.customCtx.mock.calls[0][3]).toEqual({ id: 'd1' })
    expect(s.customChanges.mock.calls[0][3]).toEqual(SITE.content.words)
  })

  it('needs the design’s page', async () => {
    await expect(customEngine.changes(ready({ page: null }), SITE, ['Bigger photos'])).rejects.toThrow('no page')
    expect(s.customChanges).not.toHaveBeenCalled()
  })
})

describe('the pictures', () => {
  it('put the owner’s photos first and drop the sketch ones; fresh moods only when the page would show too few of its own', async () => {
    const two = { ...WISHES, photos: ['https://cdn.example.com/a.jpg', 'https://cdn.example.com/b.jpg'] }
    expect(await picturesFor(SITE, two, BRIEF as any)).toEqual([{ image: 'https://cdn.example.com/a.jpg' }, { image: 'https://cdn.example.com/b.jpg' }, { image: 'https://cdn.example.com/mood.jpg', ai: true }])
    expect(s.showcasePictures).not.toHaveBeenCalled()
    expect(await picturesFor(SITE, WISHES, BRIEF as any)).toEqual([{ image: 'https://cdn.example.com/own.jpg' }, { image: 'https://cdn.example.com/new-mood.jpg', ai: true }])
    expect(s.showcasePictures).toHaveBeenCalledWith(BRIEF, 3)
  })

  it('are left as they are when nothing changes', async () => {
    const site = { ...SITE, content: { ...SITE.content, pictures: [{ image: 'https://cdn.example.com/x.jpg' }, { image: 'https://cdn.example.com/y.jpg' }] } }
    expect(await picturesFor(site, { ...WISHES, photos: [] }, BRIEF as any)).toBeNull()
  })
})
