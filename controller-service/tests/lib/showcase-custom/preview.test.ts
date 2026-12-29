// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// What the owner's preview draws of a custom design: one of the two openings over the design's details, the design,
// or the page it replaces (the site as it is before it is used, the page it had after); with the switch off, only of a
// design paid for.

const m = vi.hoisted(() => ({ on: true, design: null as Record<string, any> | null }))
vi.mock('@controller/lib/showcase-custom/switch', () => ({ customDesignOn: () => m.on }))
vi.mock('@controller/lib/showcase-custom/store', () => ({ latestCustom: async () => m.design }))
vi.mock('@controller/lib/showcase-builder/revisions', () => ({
  revisedSite: (site: { business: object; content: object }, made: { business?: object; content?: object }) => ({
    business: { ...site.business, ...made.business },
    content: made.content && Object.keys(made.content).length ? { ...site.content, ...made.content } : site.content,
  }),
}))

import { customPreview, previewWhich } from '@controller/lib/showcase-custom/preview'

const doc = (id: string) => ({ schemaVersion: 1, blocks: { [id]: { id, type: 'code_section', v: 1, props: {} } }, order: [id] })
const SITE = { id: 's1', page: doc('site'), theme: { primary: '#111111' }, business: { name: 'Werkbank Café', city: 'Pune' }, content: { about: 'As it is' } } as any
const design = (o: Record<string, any> = {}) => ({
  id: 'd1', page: doc('new'), theme: { primary: '#222222' }, business: { name: 'Werkbank Café & Bakery' }, content: { about: 'Made new' }, prior: null,
  wishes: { photos: ['https://cdn.example.com/own.jpg'] },
  custom: { openings: [{ name: 'Warm paper', page: doc('open0'), theme: { primary: '#333333' }, words: { headline: 'Warm and fresh' } }, { name: 'Night market', page: doc('open1') }] }, ...o,
})

beforeEach(() => {
  m.on = true
  m.design = design()
})

describe('previewWhich', () => {
  it.each([
    [{ opening: '1' }, { opening: 1 }],
    [{ opening: '0', old: '1' }, { opening: 0 }],
    [{ opening: '4' }, {}],
    [{ opening: '-1' }, {}],
    [{ opening: '1.5', old: '1' }, { old: true }],
    [{ old: 'yes' }, {}],
    [{}, {}],
  ])('%j is %j', (q, which) => expect(previewWhich(q)).toEqual(which))
})

describe('customPreview', () => {
  it('draws nothing without a design, or with the switch off of one not paid for; of one paid for it does', async () => {
    m.on = false
    m.design = design({ stage: 'wishes' })
    expect(await customPreview(SITE, {})).toBeNull()
    m.design = design({ stage: 'choose' })
    expect(await customPreview(SITE, { opening: 1 })).toMatchObject({ kind: 'opening', page: doc('open1') })
    m.on = true
    m.design = null
    expect(await customPreview(SITE, { opening: 0 })).toBeNull()
  })

  it('an opening over the design’s details, with its words and the owner’s photos first, and nothing for one that is not there', async () => {
    expect(await customPreview(SITE, { opening: 0 })).toEqual({
      kind: 'opening',
      page: doc('open0'),
      theme: { primary: '#333333' },
      business: { name: 'Werkbank Café & Bakery', city: 'Pune' },
      content: { about: 'Made new', pictures: [{ image: 'https://cdn.example.com/own.jpg' }], words: { headline: 'Warm and fresh' } },
    })
    expect((await customPreview(SITE, { opening: 1 }))?.theme).toBeNull()
    expect(await customPreview(SITE, { opening: 2 })).toBeNull()
  })

  it('the design itself, once it has a page', async () => {
    expect(await customPreview(SITE, {})).toMatchObject({ kind: 'new', page: doc('new'), theme: { primary: '#222222' } })
    m.design = design({ page: null })
    expect(await customPreview(SITE, {})).toBeNull()
  })

  it('the page it replaces: the site as it is before it is used, the page the site had after', async () => {
    expect(await customPreview(SITE, { old: true })).toEqual({ kind: 'old', page: doc('site'), theme: { primary: '#111111' }, business: SITE.business, content: SITE.content })
    m.design = design({ prior: { page: doc('before'), theme: null } })
    expect(await customPreview(SITE, { old: true })).toMatchObject({ kind: 'old', page: doc('before'), theme: null })
    expect(await customPreview({ ...SITE, page: null }, { old: true })).toMatchObject({ page: doc('before') })
    m.design = design({ prior: null })
    expect(await customPreview({ ...SITE, page: null }, { old: true })).toBeNull()
  })

  it('the page it replaced with the words it had, over the site’s details and pictures as they are now', async () => {
    m.design = design({ prior: { page: doc('before'), theme: null, content: { words: { headline: 'Old words' } } } })
    const site = { ...SITE, content: { about: 'As it is', words: { headline: 'New words' }, pictures: [{ image: 'https://cdn.example.com/later.jpg' }] } }
    expect((await customPreview(site, { old: true }))?.content).toEqual({ about: 'As it is', words: { headline: 'Old words' }, pictures: [{ image: 'https://cdn.example.com/later.jpg' }] })
  })
})
