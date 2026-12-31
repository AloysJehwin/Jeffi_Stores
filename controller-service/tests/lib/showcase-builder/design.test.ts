// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The design engine of a Showcase, the same for the call and the portal: a first design picked by rules (never the
// design and colours its neighbours wear), worn at once without AI, then sections, hidden ones, order, colours and
// words changed in place; a paid custom design is offered first and can be worn again; the portal's actions answer
// the new state.

const h = vi.hoisted(() => ({
  site: null as any,
  session: null as any,
  copies: 0,
  updates: 0,
  recent: [] as { design: string; colours: string }[],
  revisions: new Map<string, unknown>(),
  own: [] as { id: string; at: string }[],
  worn: [] as [any, any][],
  ownSite: null as any,
}))

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@controller/lib/site-studio/sessions', () => ({
  buildRunning: () => false,
  getStudioSession: async () => h.session,
  updateStudioSession: async (_id: string, patch: Record<string, unknown>) => ((h.updates += 1), (h.session = { ...h.session, ...patch })),
}))
vi.mock('@controller/lib/showcase-builder/studio', () => ({ startShowcaseStudio: async () => h.session }))
vi.mock('@controller/lib/showcase-builder/publish', () => ({ copyStudioPage: async () => ((h.copies += 1), true) }))
vi.mock('@controller/lib/showcase-builder/revisions', () => ({ getRevision: async (id: string) => h.revisions.get(id) ?? null }))
vi.mock('@controller/lib/showcase-builder/site', () => ({ sessionShowcase: async () => h.site }))
vi.mock('@controller/lib/showcase-custom/own', () => ({
  ownDesigns: async () => h.own,
  ownDesignWorn: async (_site: unknown, before: unknown, after: unknown) => (h.worn.push([before, after]), h.ownSite),
}))
vi.mock('@/lib/showcase/store', () => ({
  getShowcaseById: async () => h.site,
  updateShowcase: async (_id: string, patch: Record<string, unknown>) => (h.site = { ...h.site, ...patch }),
}))
vi.mock('@/lib/tenant-registry/shared', () => ({ controlPlanePool: () => ({ query: async () => ({ rows: h.recent }) }) }))
vi.mock('@controller/lib/site-studio/funded', () => ({ funded: async (_id: string, _b: number, fn: () => unknown) => fn() }))
vi.mock('@/lib/site/studio/ai', () => ({ askJson: vi.fn(), StudioBudgetError: class StudioBudgetError extends Error {}, StudioAiDownError: class StudioAiDownError extends Error {} }))
vi.mock('@controller/lib/showcase-builder/write-words', async orig => ({ ...(await orig<object>()), writeWords: vi.fn(), rewriteWord: vi.fn() }))
vi.mock('@controller/lib/showcase-builder/change-site', () => ({ changeSite: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ connect: async () => Promise.reject(new Error('no database here')) }) }))

import { designSections, showcaseDesign, showcaseDesigns, versionOf, type SectionKind } from '@/lib/site/themes/showcase'
import { READING } from '@/lib/showcase/words'
import { LOOK_PALETTES } from '@/lib/site/themes/showcase/palettes'
import { KIND_PALETTES, PALETTE_WORDS, STYLE_WORDS } from '@controller/lib/showcase-builder/look-words'
import { designPreviewSession, designStateOf, runDesignAction } from '@controller/lib/showcase-builder/design-actions'
import { moveSection, placed, recipeOf, refitDesign, setWord, showSection, chooseDesign, chooseSection, whatItHas } from '@controller/lib/showcase-builder/design'
import { firstDesign, pickDesign, siteKind } from '@controller/lib/showcase-builder/pick'
import { left, leftOf, SHOWCASE_SITE_BUDGET_INR } from '@controller/lib/showcase-builder/budget'

const BAKERY = {
  id: 'site-1',
  ownerId: 'owner-1',
  status: 'draft',
  country: 'IN',
  business: { name: 'Sample Bakes', profession: 'Bakery', city: 'Madurai', phone: '+91 90000 00000', hours: 'Mon to Sat, 8 am to 9 pm', address: '12 Example Street' },
  content: { services: [{ title: 'Birthday cakes' }, { title: 'Cookies' }, { title: 'Breads' }], work: [], reviews: [], stats: [], faqs: [] },
}

const page = () => h.session.pages['showcase:home']
const kinds = () => page().order.map((id: string) => versionOf(page().blocks[id])?.kind)

beforeEach(() => {
  h.site = structuredClone(BAKERY)
  h.session = { id: 'sess-1', product: 'showcase', site_id: 'site-1', owner_id: 'owner-1', spent_inr: 0, pages: {}, direction: null }
  h.copies = 0
  h.updates = 0
  h.recent = []
  h.revisions.clear()
  h.own = []
  h.worn = []
  h.ownSite = null
})

describe('pickDesign', () => {
  it('takes a design made for the trade whose needs are met, and never the design and colours a neighbour wears', () => {
    const first = pickDesign({ trade: 'food', has: ['hours', 'map', 'services3'], seed: 'site-1' })
    expect(first.design).toMatch(/-local$/)
    const next = pickDesign({ trade: 'food', has: ['hours', 'map', 'services3'], seed: 'site-1', avoid: [first] })
    expect(`${next.design}.${next.colours}`).not.toBe(`${first.design}.${first.colours}`)
    expect(pickDesign({ trade: 'food', has: ['hours', 'map', 'services3'], seed: 'site-1' })).toEqual(first)
  })

  it('follows a look and a colour they named', () => {
    const p = pickDesign({ trade: 'food', has: ['hours'], seed: 'site-1', wish: 'something simple and blue' })
    expect(p.design.startsWith('minimalist-')).toBe(true)
    expect(p.colours).toBe('ocean')
    const lux = pickDesign({ trade: 'food', has: ['hours'], seed: 'site-1', wish: 'elegant, in burgundy' })
    expect(lux.design.startsWith('luxury-')).toBe(true)
    expect(lux.colours).toBe('burgundy')
    const craft = pickDesign({ trade: 'food', has: ['hours'], seed: 'site-1', wish: 'handmade, honey colours' })
    expect(craft.design.startsWith('crafted-')).toBe(true)
    expect(craft.colours).toBe('honey')
  })

  it('knows every look in words: the look, each of its colours and the colours of each kind of business', () => {
    for (const look of new Set(showcaseDesigns().map(d => d.look))) {
      expect(STYLE_WORDS.some(([l]) => l === look)).toBe(true)
      const ids = LOOK_PALETTES[look].map(p => p.id)
      expect(ids.filter(id => !PALETTE_WORDS[id])).toEqual([])
      expect(Object.keys(KIND_PALETTES[look] ?? {}).sort()).toEqual(['blush', 'mono-ink', 'ocean', 'sage', 'sand'])
      expect(Object.values(KIND_PALETTES[look] ?? {}).filter(id => !ids.includes(id))).toEqual([])
    }
  })

  it('reads the kind of business from the site itself: its trade, else its services', () => {
    const as = (profession: string, services = BAKERY.content.services) => siteKind({ business: { ...BAKERY.business, profession }, content: { ...BAKERY.content, services } } as never)
    expect(as('Bakery')).toBe('sand')
    expect(as('cake_shop')).toBe('sand')
    expect(as('Photographer', [{ title: 'Cake smash shoots' }])).toBe('mono-ink')
    expect(as('', [{ title: 'Yoga and meditation' }])).toBe('sage')
    expect(as('Shop', [])).toBeNull()
  })
})

describe('firstDesign', () => {
  it('wears a ready-made design at once: the page from its versions, the recipe kept, a draft site given the page', async () => {
    const r = await firstDesign(h.site)
    expect(r.ok).toBe(true)
    const recipe = recipeOf(h.session)!
    expect(recipe.trade).toBe('food')
    expect(recipe.id).toMatch(/-local$/)
    expect(kinds()[0]).toBe('header')
    expect(kinds().at(-1)).toBe('footer')
    expect(kinds()).toContain('contact')
    expect(h.session.theme.primary).toMatch(/^#/)
    expect(h.copies).toBe(1)
  })

  it('wears the colours of its kind of business when none were named', async () => {
    await firstDesign(h.site)
    const r = recipeOf(h.session)!
    expect(r.colours).toBe(KIND_PALETTES[showcaseDesign(r.id)!.look]!.sand)
  })

  it('keeps a page the site already has unless told to replace it', async () => {
    h.session.pages = { 'showcase:home': { blocks: {}, order: ['x'] } }
    await firstDesign(h.site)
    expect(h.updates).toBe(0)
    await firstDesign(h.site, { replace: true })
    expect(recipeOf(h.session)).not.toBeNull()
  })

  it('does not take the pick of the last sites of its trade or town', async () => {
    await firstDesign(h.site)
    const taken = recipeOf(h.session)!
    h.session = { ...h.session, pages: {}, direction: null }
    h.recent = [{ design: taken.id, colours: taken.colours }]
    await firstDesign(h.site)
    const again = recipeOf(h.session)!
    expect(`${again.id}.${again.colours}`).not.toBe(`${taken.id}.${taken.colours}`)
  })
})

describe('changing the worn design, without AI', () => {
  beforeEach(async () => {
    await chooseDesign(h.site, 'glass-trusted', { colours: 'mint' })
  })

  it('shows a section in its next version, hides one and brings it back; the header, opening and contact always show', async () => {
    const before = page().order.map((id: string) => versionOf(page().blocks[id])).find((v: any) => v?.kind === 'services')!.id
    expect((await chooseSection(h.site, 'services', 'next')).ok).toBe(true)
    const after = page().order.map((id: string) => versionOf(page().blocks[id])).find((v: any) => v?.kind === 'services')!.id
    expect(after).not.toBe(before)
    expect(recipeOf(h.session)!.use?.services).toBe(after)
    await showSection(h.site, 'questions', false)
    expect(kinds()).not.toContain('questions')
    await showSection(h.site, 'questions', true)
    expect(kinds()).toContain('questions')
    const kept = await showSection(h.site, 'contact', false)
    expect(kept).toMatchObject({ ok: false, status: 400 })
  })

  it('moves a section; the header stays first and the footer last', async () => {
    const i = kinds().indexOf('services')
    await moveSection(h.site, 'services', -1)
    expect(kinds().indexOf('services')).toBe(i - 1)
    expect(recipeOf(h.session)!.order?.indexOf('services')).toBe(i - 1)
    expect((await moveSection(h.site, kinds()[1], -1)).ok).toBe(false)
    expect((await moveSection(h.site, kinds().at(-2), 1)).ok).toBe(false)
    expect(kinds()[0]).toBe('header')
    expect(kinds().at(-1)).toBe('footer')
  })

  it('keeps the owner\'s sections when the same design comes again in other colours', async () => {
    await showSection(h.site, 'questions', false)
    await chooseDesign(h.site, 'glass-trusted', { colours: 'sunset' })
    expect(recipeOf(h.session)).toMatchObject({ colours: 'sunset', hide: ['questions'] })
  })

  it('keeps hidden sections and the order in another design, and a design worn before comes back as it was left', async () => {
    await chooseDesign(h.site, 'glass-trusted', { colours: 'sunset' })
    await showSection(h.site, 'questions', false)
    await moveSection(h.site, 'contact', 'first')
    await chooseSection(h.site, 'services', 'next')
    const first = recipeOf(h.session)!
    await chooseDesign(h.site, 'minimalist-local')
    expect(recipeOf(h.session)).toMatchObject({ id: 'minimalist-local', hide: ['questions'], order: first.order })
    expect(recipeOf(h.session)!.use).toBeUndefined()
    expect(kinds()).not.toContain('questions')
    expect(kinds().slice(0, 3)).toEqual(['header', 'opening', 'contact'])
    // Tried again, it is shown as it would come back; worn again, it does.
    const tried = await designPreviewSession(h.session, 'glass-trusted', 'mint')
    expect(recipeOf(tried)).toMatchObject({ colours: 'sunset', use: first.use, hide: ['questions'] })
    await chooseDesign(h.site, 'glass-trusted')
    expect(recipeOf(h.session)).toMatchObject({ id: 'glass-trusted', colours: 'sunset', use: first.use, hide: ['questions'], order: first.order })
    expect(Object.keys(recipeOf(h.session)!.kept ?? {})).toEqual(['minimalist-local'])
    // A paid design between them keeps it all for the way back.
    h.revisions.set('rev-1', { id: 'rev-1', siteId: 'site-1', status: 'published', page: { blocks: {}, order: [] }, theme: { primary: '#123456' } })
    await chooseDesign(h.site, 'custom:rev-1')
    await chooseDesign(h.site, 'glass-trusted')
    expect(recipeOf(h.session)).toMatchObject({ colours: 'sunset', use: first.use, hide: ['questions'], order: first.order })
  })

  it('writes a word without a new page, and an empty one goes back to the neutral text', async () => {
    const updates = h.updates
    await setWord(h.site, 'headline', 'Fresh from our oven')
    expect(h.site.content.words.headline).toBe('Fresh from our oven')
    await setWord(h.site, 'headline', '')
    expect(h.site.content.words?.headline).toBeUndefined()
    expect(h.updates).toBe(updates)
  })

  it('draws the worn design again once the site has more, and only then', async () => {
    const updates = h.updates
    expect(await refitDesign(h.site)).toBe(false)
    expect(h.updates).toBe(updates)
    h.site = { ...h.site, content: { ...h.site.content, pictures: [{ image: 'https://cdn.example.com/a.jpg', at: 0 }] } }
    expect(await refitDesign(h.site)).toBe(true)
    expect(recipeOf(h.session)).toMatchObject({ id: 'glass-trusted', colours: 'mint' })
    expect(recipeOf(h.session)!.has).toContain('photo')
    expect(await refitDesign(h.site)).toBe(false)
  })

  it('draws a page made before the release again without new sections; a design chosen now is a full page with the mark', async () => {
    h.site.business.about = 'We bake in small batches, by hand.'
    await chooseDesign(h.site, 'bazaar-local')
    expect(page().settings).toEqual({ reading: READING })
    const full = kinds()
    // The same design as worn before the release: its page without the mark.
    h.session = { ...h.session, pages: { 'showcase:home': { ...page(), settings: undefined } }, direction: { ...h.session.direction, design: { ...h.session.direction.design, has: [] } } }
    expect(await refitDesign(h.site)).toBe(true)
    expect(page().settings).toBeUndefined()
    expect(kinds()).toEqual(designSections(showcaseDesign('bazaar-local')!, { has: whatItHas(h.site) }).map(v => v.kind))
    expect(full.filter((k: string) => !kinds().includes(k))).toEqual(expect.arrayContaining(['why', 'story']))
    // Asked again, the design is drawn as it is made now.
    await chooseDesign(h.site, 'bazaar-local')
    expect(kinds()).toEqual(full)
  })

  it('wears a custom design made for this site again, and no one else\'s', async () => {
    h.revisions.set('rev-1', { id: 'rev-1', siteId: 'site-1', status: 'published', page: { blocks: {}, order: [] }, theme: { primary: '#123456' } })
    h.revisions.set('rev-2', { id: 'rev-2', siteId: 'other', status: 'ready', page: { blocks: {}, order: [] }, theme: { primary: '#654321' } })
    expect((await chooseDesign(h.site, 'custom:rev-1')).ok).toBe(true)
    expect(recipeOf(h.session)!.id).toBe('custom:rev-1')
    expect((await chooseDesign(h.site, 'custom:rev-2')).ok).toBe(false)
  })

  it('wears a paid design once: worn again it is not drawn anew, and its part hears of each change to or from it', async () => {
    h.revisions.set('rev-1', { id: 'rev-1', siteId: 'site-1', status: 'published', page: { blocks: {}, order: [] }, theme: { primary: '#123456' } })
    await chooseDesign(h.site, 'glass-local')
    expect(h.worn).toHaveLength(0)
    h.ownSite = { ...h.site, content: { ...h.site.content, words: { headline: 'Kept words' } } }
    const on = await chooseDesign(h.site, 'custom:rev-1')
    expect(on.ok && on.site).toBe(h.ownSite)
    const updates = h.updates
    expect((await chooseDesign(h.site, 'custom:rev-1')).ok).toBe(true)
    expect(h.updates).toBe(updates)
    h.ownSite = null
    const off = await chooseDesign(h.site, 'glass-local')
    expect(off.ok && off.site.id).toBe('site-1')
    expect(h.worn.map(([b, a]) => [recipeOf(b)?.id, recipeOf(a)?.id])).toEqual([['glass-local', 'custom:rev-1'], ['custom:rev-1', 'glass-local']])
  })
})

describe('placed', () => {
  const order: SectionKind[] = ['header', 'opening', 'services', 'reviews', 'questions', 'contact', 'footer']
  it('moves a section one place, first, last or next to another; the header stays first and the footer last', () => {
    expect(placed(order, 'reviews', -1)).toEqual(['header', 'opening', 'reviews', 'services', 'questions', 'contact', 'footer'])
    expect(placed(order, 'services', 1)).toEqual(['header', 'opening', 'reviews', 'services', 'questions', 'contact', 'footer'])
    expect(placed(order, 'questions', 'first')).toEqual(['header', 'opening', 'questions', 'services', 'reviews', 'contact', 'footer'])
    expect(placed(order, 'services', 'last')).toEqual(['header', 'opening', 'reviews', 'questions', 'contact', 'services', 'footer'])
    expect(placed(order, 'questions', { before: 'services' })).toEqual(['header', 'opening', 'questions', 'services', 'reviews', 'contact', 'footer'])
    expect(placed(order, 'services', { after: 'questions' })).toEqual(['header', 'opening', 'reviews', 'questions', 'services', 'contact', 'footer'])
    for (const [kind, to] of [['opening', -1], ['contact', 1], ['header', 1], ['reviews', { before: 'header' }], ['reviews', { after: 'footer' }], ['steps', 'first'], ['reviews', { before: 'steps' }]] as const)
      expect(placed(order, kind, to)).toBeNull()
  })
})

describe('the portal\'s design actions', () => {
  it('offers the site\'s own paid designs first: one by name alone, several with their day', async () => {
    h.own = [{ id: 'custom:rev-1', at: '2026-12-20T10:00:00.000Z' }]
    const one = await designStateOf(h.site)
    expect(one.designs[0]).toMatchObject({ id: 'custom:rev-1', name: 'Your own design', fits: true, own: { at: null } })
    h.own = [...h.own, { id: 'custom:rev-0', at: '2026-12-10T10:00:00.000Z' }]
    const two = await designStateOf(h.site)
    expect(two.designs.slice(0, 2).map(d => d.own?.at)).toEqual(['2026-12-20T10:00:00.000Z', '2026-12-10T10:00:00.000Z'])
    expect(two.designs.slice(2).every(d => !d.own)).toBe(true)
  })

  it('starts with a design and answers the state: sections with their words, the designs and colours to offer, AI while budget is left', async () => {
    const r = await runDesignAction(h.site, { action: 'start' })
    if (!r.ok) throw new Error(r.error)
    expect(r.state.design?.id).toBe(recipeOf(h.session)!.id)
    expect(r.state.sections[0].kind).toBe('header')
    expect(r.state.sections.every(s => s.block && !s.hidden)).toBe(true)
    expect(r.state.designs[0].id).toBe(r.state.design?.id)
    expect(r.state.colours.length).toBeGreaterThan(1)
    expect(r.state.words.headline.length).toBeGreaterThan(0)
    expect(r.state.ai).toBe(true)
    h.session.spent_inr = SHOWCASE_SITE_BUDGET_INR
    const off = await runDesignAction(h.site, { action: 'hide', kind: 'questions' })
    if (!off.ok) throw new Error(off.error)
    expect(off.state.ai).toBe(false)
    expect(off.state.sections.find(s => s.kind === 'questions')?.hidden ?? true).toBe(true)
  })

  it('asks no words of the AI once the site budget is used up', async () => {
    await runDesignAction(h.site, { action: 'start' })
    h.session.spent_inr = SHOWCASE_SITE_BUDGET_INR
    expect(await runDesignAction(h.site, { action: 'write' })).toMatchObject({ ok: false, status: 402, code: 'budget' })
  })

  it('takes AI requests for a site one at a time, so one sent with another reads what the first spent', async () => {
    await runDesignAction(h.site, { action: 'start' })
    const { writeWords } = await import('@controller/lib/showcase-builder/write-words')
    vi.mocked(writeWords).mockImplementation(async site => {
      await new Promise(r => setTimeout(r, 5))
      h.session = { ...h.session, spent_inr: SHOWCASE_SITE_BUDGET_INR }
      return { ok: true, site, written: 7 }
    })
    const [a, b] = await Promise.all([runDesignAction(h.site, { action: 'write' }), runDesignAction(h.site, { action: 'write' })])
    expect(a).toMatchObject({ ok: true })
    expect(b).toMatchObject({ ok: false, status: 402, code: 'budget' })
    expect(writeWords).toHaveBeenCalledTimes(1)
  })

  it('asks the AI nothing once every text is written, asks first, and written again keeps the typed texts and says how many', async () => {
    await runDesignAction(h.site, { action: 'start' })
    const { WORDS } = await import('@/lib/showcase/words')
    const { openTexts, writeWords } = await import('@controller/lib/showcase-builder/write-words')
    h.site.business = { ...h.site.business, about: 'We bake every morning in our own oven.' }
    h.site.content = {
      ...h.site.content,
      words: Object.fromEntries(WORDS.map(w => [w.key, 'A text'])),
      services: h.site.content.services.map((s: any) => ({ ...s, description: 'Made fresh.' })),
      faqs: [{ q: 'Do you take orders?', a: 'Yes, a day ahead.' }],
    }
    vi.mocked(writeWords).mockImplementation(async site => ({ ok: true, site, written: 7 }))
    expect(await runDesignAction(h.site, { action: 'write', notes: 'mention home visits' })).toMatchObject({ ok: false, status: 409, code: 'all_written' })
    expect(writeWords).not.toHaveBeenCalled()
    await runDesignAction(h.site, { action: 'word', key: 'cta', text: 'Order a cake' })
    expect(h.site.content.typed).toEqual(['cta'])
    expect(openTexts(h.site, { fresh: true }).words).not.toContain('cta')
    expect(openTexts(h.site, { fresh: true }).words).toContain('lead')
    const again = await runDesignAction(h.site, { action: 'write', fresh: true } as any)
    expect(again.ok && again.state.wrote).toBe(7)
    expect(vi.mocked(writeWords).mock.calls[0][1]).toMatchObject({ fresh: true })
    // A text written for them is theirs no more.
    const { setWord } = await import('@controller/lib/showcase-builder/design')
    await setWord(h.site, 'cta', 'Order today')
    expect(h.site.content.typed).toBeUndefined()
  })

  it('tells the page whether the site is live, where texts show to visitors at once', async () => {
    const draft = await runDesignAction(h.site, { action: 'start' })
    expect(draft.ok && draft.state.live).toBe(false)
    h.site = { ...h.site, status: 'live' }
    const live = await runDesignAction(h.site, { action: 'start' })
    expect(live.ok && live.state.live).toBe(true)
  })

  it('writes no words with nothing open, and counts every text it writes', async () => {
    const real = await vi.importActual<typeof import('@controller/lib/showcase-builder/write-words')>('@controller/lib/showcase-builder/write-words')
    const { askJson } = await import('@/lib/site/studio/ai')
    vi.mocked(askJson).mockResolvedValue({
      words: { headline: 'Fresh bakes every morning', cta: 'Order a cake' },
      services: [{ title: 'Birthday cakes', description: 'Cakes made to order for birthdays.' }],
      questions: [{ q: 'Do you take orders?', a: 'Yes, a day ahead.' }],
    })
    const r = await real.writeWords(h.site)
    expect(r.ok && r.written).toBe(2 + 1 + h.site.content.faqs.length)
    vi.mocked(askJson).mockClear()
    const { WORDS } = await import('@/lib/showcase/words')
    const full = { ...h.site, content: { ...h.site.content, words: Object.fromEntries(WORDS.map(w => [w.key, 'A text'])), services: h.site.content.services.map((s: any) => ({ ...s, description: 'Made fresh.' })) } }
    expect(await real.writeWords(full)).toMatchObject({ ok: true, written: 0 })
    expect(askJson).not.toHaveBeenCalled()
  })

  it('a word answers the state with it written', async () => {
    await runDesignAction(h.site, { action: 'start' })
    const r = await runDesignAction(h.site, { action: 'word', key: 'cta', text: 'Order a cake' })
    expect(r.ok && r.state.written).toEqual(['cta'])
  })

  it('previews another design over the owner\'s details without wearing it', async () => {
    await runDesignAction(h.site, { action: 'start' })
    const worn = recipeOf(h.session)!.id
    const shown = await designPreviewSession(h.session, 'brutalist-local', 'cobalt')
    expect(recipeOf(shown)!.id).toBe('brutalist-local')
    expect(recipeOf(h.session)!.id).toBe(worn)
  })
})

describe('the site budget', () => {
  it('is fifty rupees for all the AI of a site, counted on its studio', async () => {
    expect(SHOWCASE_SITE_BUDGET_INR).toBe(50)
    expect(leftOf({ spent_inr: 12.5 })).toBe(37.5)
    expect(leftOf({ spent_inr: 80 })).toBe(0)
    // A site made before this budget: what its old free design spent is set aside.
    expect(leftOf({ spent_inr: 130, spent_before_inr: 120 })).toBe(40)
    expect(leftOf({ spent_inr: 90, spent_before_inr: 90 })).toBe(50)
    h.session.spent_inr = 20
    expect(await left(h.site)).toBe(30)
  })
})
