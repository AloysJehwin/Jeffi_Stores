// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The AI of a Showcase site on its one ₹50 budget. A wish is done as far as a ready-made design can: colours, another
// design, a section's version, hiding one, a dictated text and a photo by rules and without AI; a text in other words by
// one small rewrite; what no design can do kept for a custom design and said. The page's words, service texts and
// questions come in one call that keeps the owner's words and drops claims. Three wishes share the budget; at the limit
// the page stays, all that needs no AI still works and the answer says texts can be changed in the dashboard. A change
// is said as done only when the page shows it, and every answer carries a key and values a page says in its language.

const h = vi.hoisted(() => {
  class StudioBudgetError extends Error {
    constructor() {
      super('The free generation budget is spent')
      this.name = 'StudioBudgetError'
    }
  }
  class StudioAiDownError extends Error {
    constructor() {
      super('AI is down.')
      this.name = 'StudioAiDownError'
    }
  }
  return {
    StudioBudgetError,
    StudioAiDownError,
    COST: 8,
    site: null as any,
    session: null as any,
    answers: [] as unknown[],
    calls: [] as { system: string; opts: any }[],
    budgets: [] as number[],
    budget: 0,
    spent: 0,
    hits: [] as { id: string; pageUrl: string }[],
    searches: 0,
    during: null as null | (() => void),
  }
})

vi.mock('@/lib/site/studio/ai', () => ({
  StudioBudgetError: h.StudioBudgetError,
  StudioAiDownError: h.StudioAiDownError,
  orNull: (err: unknown) => {
    if (err instanceof h.StudioAiDownError) throw err
    return null
  },
  // A call costs ₹8 and needs that much left of the budget it runs on, as the studio's chat reserves its estimate.
  askJson: async (system: string, _user: string, opts: unknown) => {
    if (h.budget - h.spent < h.COST) throw new h.StudioBudgetError()
    h.spent += h.COST
    h.calls.push({ system, opts })
    h.during?.()
    return h.answers.shift() ?? null
  },
}))
vi.mock('@controller/lib/site-studio/funded', () => ({
  funded: async (_id: string, budget: number, fn: () => Promise<unknown>) => {
    h.budgets.push(budget)
    h.budget = budget
    h.spent = 0
    try {
      return await fn()
    } finally {
      h.session = { ...h.session, spent_inr: Number(h.session.spent_inr || 0) + h.spent }
    }
  },
}))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@controller/lib/site-studio/sessions', () => ({
  buildRunning: () => false,
  getStudioSession: async () => h.session,
  updateStudioSession: async (_id: string, patch: Record<string, unknown>) => (h.session = { ...h.session, ...patch }),
}))
vi.mock('@controller/lib/showcase-builder/studio', () => ({ startShowcaseStudio: async () => h.session }))
vi.mock('@controller/lib/showcase-builder/publish', () => ({ copyStudioPage: async () => true }))
vi.mock('@controller/lib/showcase-builder/revisions', () => ({ getRevision: async () => null }))
vi.mock('@/lib/tenant-registry/shared', () => ({ controlPlanePool: () => ({ query: async () => ({ rows: [] }) }) }))
vi.mock('@/lib/showcase/store', () => ({
  getShowcaseById: async () => h.site,
  updateShowcase: async (_id: string, patch: Record<string, unknown>) => (h.site = { ...h.site, ...patch }),
}))
vi.mock('@controller/lib/showcase-builder/pictures', () => ({
  photoQuery: (v: unknown) => (typeof v === 'string' ? v.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(Boolean).join(' ') : ''),
  searchPhotos: async () => (h.searches++, h.hits),
  pickPhoto: async (_q: string, _shape: string, id: string) => {
    const n = id.split(':')[1]
    return { url: `https://cdn.example.com/stock/pexels-${n}.jpg`, alt: 'Fresh bread', credit: { name: 'A. Photographer', url: null, source: 'pexels', pageUrl: `https://www.pexels.com/photo/${n}` } }
  },
}))

import { cleanContent } from '@/lib/showcase/clean'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import { showcaseDesign, versionOf, type SectionKind } from '@/lib/site/themes/showcase'
import { drawWithPicture, pageShows } from '@controller/lib/showcase-builder/change-photo'
import { changeSite, routeByRules, styleSite } from '@controller/lib/showcase-builder/change-site'
import { recipeOf, chooseDesign, showSection } from '@controller/lib/showcase-builder/design'
import { claimFree, writeWords } from '@controller/lib/showcase-builder/write-words'

const BAKERY = {
  id: 'site-1',
  ownerId: 'owner-1',
  status: 'draft',
  country: 'IN',
  business: { name: 'Sample Bakes', profession: 'Bakery', city: 'Madurai', phone: '+91 90000 00000', hours: 'Mon to Sat, 8 am to 9 pm', address: '12 Example Street' },
  content: { services: [{ title: 'Birthday cakes' }, { title: 'Cookies' }, { title: 'Breads' }], work: [], reviews: [], stats: [], faqs: [] },
}

beforeEach(async () => {
  h.site = structuredClone(BAKERY)
  h.session = { id: 'sess-1', product: 'showcase', site_id: 'site-1', owner_id: 'owner-1', spent_inr: 0, pages: {}, direction: null }
  h.answers.length = 0
  h.calls.length = 0
  h.budgets.length = 0
  h.hits = []
  h.searches = 0
  h.during = null
  await chooseDesign(h.site, 'glass-local', { colours: 'mint' })
})

const kinds = () => {
  const page = h.session.pages[SHOWCASE_PAGE_KEY]
  return page.order.map((id: string) => versionOf(page.blocks[id])?.kind)
}
const openingBlock = () => {
  const page = h.session.pages[SHOWCASE_PAGE_KEY]
  return page.order.map((id: string) => page.blocks[id]).find((b: any) => versionOf(b)?.kind === 'opening')
}
// A paid custom design worn, its page one section of its own code.
const wearCustom = (source: string) => {
  h.session = { ...h.session, direction: { design: { id: 'custom:rev-1', colours: '' } }, pages: { [SHOWCASE_PAGE_KEY]: { schemaVersion: 1, blocks: { b1: { id: 'b1', type: 'code', v: 1, props: { source } } }, order: ['b1'] } } }
}

const ctx = { look: 'glass', shown: ['header', 'opening', 'services', 'questions', 'contact', 'footer'] as SectionKind[], hidden: [] as SectionKind[] }

describe('routeByRules', () => {
  it('tells colours, a look, a section, hiding, a text and a photo apart without AI', () => {
    expect(routeByRules('can the colours be blue', ctx)).toEqual({ action: 'colours', colours: 'lagoon' })
    expect(routeByRules('change the colours', ctx)).toEqual({ action: 'colours' })
    expect(routeByRules('make it look more modern', ctx)).toEqual({ action: 'look' })
    expect(routeByRules('show the services in a different way', ctx)).toEqual({ action: 'section', kind: 'services' })
    expect(routeByRules('please remove the FAQ', ctx)).toEqual({ action: 'hide', kind: 'questions' })
    expect(routeByRules('bring back the questions', { ...ctx, hidden: ['questions'] })).toEqual({ action: 'show', kind: 'questions' })
    expect(routeByRules('change the headline to "Fresh every morning"', ctx)).toEqual({ action: 'text', key: 'headline', text: 'Fresh every morning' })
    expect(routeByRules("the headline is too long, it's hard to read", ctx)).toEqual({ action: 'text', key: 'headline' })
    expect(routeByRules('the services heading should be friendlier', ctx)).toEqual({ action: 'text', key: 'services_title' })
    expect(routeByRules('the story text should sound warmer', ctx)).toEqual({ action: 'text', key: 'story_text' })
    expect(routeByRules('the reviews text is too long', ctx)).toEqual({ action: 'text', key: 'reviews_lead' })
    expect(routeByRules('the button should say "Order now"', ctx)).toEqual({ action: 'text', key: 'cta', text: 'Order now' })
    expect(routeByRules('use a photo of fresh bread instead', ctx)).toEqual({ action: 'photo', subject: 'fresh bread' })
    expect(routeByRules('add an online booking calendar', ctx)).toBeNull()
  })

  it('takes a section off only for a wish that names nothing but it; one item, a pickup and drop or a photo is not that', () => {
    expect(routeByRules("I don't want the reviews", ctx)).toEqual({ action: 'hide', kind: 'reviews' })
    expect(routeByRules('remove the work photos section', ctx)).toEqual({ action: 'hide', kind: 'work' })
    for (const wish of ['Remove cookies from our services', 'Delete the review from Ravi', 'Remove the question about parking', 'Add our pickup and drop service']) {
      expect(routeByRules(wish, ctx)?.action).not.toBe('hide')
    }
    expect(routeByRules('Remove the photo', ctx)).toEqual({ action: 'photo', subject: '', remove: true })
    expect(routeByRules('I do not want a photo at the top', ctx)).toEqual({ action: 'photo', subject: '', remove: true })
    expect(routeByRules('remove this photo and use one of fresh bread', ctx)).toMatchObject({ action: 'photo', subject: expect.stringContaining('fresh bread') })
  })

  it('tells a section added or moved, and the opening hours from the opening', () => {
    expect(routeByRules('can we add a reviews section', ctx)).toEqual({ action: 'show', kind: 'reviews' })
    expect(routeByRules('we want the steps too', ctx)).toEqual({ action: 'show', kind: 'steps' })
    expect(routeByRules('put the questions above the services', ctx)).toEqual({ action: 'move', kind: 'questions', to: { before: 'services' } })
    expect(routeByRules('the services should come after the questions', ctx)).toEqual({ action: 'move', kind: 'services', to: { after: 'questions' } })
    expect(routeByRules('move the questions up', ctx)).toEqual({ action: 'move', kind: 'questions', to: -1 })
    expect(routeByRules('put the services at the bottom of the page', ctx)).toEqual({ action: 'move', kind: 'services', to: 'last' })
    expect(routeByRules('move the questions to the top', ctx)).toEqual({ action: 'move', kind: 'questions', to: 'first' })
    expect(routeByRules('bring back the questions', { ...ctx, shown: ctx.shown.filter(k => k !== 'questions'), hidden: ['questions'] })).toEqual({ action: 'show', kind: 'questions' })
    expect(routeByRules('move the opening hours to the top', ctx)).toBeNull()
  })
})

describe('changeSite', () => {
  it('changes the colours, hides a section and puts a dictated text in at once, without AI', async () => {
    let r = await changeSite(h.site, 'can the colours be blue', 'call')
    expect(r.done).toMatchObject({ what: 'look', label: 'the colours', ok: true })
    expect(recipeOf(h.session)!.colours).toBe('lagoon')
    r = await changeSite(h.site, 'please remove the FAQ')
    expect(r.done).toMatchObject({ what: 'section', label: 'the questions', ok: true })
    expect(recipeOf(h.session)!.hide).toEqual(['questions'])
    r = await changeSite(h.site, 'the button should say "Order now"')
    expect(r.done).toMatchObject({ what: 'text', label: 'the main button', ok: true })
    expect(h.site.content.words.cta).toBe('Order now')
    // Said word for word: theirs, kept when the texts are written again.
    expect(h.site.content.typed).toEqual(['cta'])
    expect(h.calls).toHaveLength(0)
    expect(h.session.spent_inr).toBe(0)
  })

  it('makes a new photo of what they asked for, never one the page shows already, and says when none is found', async () => {
    h.site.content.pictures = [{ image: 'https://cdn.example.com/stock/pexels-1.jpg', at: 0, credit: { name: 'A', url: null, source: 'pexels', pageUrl: 'https://www.pexels.com/photo/1' } }]
    h.hits = [
      { id: 'pexels:1', pageUrl: 'https://www.pexels.com/photo/1' },
      { id: 'pexels:2', pageUrl: 'https://www.pexels.com/photo/2' },
    ]
    const r = await changeSite(h.site, 'use a photo of fresh bread instead', 'call')
    expect(r.done).toMatchObject({ what: 'photo', ok: true })
    expect(h.site.content.pictures).toHaveLength(1)
    expect(h.site.content.pictures[0]).toMatchObject({ image: 'https://cdn.example.com/stock/pexels-2.jpg', at: 0 })
    h.hits = []
    const none = await changeSite(h.site, 'use a photo of a bicycle', 'call')
    expect(none.done).toMatchObject({ what: 'photo', ok: false })
    expect(h.site.content.pictures[0].image).toBe('https://cdn.example.com/stock/pexels-2.jpg')
    expect(h.calls).toHaveLength(0)
  })

  it('takes the opening\'s own photo out, and leaves a work photo there to the owner\'s details', async () => {
    h.site.content.pictures = [{ image: 'https://cdn.example.com/stock/pexels-2.jpg', at: 0 }]
    const r = await changeSite(h.site, 'Remove the photo', 'portal')
    expect(r.done).toMatchObject({ what: 'photo', ok: true, said: 'The opening photo is taken out.' })
    expect(h.site.content.pictures ?? []).toHaveLength(0)
    h.site.content.work = [{ image: 'https://cdn.example.com/u/cake.jpg', title: 'A cake' }]
    const work = await changeSite(h.site, 'Remove the photo', 'portal')
    expect(work.done).toMatchObject({ what: 'photo', ok: false })
    expect(h.site.content.work).toHaveLength(1)
    expect(h.calls).toHaveLength(0)
  })

  it('rewrites a text in one small call, and keeps it when the new one makes a claim', async () => {
    h.answers.push({ text: 'Warm bakes, made each morning' }, { text: 'The best bakery in town' })
    const r = await changeSite(h.site, 'the services heading should feel warmer', 'portal')
    expect(r.done).toMatchObject({ what: 'text', label: 'the services heading', ok: true })
    expect(h.site.content.words.services_title).toBe('Warm bakes, made each morning')
    expect(h.calls[0].opts).toMatchObject({ maxTokens: 300 })
    const kept = await changeSite(h.site, 'the services heading should be bolder', 'portal')
    expect(kept.done.ok).toBe(false)
    expect(h.site.content.words.services_title).toBe('Warm bakes, made each morning')
  })

  it('saves only its one word or detail on the site as it is then, so what the call saved meanwhile stays', async () => {
    const meanwhile = () => {
      h.site = {
        ...h.site,
        business: { ...h.site.business, about: 'We bake every morning.' },
        content: { ...h.site.content, services: [{ title: 'Shirts' }, { title: 'Alterations' }], faqs: [{ q: 'Open on Sunday?', a: 'Yes, till noon.' }], pictures: [{ image: 'https://cdn.example.com/p.jpg', at: 0 }] },
      }
    }
    h.during = meanwhile
    h.answers.push({ text: 'Shirts stitched to fit you' })
    const text = await changeSite(structuredClone(h.site), 'the services heading should be about fitting shirts', 'call')
    expect(text.done).toMatchObject({ what: 'text', ok: true })
    expect(h.site.content).toMatchObject({ words: { services_title: 'Shirts stitched to fit you' }, services: [{ title: 'Shirts' }, { title: 'Alterations' }], faqs: [{ q: 'Open on Sunday?' }], pictures: [{ image: 'https://cdn.example.com/p.jpg' }] })
    h.site = structuredClone(BAKERY)
    h.answers.push({ action: 'detail', field: 'hours', value: 'Mon to Sat, 9 am to 7 pm' })
    const detail = await changeSite(structuredClone(h.site), 'we now close at seven', 'call')
    expect(detail.done).toMatchObject({ what: 'detail', ok: true })
    expect(h.site.business).toMatchObject({ hours: 'Mon to Sat, 9 am to 7 pm', about: 'We bake every morning.' })
    expect(h.site.content.services).toHaveLength(2)
  })

  it('three wishes in a row share one budget', async () => {
    h.answers.push({ text: 'Fresh bakes for every day' }, { text: 'What we bake' }, { text: 'Order your cake' })
    await changeSite(h.site, 'make the headline simpler', 'call')
    await changeSite(h.site, 'the services heading should be friendlier', 'call')
    await changeSite(h.site, 'the button should be more inviting', 'call')
    expect(h.budgets).toEqual([50, 42, 34])
    expect(h.session.spent_inr).toBe(24)
    expect(h.site.content.words).toMatchObject({ headline: 'Fresh bakes for every day', services_title: 'What we bake', cta: 'Order your cake' })
  })

  it('the limit reached in the middle: the wish that needs AI is refused honestly, the page stays, the next without AI is done', async () => {
    h.session.spent_inr = 36
    h.answers.push({ text: 'Order fresh bakes' }, { text: 'What we bake' })
    const a = await changeSite(h.site, 'make the button simpler', 'call')
    const b = await changeSite(h.site, 'the services heading should be friendlier', 'call')
    const c = await changeSite(h.site, 'change the colours', 'call')
    expect(a.done.ok).toBe(true)
    expect(b.done.ok).toBe(false)
    expect(b.done.said).toMatch(/dashboard/)
    expect(h.site.content.words.services_title).toBeUndefined()
    expect(c.done).toMatchObject({ what: 'look', ok: true })
    expect(recipeOf(h.session)!.colours).toBe('aurora')
    expect(h.session.spent_inr).toBe(44)
  })

  it('everything without AI still works at the limit', async () => {
    h.session.spent_inr = 50
    h.hits = [{ id: 'pexels:3', pageUrl: 'https://www.pexels.com/photo/3' }]
    const wishes = ['can the colours be blue', 'show the services in a different way', 'please remove the FAQ', 'the button should say "Order now"', 'use a photo of fresh bread', 'make it look more modern']
    const failed: string[] = []
    for (const wish of wishes) if (!(await changeSite(h.site, wish, 'call')).done.ok) failed.push(wish)
    expect(failed).toEqual([])
    expect(h.calls).toHaveLength(0)
    const r = await changeSite(h.site, 'the services heading should be friendlier', 'call')
    expect(r.done.ok).toBe(false)
    expect(r.done.said).toMatch(/dashboard/)
  })

  it('adds a section the design lacks, moves one next to another and says plainly what cannot be done, without AI', async () => {
    let r = await changeSite(h.site, 'can we have the steps too', 'call')
    expect(r.done).toMatchObject({ what: 'section', label: 'the steps', ok: true, said: 'The steps are on the page now.' })
    expect(kinds()).toContain('steps')
    r = await changeSite(h.site, 'put the questions above the services')
    expect(r.done).toMatchObject({ ok: true, said: 'The questions are before the services now.' })
    expect(kinds().indexOf('questions')).toBe(kinds().indexOf('services') - 1)
    r = await changeSite(h.site, 'add a gallery')
    expect(r.done).toMatchObject({ label: 'the work photos', ok: false, said: 'The work photos can show once the site has three photos of the work.' })
    expect(kinds()).not.toContain('work')
    r = await changeSite(h.site, 'show the questions differently')
    expect(r.done).toMatchObject({ ok: false, said: 'The questions are shown the only way this design has.' })
    r = await changeSite(h.site, 'remove the FAQ')
    expect(r.done.said).toBe('The questions are taken off the page.')
    r = await changeSite(h.site, 'bring back the questions')
    expect(r.done).toMatchObject({ ok: true, said: 'The questions are on the page again.' })
    expect(kinds()).toContain('questions')
    expect(h.calls).toHaveLength(0)
  })

  it('notes a wish for a design made just for them only while that design is on sale', async () => {
    h.answers.push({ action: 'none' }, { action: 'none' })
    expect((await changeSite(h.site, 'add an online booking calendar', 'portal')).done.said).toBe('That is not possible with the ready-made designs. Your wish is noted with your site.')
    vi.stubEnv('SHOWCASE_CUSTOM_DESIGN', 'on')
    try {
      expect((await changeSite(h.site, 'add a chat window', 'portal')).done.said).toMatch(/noted for a design made just for you/)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('keeps a wish no design can do with the site and says so; an unclear one is not kept', async () => {
    h.answers.push({ action: 'none' }, { action: 'paint' })
    const r = await changeSite(h.site, 'add an online booking calendar with payments', 'call')
    expect(r.done).toMatchObject({ ok: false, noted: true, message: { key: 'notPossible', values: { noted: 'site' } } })
    expect(r.done.said).toMatch(/noted/)
    expect(h.site.content.wishes).toHaveLength(1)
    expect(h.site.content.wishes[0]).toMatchObject({ text: 'add an online booking calendar with payments', from: 'call' })
    const u = await changeSite(h.site, 'hmm, something else', 'portal')
    expect(u.done.noted).toBeUndefined()
    expect(h.site.content.wishes).toHaveLength(1)
    expect(h.calls[0].opts).toMatchObject({ modelHint: 'copy' })
  })

  it('puts a detail they said in its place without a new page', async () => {
    h.answers.push({ action: 'detail', field: 'hours', value: 'Mon to Sat, 9 am to 7 pm' })
    const r = await changeSite(h.site, 'we now close at seven', 'call')
    expect(r.done).toMatchObject({ what: 'detail', ok: true, message: { key: 'detailSet', values: { field: 'hours', value: 'Mon to Sat, 9 am to 7 pm' } } })
    expect(r.done.drawn).toBeUndefined()
    expect(h.site.business.hours).toBe('Mon to Sat, 9 am to 7 pm')
  })

  it('says what kind of change it is before doing it, and leaves a detail to the caller that keeps the details', async () => {
    const told: string[] = []
    const saved: string[] = []
    const hooks = { started: (what: string, label: string) => void told.push(`${what}: ${label}`), saveDetail: async (field: string, value: string) => (saved.push(`${field}: ${value}`), true) }
    const text = await changeSite(h.site, 'the button should say "Order now"', 'call', hooks)
    expect(text.done).toMatchObject({ what: 'text', ok: true, key: 'cta' })
    h.answers.push({ action: 'detail', field: 'hours', value: 'Mon to Sat, 9 am to 7 pm' })
    const detail = await changeSite(h.site, 'we now close at seven', 'call', hooks)
    expect(detail.done).toMatchObject({ what: 'detail', label: 'the hours', ok: true })
    expect(told).toEqual(['text: the main button', 'detail: the hours'])
    expect(saved).toEqual(['hours: Mon to Sat, 9 am to 7 pm'])
    expect(h.site.business.hours).toBe(BAKERY.business.hours)
  })

  it('shows a new photo at the top: a design whose own opening has no picture is drawn with one of its look that has', async () => {
    await chooseDesign(h.site, 'minimalist-local')
    expect(versionOf(openingBlock())?.id).toBe('minimalist/opening.facts')
    h.hits = [{ id: 'pexels:4', pageUrl: 'https://www.pexels.com/photo/4' }]
    const r = await changeSite(h.site, 'use a photo of fresh bread instead', 'call')
    expect(r.done).toMatchObject({ what: 'photo', ok: true, drawn: true, message: { key: 'photoNew', values: { subject: 'fresh bread' } } })
    expect(versionOf(openingBlock())?.id).toBe('minimalist/opening.split')
    expect(openingBlock().props.source).toMatch(/<BusinessPicture index=\{0\}/)
    // A full page opens on its picture by itself (designSections), so the recipe needs no opening of its own for it.
    expect(recipeOf(h.session)!.use?.opening ?? 'minimalist/opening.split').toBe('minimalist/opening.split')
    expect(h.site.content.pictures[0]).toMatchObject({ image: 'https://cdn.example.com/stock/pexels-4.jpg', at: 0 })
    expect(h.calls).toHaveLength(0)
  })

  it('with no design worn says to pick one first, before a photo is looked for or the AI is asked, and saves nothing', async () => {
    h.session = { id: 'sess-1', product: 'showcase', site_id: 'site-1', owner_id: 'owner-1', spent_inr: 0, pages: {}, direction: null }
    h.hits = [{ id: 'pexels:5', pageUrl: 'https://www.pexels.com/photo/5' }]
    const text = await changeSite(h.site, 'the headline should feel warmer', 'portal')
    expect(text.done).toMatchObject({ what: 'text', ok: false, message: { key: 'pickDesign' } })
    const photo = await changeSite(h.site, 'use a photo of fresh bread instead', 'portal')
    expect(photo.done).toMatchObject({ what: 'photo', ok: false, message: { key: 'pickDesign' } })
    const hide = await changeSite(h.site, 'please remove the FAQ', 'portal')
    expect(hide.done).toMatchObject({ ok: false, said: 'Pick a design first.', message: { key: 'pickDesign' } })
    expect(h.calls).toHaveLength(0)
    expect(h.budgets).toHaveLength(0)
    expect(h.searches).toBe(0)
    expect(h.site.content.words).toBeUndefined()
    expect(h.site.content.pictures).toBeUndefined()
  })

  it('on a custom design looks for no photo where its page shows none at the top, and sets a text only its page reads', async () => {
    wearCustom('<section><Words>{w => <h1>{w.headline}</h1>}</Words></section>')
    h.hits = [{ id: 'pexels:6', pageUrl: 'https://www.pexels.com/photo/6' }]
    const photo = await changeSite(h.site, 'use a photo of fresh bread instead', 'portal')
    expect(photo.done).toMatchObject({ what: 'photo', ok: false, message: { key: 'photoNotShown', values: { kept: 'no' } } })
    expect(h.searches).toBe(0)
    expect(h.site.content.pictures).toBeUndefined()
    const text = await changeSite(h.site, 'change the headline to "Fresh every morning"', 'portal')
    expect(text.done).toMatchObject({ what: 'text', ok: true, key: 'headline', message: { key: 'textSet' } })
    wearCustom('<section><BusinessPicture className="h-64 w-full" /><Words>{({ lead }) => <p>{lead}</p>}</Words></section>')
    const shown = await changeSite(h.site, 'use a photo of fresh bread instead', 'portal')
    expect(shown.done).toMatchObject({ what: 'photo', ok: true, message: { key: 'photoNew' } })
    expect(shown.done.drawn).toBeUndefined()
    expect(h.searches).toBe(1)
    const hidden = await changeSite(h.site, 'change the headline to "Warm bread daily"', 'portal')
    expect(hidden.done).toMatchObject({ ok: false, message: { key: 'textHidden' } })
  })

  it('saves a text the page does not show yet and says so, without calling it changed', async () => {
    const r = await changeSite(h.site, 'change the headline to "Fresh every morning"', 'call')
    expect(r.done).toMatchObject({ what: 'text', label: 'the headline', ok: false, key: 'headline', message: { key: 'textHidden', values: { word: 'headline', section: 'opening', text: 'Fresh every morning' } } })
    expect(h.site.content.words.headline).toBe('Fresh every morning')
    await changeSite(h.site, 'please remove the FAQ')
    const q = await changeSite(h.site, 'the questions heading should say "Ask us anything"')
    expect(q.done).toMatchObject({ ok: false, said: 'The questions heading now says: Ask us anything. It shows once the page has a place for it.', message: { key: 'textHidden' } })
    expect(h.site.content.words.questions_title).toBe('Ask us anything')
    await changeSite(h.site, 'bring back the questions')
    const back = await changeSite(h.site, 'the questions heading should say "Ask us anything"')
    expect(back.done).toMatchObject({ ok: true, message: { key: 'textSet' } })
    expect(h.calls).toHaveLength(0)
  })

  it('gives each answer a key and values a page can say in its own language', async () => {
    let r = await changeSite(h.site, 'add a gallery')
    expect(r.done.message).toEqual({ key: 'sectionNeeds', values: { section: 'work', need: 'work3', need2: 'none' } })
    r = await changeSite(h.site, 'put the questions above the services')
    expect(r.done).toMatchObject({ drawn: true, message: { key: 'sectionMoved', values: { section: 'questions', place: 'before', other: 'services' } } })
    r = await changeSite(h.site, 'the services heading should say "What we bake"')
    expect(r.done.message).toEqual({ key: 'textSet', values: { word: 'services_title', section: 'services', text: 'What we bake' } })
    r = await changeSite(h.site, 'remove the opening')
    expect(r.done).toMatchObject({ ok: false, said: 'This section always shows.', message: { key: 'alwaysShows' } })
    r = await changeSite(h.site, 'move the header down')
    expect(r.done).toMatchObject({ ok: false, message: { key: 'cannotMove' } })
    r = await changeSite(h.site, 'can the colours be blue')
    expect(r.done).toMatchObject({ drawn: true, message: { key: 'coloursChanged' } })
    expect(h.calls).toHaveLength(0)
  })

  it('keeps the twenty newest wishes', () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ text: `wish ${i}`, at: '2026-12-29T10:00:00.000Z', from: 'portal' }))
    const kept = cleanContent({ wishes: many }).wishes!
    expect(kept).toHaveLength(20)
    expect(kept[0].text).toBe('wish 5')
    expect(kept[19].text).toBe('wish 24')
  })
})

describe('a picture they sent, on the page', () => {
  const SENT = 'https://cdn.example.com/showcase/sent.webp'
  const work = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `Cake ${i + 1}`, image: i ? `https://cdn.example.com/showcase/cake-${i}.webp` : SENT }))
  const has = (content: Record<string, unknown>) => (h.site = { ...h.site, content: { ...h.site.content, ...content } })
  // The site with the page its studio has now.
  const shown = () => pageShows({ ...h.site, page: h.session.pages[SHOWCASE_PAGE_KEY] }, SENT)

  it('an opening photo changes an opening without a picture for one of its look that has one', async () => {
    await chooseDesign(h.site, 'minimalist-local')
    has({ pictures: [{ image: SENT, at: 0 }] })
    expect(shown()).toBe(false)
    expect(await drawWithPicture(h.site, 'opening')).toEqual({ shown: true, drawn: true })
    expect(versionOf(openingBlock())?.id).toBe('minimalist/opening.split')
    expect(shown()).toBe(true)
    expect(await drawWithPicture(h.site, 'opening')).toEqual({ shown: true, drawn: false })
  })

  it('work photos bring the gallery in once there are three; one they took off stays off', async () => {
    await chooseDesign(h.site, 'minimalist-local')
    has({ work: work(2) })
    expect(await drawWithPicture(h.site, 'work')).toEqual({ shown: false, drawn: true })
    // The opening shows their first photo already; the gallery waits for three.
    expect([kinds().includes('work'), shown()]).toEqual([false, true])
    has({ work: work(3) })
    expect(await drawWithPicture(h.site, 'work')).toEqual({ shown: true, drawn: true })
    expect([kinds().includes('work'), shown()]).toEqual([true, true])
    await showSection(h.site, 'work', false)
    expect(await drawWithPicture(h.site, 'work')).toEqual({ shown: false, drawn: false })
    expect(kinds().includes('work')).toBe(false)
  })

  it('one work photo shows where the opening has a picture, but not under a photo chosen for that place', () => {
    has({ work: work(1) })
    expect(shown()).toBe(true)
    has({ pictures: [{ image: 'https://cdn.example.com/showcase/shop.webp', at: 0 }] })
    expect(shown()).toBe(false)
  })

  it('a custom design is never changed: it shows a picture only where its own page has a place for it', async () => {
    has({ pictures: [{ image: SENT, at: 0 }] })
    wearCustom('<section><Words>{w => <h1>{w.headline}</h1>}</Words></section>')
    for (const kind of ['opening', 'work'] as const) expect(await drawWithPicture(h.site, kind)).toEqual({ shown: false, drawn: false })
    expect(shown()).toBe(false)
    wearCustom('<section><BusinessPicture className="h-64 w-full" /></section>')
    expect(await drawWithPicture(h.site, 'opening')).toEqual({ shown: true, drawn: false })
    expect(shown()).toBe(true)
  })

  it('a logo shows where the page reads it; without a page nothing shows', () => {
    h.site = { ...h.site, business: { ...h.site.business, logo: SENT } }
    expect(shown()).toBe(true)
    expect(pageShows({ ...h.site, page: null }, SENT)).toBe(false)
    wearCustom('<section><Words>{w => <h1>{w.headline}</h1>}</Words></section>')
    expect(shown()).toBe(false)
  })
})

describe('styleSite', () => {
  it('puts the look they describe on the design they have: its colours, another design only for another look', async () => {
    expect(await styleSite(h.site, 'something in blue')).toBe(true)
    expect(recipeOf(h.session)).toMatchObject({ id: 'glass-local', colours: 'lagoon' })
    expect(await styleSite(h.site, 'modern and sleek')).toBe(false)
    expect(await styleSite(h.site, 'friendly and helpful')).toBe(false)
    expect(recipeOf(h.session)).toMatchObject({ id: 'glass-local', colours: 'lagoon' })
    expect(await styleSite(h.site, 'simple and clean')).toBe(true)
    expect(showcaseDesign(recipeOf(h.session)!.id)!.look).toBe('minimalist')
    expect(h.calls).toHaveLength(0)
  })
})

describe('claimFree', () => {
  it('keeps out numbers, prices and boasts, unless they are the person\'s own', () => {
    expect(claimFree('Fresh bread every morning')).toBe(true)
    expect(claimFree('Cakes from ₹500')).toBe(false)
    expect(claimFree('Cakes from ₹500', 'our cakes start at ₹500')).toBe(true)
    expect(claimFree('Repairs from $40', 'we charge $40 a visit')).toBe(true)
    expect(claimFree('The best bakery in town')).toBe(false)
    expect(claimFree('See www.example.com')).toBe(false)
  })
})

describe('writeWords', () => {
  it('writes in one call the words not yet written, service texts and questions; the owner\'s words stay and claims are dropped', async () => {
    h.site.content.words = { headline: 'Our own headline' }
    h.site.content.services = [{ title: 'Birthday cakes' }, { title: 'Cookies', description: 'Our own words' }]
    h.answers.push({
      words: { headline: 'Another headline', lead: 'Cakes and breads, baked fresh in Madurai.', cta: 'Order a cake', eyebrow: 'The best bakery since 1998', services_title: 'What we bake' },
      services: [
        { title: 'Birthday cakes', of: 'Birthday cakes', description: 'Cakes made to order for birthdays.' },
        { title: 'Cookies', of: 'Cookies', description: 'Not in place of theirs.' },
      ],
      questions: [{ q: 'Do you take custom orders?', a: 'Yes, tell us what you need and we will help.' }],
    })
    const r = await writeWords(h.site)
    expect(r.ok).toBe(true)
    expect(h.calls).toHaveLength(1)
    expect(h.calls[0].opts).toMatchObject({ maxTokens: 3500 })
    const words = h.site.content.words
    expect(words).toMatchObject({ headline: 'Our own headline', lead: 'Cakes and breads, baked fresh in Madurai.', cta: 'Order a cake', services_title: 'What we bake', trade: 'food' })
    expect(words.eyebrow).toBeUndefined()
    expect(h.site.content.services.map((s: { title: string; description?: string }) => [s.title, s.description])).toEqual([
      ['Birthday cakes', 'Cakes made to order for birthdays.'],
      ['Cookies', 'Our own words'],
    ])
    expect(h.site.content.faqs.map((f: { q: string }) => f.q)).toContain('Do you take custom orders?')
    expect(h.session.spent_inr).toBe(8)
  })

  it('never writes over their own tagline, About or profession: those stay the headline, the story and the line above', async () => {
    h.site.business = { ...h.site.business, tagline: 'Bread the way my grandmother made it', about: 'We bake the bread our grandmother taught us.' }
    h.answers.push({ words: { headline: 'Bakes for every table', story_text: 'We bake for families.', eyebrow: 'Fresh bakes', lead: 'Cakes and breads, baked fresh in Madurai.' }, services: [], questions: [] })
    expect((await writeWords(h.site)).ok).toBe(true)
    expect(h.site.content.words).toMatchObject({ lead: 'Cakes and breads, baked fresh in Madurai.' })
    for (const k of ['headline', 'story_text', 'eyebrow']) expect(h.site.content.words).not.toHaveProperty(k)
  })

  it('a word set while the words were written wins', async () => {
    h.during = () => (h.site = { ...h.site, content: { ...h.site.content, words: { cta: 'Call us today' } } })
    h.answers.push({ words: { cta: 'Order a cake', headline: 'Fresh from the oven' } })
    await writeWords(h.site)
    expect(h.site.content.words).toMatchObject({ cta: 'Call us today', headline: 'Fresh from the oven' })
  })

  it('fresh, for another trade, writes every text again but the ones the person asked for', async () => {
    h.site.content.words = { headline: 'Bread for Madurai', cta: 'Call us today', lead: 'Our old line' }
    h.answers.push({ words: { headline: 'Tailoring for every occasion', cta: 'Book a fitting', lead: 'Shirts and suits, cut to measure.' } })
    await writeWords(h.site, { fresh: true, keep: ['cta'] })
    expect(h.site.content.words).toMatchObject({ headline: 'Tailoring for every occasion', cta: 'Call us today', lead: 'Shirts and suits, cut to measure.' })
  })

  it('at the limit asks nothing and answers 402; the page keeps its words', async () => {
    h.site.content.words = { headline: 'Our own headline' }
    h.session.spent_inr = 50
    const r = await writeWords(h.site)
    expect(r).toMatchObject({ ok: false, status: 402, code: 'budget' })
    expect(h.calls).toHaveLength(0)
    expect(h.budgets).toHaveLength(0)
    expect(h.site.content.words).toEqual({ headline: 'Our own headline' })
  })
})
