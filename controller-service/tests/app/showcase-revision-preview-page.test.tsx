import { beforeEach, describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

// The owner's preview page of a Showcase: the new version from a call as before; with design=custom the site's custom
// design (an opening, the design, or the page it replaces) under a banner that says which, none in a small frame;
// nothing for a site that is not the owner's or a design that is not there.

const m = vi.hoisted(() => ({ owner: { id: 'o-1' } as { id: string } | null, site: null as Record<string, any> | null, rev: null as Record<string, any> | null, custom: null as Record<string, any> | null }))

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'sid' }) }), headers: async () => new Headers() }))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not found')
  },
}))
vi.mock('@/lib/auth/owner-session', () => ({ OWNER_COOKIE: 'owner_sid', resolveOwnerSession: async () => m.owner }))
vi.mock('@/lib/showcase/store', () => ({ getOwnedShowcase: async () => m.site }))
vi.mock('@controller/lib/showcase-builder/revisions', () => ({
  readyRevision: async () => m.rev,
  revisedSite: (site: { business: object; content: object }, made: { business?: object; content?: object }) => ({ business: { ...site.business, ...made.business }, content: made.content ?? site.content }),
}))
vi.mock('@controller/lib/showcase-custom/switch', () => ({ customDesignOn: () => true }))
vi.mock('@controller/lib/showcase-custom/store', () => ({ latestCustom: async () => m.custom }))
vi.mock('@controller/lib/showcase-builder/site', () => ({ previewView: (r: unknown) => r }))
vi.mock('@/lib/showcase/site-data', () => ({ showcaseSiteData: (v: unknown) => v }))
vi.mock('@/lib/site/data', () => ({ runWithSiteData: async (_d: unknown, f: () => unknown) => f() }))
vi.mock('@/lib/showcase/views', () => ({ contentCredits: () => [] }))
vi.mock('@/lib/ai/stock-credits', () => ({ pageCredits: () => [] }))
vi.mock('@/components/visitor/site/PhotoCredits', () => ({ default: () => null }))
vi.mock('@/components/visitor/site/code/CodeSection', () => ({
  default: ({ id }: { id: string }) => `section:${id}`,
  planSections: async (sections: unknown[]) => ({ always: sections.map(() => true), anchors: [] }),
}))

import Page from '@controller/app/(studio)/ecom/dashboard/showcase/[siteId]/revision/page'

const SITE_ID = '5a5a5a5a-0000-4000-8000-000000000001'
const doc = (id: string) => ({ schemaVersion: 1, blocks: { [id]: { id, type: 'code_section', v: 1, props: { compiled: { id } } } }, order: [id] })
const open = async (q: Record<string, string> = {}) => renderToStaticMarkup(await Page({ params: Promise.resolve({ siteId: SITE_ID }), searchParams: Promise.resolve(q) }))
const banner = (html: string) => /<div role="status"[^>]*>([^<]*)<\/div>/.exec(html)?.[1] ?? null

beforeEach(() => {
  m.owner = { id: 'o-1' }
  m.site = { id: SITE_ID, page: doc('site'), theme: null, business: { name: 'Werkbank Café' }, content: {} }
  m.rev = { page: doc('rev'), theme: null, business: {}, content: {} }
  m.custom = { id: 'd1', page: doc('new'), theme: null, business: null, content: null, prior: null, custom: { openings: [{ page: doc('open0') }, { page: doc('open1') }] } }
})

describe('ecom/dashboard/showcase/[siteId]/revision', () => {
  it('draws the new version from a call as before', async () => {
    const html = await open()
    expect(html).toContain('section:rev')
    expect(banner(html)).toBe('This is a preview of the new version. Your live site has not changed.')
    // It scrolls away with the page: nothing stays over the content on a phone.
    expect(/<div role="status"[^>]*>/.exec(html)?.[0]).not.toMatch(/\b(sticky|fixed)\b/)
  })

  it('draws the custom design, an opening or the page it replaces, saying which', async () => {
    let html = await open({ design: 'custom' })
    expect(html).toContain('section:new')
    expect(banner(html)).toBe('Your new design. Visitors see your site as it is until you use it.')
    html = await open({ design: 'custom', opening: '1' })
    expect(html).toContain('section:open1')
    expect(banner(html)).toBe('Opening 2: the start of your page. We make the rest in the one you choose.')
    html = await open({ design: 'custom', old: '1' })
    expect(html).toContain('section:site')
    expect(banner(html)).toBe('The design your site has without the new one.')
  })

  it('leaves the banner out in a small frame', async () => {
    const html = await open({ design: 'custom', opening: '0', frame: '1' })
    expect(html).toContain('section:open0')
    expect(banner(html)).toBeNull()
  })

  it('is not there without the owner, or without the design asked for', async () => {
    m.owner = null
    await expect(open({ design: 'custom' })).rejects.toThrow('not found')
    m.owner = { id: 'o-1' }
    m.custom = null
    await expect(open({ design: 'custom' })).rejects.toThrow('not found')
    m.rev = null
    await expect(open()).rejects.toThrow('not found')
  })
})
