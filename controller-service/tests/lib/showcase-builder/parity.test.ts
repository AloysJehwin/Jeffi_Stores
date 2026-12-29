// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

// One engine for the call and the portal: the same facts give the same page whichever way it is made. The first design
// as a call wears it (build.ts) and as the portal's start does; then the same wishes said on the call (its own entry,
// changePage) and typed in the portal's change box, and the portal's own buttons for them, leave the same sections,
// recipe, colours and words after every step. None of it needs AI.

const h = vi.hoisted(() => ({ site: null as any, session: null as any, ai: 0 }))

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@controller/lib/site-studio/sessions', () => ({
  buildRunning: () => false,
  getStudioSession: async () => h.session,
  updateStudioSession: async (_id: string, patch: Record<string, unknown>) => (h.session = { ...h.session, ...patch }),
}))
vi.mock('@controller/lib/showcase-builder/studio', () => ({ startShowcaseStudio: async () => h.session }))
vi.mock('@controller/lib/showcase-builder/publish', () => ({ copyStudioPage: async () => true }))
vi.mock('@controller/lib/showcase-builder/revisions', () => ({ getRevision: async () => null }))
vi.mock('@controller/lib/showcase-builder/site', () => ({ sessionShowcase: async () => h.site }))
vi.mock('@controller/lib/showcase-builder/pictures', () => ({ photoQuery: () => '', searchPhotos: async () => [], pickPhoto: async () => null }))
vi.mock('@/lib/showcase/store', () => ({
  getShowcaseById: async () => h.site,
  updateShowcase: async (_id: string, patch: Record<string, unknown>) => (h.site = { ...h.site, ...patch }),
}))
vi.mock('@/lib/tenant-registry/shared', () => ({ controlPlanePool: () => ({ query: async () => ({ rows: [] }) }) }))
vi.mock('@controller/lib/site-studio/funded', () => ({ funded: async (_id: string, _b: number, fn: () => unknown) => fn() }))
vi.mock('@/lib/site/studio/ai', () => ({
  askJson: async () => ((h.ai += 1), null),
  orNull: () => null,
  StudioBudgetError: class StudioBudgetError extends Error {},
  StudioAiDownError: class StudioAiDownError extends Error {},
}))
// The call's plumbing around the engine: a site's wishes one after another, and what it tells of them.
vi.mock('@controller/lib/outreach/build/run', () => ({ pushPage: async () => undefined }))
vi.mock('@controller/lib/outreach/build/site-queue', () => ({ inOrder: (_id: string, fn: () => unknown) => fn() }))
vi.mock('@controller/lib/outreach/build/state', () => ({ readBuild: () => ({}), withContact: async () => undefined, writeExtra: async () => undefined }))
vi.mock('@controller/lib/outreach/build/wishes', () => ({ asWish: (w: unknown) => w, tellWish: async () => undefined }))

import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import type { ShowcaseDesignAction } from '@/lib/site/themes/showcase'
import { changePage } from '@controller/lib/outreach/build/change'
import { recipeOf } from '@controller/lib/showcase-builder/design'
import { runDesignAction } from '@controller/lib/showcase-builder/design-actions'
import { firstDesign } from '@controller/lib/showcase-builder/pick'

const BAKERY = {
  id: 'site-1',
  ownerId: 'owner-1',
  status: 'draft',
  country: 'IN',
  business: { name: 'Sample Bakes', profession: 'Bakery', city: 'Madurai', phone: '+91 90000 00000', hours: 'Mon to Sat, 8 am to 9 pm', address: '12 Example Street' },
  content: {
    services: [{ title: 'Birthday cakes' }, { title: 'Cookies' }, { title: 'Breads' }],
    work: [],
    reviews: [
      { name: 'A. Customer', quote: 'The cakes are lovely and always fresh.', rating: 5 },
      { name: 'B. Customer', quote: 'Friendly people and good bread.', rating: 4 },
      { name: 'C. Customer', quote: 'Our order was ready on time.', rating: 5 },
    ],
    stats: [],
    faqs: [
      { q: 'Do you take orders for parties?', a: 'Yes, get in touch a few days before.' },
      { q: 'Can I pick up in the morning?', a: 'Yes, from opening time.' },
    ],
  },
}

beforeEach(() => {
  h.ai = 0
})

const fresh = () => {
  h.site = structuredClone(BAKERY)
  h.session = { id: 'sess-1', product: 'showcase', site_id: 'site-1', owner_id: 'owner-1', spent_inr: 0, pages: {}, direction: null }
}

// What a visitor gets: the sections in order (version and code), the recipe, the colours, and the site's words.
function shown() {
  const page = h.session.pages[SHOWCASE_PAGE_KEY]
  const r = recipeOf(h.session)
  return {
    sections: page.order.map((id: string) => ({ version: page.blocks[id].props.version, source: page.blocks[id].props.source })),
    recipe: r && { id: r.id, colours: r.colours, use: r.use ?? null, hide: r.hide ?? null, order: r.order ?? null },
    theme: h.session.theme,
    words: h.site.content.words ?? {},
    business: h.site.business,
  }
}

// The call: its first design as build.ts wears it (no look named), then each wish through its own entry.
async function byCall(wishes: string[]) {
  fresh()
  expect((await firstDesign(h.site, { wish: undefined })).ok).toBe(true)
  const out = [shown()]
  for (const [i, text] of wishes.entries()) {
    const r = await changePage('contact-1', 'site-1', { id: `wish-${i}` } as never, text)
    expect(r).toMatchObject({ ok: true, changed: true })
    out.push(shown())
  }
  return out
}

// The portal: its start, then its actions.
async function byPortal(steps: ShowcaseDesignAction[]) {
  fresh()
  const out = []
  for (const a of [{ action: 'start' } as ShowcaseDesignAction, ...steps]) {
    const r = await runDesignAction(h.site, a)
    expect(r.ok).toBe(true)
    out.push(shown())
  }
  return out
}

const WISHES = [
  'remove the reviews',
  'put the questions above the services',
  'show the services differently',
  'change the headline to "Fresh every morning"',
  'change the colours',
  'bring back the reviews',
  'make it look more elegant',
]

describe('the call and the portal', () => {
  it('give the same first design for the same facts', async () => {
    const call = await byCall([])
    expect(call[0].sections.length).toBeGreaterThan(3)
    expect(await byPortal([])).toEqual(call)
  })

  it('leave the same page after each of the same wishes, said on the call or typed in the portal, without AI', async () => {
    const call = await byCall(WISHES)
    for (let i = 1; i < call.length; i++) expect(call[i]).not.toEqual(call[i - 1])
    expect(await byPortal(WISHES.map(wish => ({ action: 'change', wish }) as ShowcaseDesignAction))).toEqual(call)
    expect(h.ai).toBe(0)
  })

  it('leave with the portal buttons the page the same words leave on the call', async () => {
    const call = await byCall(['remove the reviews', 'show the services differently', 'change the headline to "Fresh every morning"', 'bring back the reviews'])
    const portal = await byPortal([
      { action: 'hide', kind: 'reviews' },
      { action: 'section', kind: 'services', version: 'next' },
      { action: 'word', key: 'headline', text: 'Fresh every morning' },
      { action: 'show', kind: 'reviews' },
    ])
    expect(portal).toEqual(call)
  })
})
