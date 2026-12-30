// @vitest-environment node
//
// DB-backed (jeffi_test): a theme over another theme that had more pages. The studio's pages the new one lacks go back
// to the shop's built-in page, a page the merchant wrote stays, and an older version brings a page back.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb } from '../db/harness'
import { endPool } from '../db/helpers'

const ua = vi.hoisted(() => ({ now: '' }))
const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Mobile/15E148 Safari/604.1'
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'user-agent': ua.now }), cookies: async () => ({ get: () => undefined }) }))
// Two pages are enough of the new theme; compiling all twenty takes a while.
vi.mock('@/lib/site/themes/pages', async original => {
  const real = await original<typeof import('@/lib/site/themes/pages')>()
  return { ...real, themePages: (style: unknown, product: 'store', keys = ['store:home', 'store:search'], india?: boolean) => real.themePages(style, product, keys, india) }
})

describe.skipIf(!API_DB_ENABLED)('a change of theme (real DB)', () => {
  let site: typeof import('@/lib/site/store')
  let left: typeof import('@/lib/site/left-behind')
  let page: typeof import('@/lib/site/page').loadSitePage
  let themes: typeof import('@/lib/site/themes/pages')
  let apply: typeof import('@/lib/site/themes/apply').applyThemeToDraft
  let glass = ''

  const shown = async (key: 'legal' | 'not_found' | 'support' | 'search', phone = false) => {
    ua.now = phone ? PHONE : DESKTOP
    return (await page({ audience: 'store', page: key }))?.doc.order.length ?? null
  }

  beforeAll(async () => {
    requireTestDb()
    site = await import('@/lib/site/store')
    left = await import('@/lib/site/left-behind')
    themes = await import('@/lib/site/themes/pages')
    page = (await import('@/lib/site/page')).loadSitePage
    apply = (await import('@/lib/site/themes/apply')).applyThemeToDraft
    const { THEME_PACK_PREFIX, THEME_PALETTES } = await import('@/lib/site/themes/catalog')
    glass = `${THEME_PACK_PREFIX}glass.${THEME_PALETTES.glass[0].id}`
    await site.setSiteBuilderEnabled(true)
    // The older look: three of its pages, and a help page the merchant wrote.
    const draft = await site.createSiteDraft(null)
    const old = (await themes.themePages('minimalist', 'store', ['store:legal', 'store:not_found', 'store:search']))!
    const own = { blocks: { r: { id: 'r', type: 'rich_text', v: 1, props: { heading: 'Help', body: 'Write to us.' } } }, order: ['r'] }
    for (const surface of ['web', 'web_mobile'] as const) {
      for (const [key, doc] of Object.entries(old)) await site.saveDraftPage(draft, { audience: 'store', surface, page: key.split(':')[1] as 'legal' }, doc, null)
      await site.saveDraftPage(draft, { audience: 'store', surface, page: 'support' }, own, null)
    }
    await site.publishSiteDraft(draft, null)
  })
  afterAll(async () => {
    const { query } = await import('@/lib/shared/db')
    for (const t of ['site_drafts', 'site_versions', 'site_pages', 'site_theme']) await query(`DELETE FROM ${t}`)
    await query(`DELETE FROM site_settings WHERE key = 'site_builder_enabled'`)
    await endPool()
  })

  it('takes the pages only the older one had back to the built-in page, and nothing of the merchant', async () => {
    expect(await shown('legal')).toBeGreaterThan(0)
    const draft = await site.createSiteDraft(null)
    const brings = (await left.layoutsOf(glass))!
    expect((await left.pagesGoingBack(draft, brings)).sort()).toEqual(['legal', 'not_found'])
    expect(await left.layoutsOf('theme:glass.nope')).toBeNull()

    await apply(draft, glass.slice(6), null)
    const docs = (await site.getSiteDraft(draft))!.docs.pages!
    expect(docs['store:web:legal:'].order).toEqual([])
    expect(docs['store:web_mobile:not_found:'].order).toEqual([])
    expect(docs['store:web:support:']).toBeUndefined()
    expect(await left.pagesGoingBack(draft, brings)).toEqual([])
    // Only a draft so far.
    expect(await shown('legal')).toBeGreaterThan(0)

    await site.publishSiteDraft(draft, null)
    for (const phone of [false, true]) {
      expect(await shown('legal', phone)).toBeNull()
      expect(await shown('not_found', phone)).toBeNull()
      expect(await shown('support', phone)).toBe(1)
      expect(await shown('search', phone)).toBeGreaterThan(0)
    }
  })

  it('an older version brings the page back', async () => {
    const legal = { audience: 'store', surface: 'web', page: 'legal', slug: '' } as const
    expect((await site.listPageVersions(legal)).map(v => v.version)).toEqual([2, 1])
    expect(await site.rollbackPage(legal, 1, null)).toBe(3)
    expect(await shown('legal')).toBeGreaterThan(0)
    // The phone layout is empty, so phones get the desktop one again.
    expect(await shown('legal', true)).toBeGreaterThan(0)
  })
})
