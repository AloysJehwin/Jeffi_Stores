// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The site's words read as the page on it was drawn: a page drawn by the current generator brings its mark onto the
// site when it is copied there (at once for a draft, at publish for a live site), and a page drawn before takes it away.

const h = vi.hoisted(() => ({ site: null as any, updates: [] as any[] }))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/site/code/compile', () => ({ CodeSectionInvalid: class extends Error {}, recompileCodeSections: async (d: unknown) => d }))
vi.mock('@/lib/site/blocks', () => ({ siteRegistry: {} }))
// The registry is left out; what the check does to the document itself (normalizeDoc) is the real one.
vi.mock('@jeffi/site-blocks', async orig => {
  const real = await orig<typeof import('@jeffi/site-blocks')>()
  return { ...real, validateDoc: (doc: Parameters<typeof real.normalizeDoc>[0]) => ({ ok: true, issues: [], doc: real.normalizeDoc(doc) }) }
})
vi.mock('@/lib/showcase/store', () => ({
  getShowcaseById: async () => h.site,
  publishShowcase: vi.fn(),
  updateShowcase: async (_id: string, patch: Record<string, unknown>) => (h.updates.push(patch), (h.site = { ...h.site, ...patch })),
}))
vi.mock('@controller/lib/showcase/billing', () => ({ goLiveShowcase: vi.fn() }))
vi.mock('@controller/lib/site-studio/sessions', () => ({ buildRunning: () => false, getStudioSession: vi.fn() }))
vi.mock('@controller/lib/attribution/fire', () => ({ fireAndForget: vi.fn() }))
vi.mock('@controller/lib/showcase-builder/site', () => ({ ownedShowcase: vi.fn() }))

import { copyStudioPage } from '@controller/lib/showcase-builder/publish'
import { READING } from '@/lib/showcase/words'

const doc = (settings?: Record<string, unknown>) => ({ schemaVersion: 1, blocks: { a: { id: 'a', type: 'code', v: 1, props: {} } }, order: ['a'], ...(settings ? { settings } : {}) })
const session = (page: unknown) => ({ id: 's', pages: { 'showcase:home': page }, theme: null, direction: null }) as never

beforeEach(() => {
  h.site = { id: 'site-1', theme: null, content: { services: [], words: { headline: 'Their own line' } } }
  h.updates = []
})

describe('the mark of a page drawn now', () => {
  it('comes onto the site with the page, and a page drawn before takes it away', async () => {
    expect(await copyStudioPage(h.site, session(doc({ reading: READING })))).toBe(true)
    expect(h.site.content.words).toEqual({ headline: 'Their own line', reading: READING })
    await copyStudioPage(h.site, session(doc()))
    expect(h.site.content.words).toEqual({ headline: 'Their own line' })
  })

  it('leaves the content alone when it already reads as the page', async () => {
    await copyStudioPage(h.site, session(doc()))
    expect(h.updates.every(u => !('content' in u))).toBe(true)
  })
})
