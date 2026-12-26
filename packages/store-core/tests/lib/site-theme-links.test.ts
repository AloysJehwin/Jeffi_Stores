import { readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { normalizeProductSort, productSortKey } from '@jeffi/api-contracts'
import { STORE_TEMPLATES } from '@/lib/site/themes/templates/index'

// Every link of a ready-made theme opens a page the shop has, and a product list it can draw.

// The repo root is process.cwd(), as in the other tests that read source files.
const APP = path.join(process.cwd(), 'storefront-service/src/app')

/** The shop's pages as patterns: route groups and slots left out, [x] one segment, [...x] the rest. */
function shopRoutes(dir = APP, segs: string[] = []): RegExp[] {
  const entries = readdirSync(dir, { withFileTypes: true })
  const own = entries.some(e => e.isFile() && /^page\.tsx?$/.test(e.name)) ? [new RegExp(`^/${segs.join('/')}$`)] : []
  const below = entries
    .filter(e => e.isDirectory() && !(segs.length === 0 && e.name === 'api'))
    .flatMap(e => {
      const s = e.name
      if (/^\(.*\)$/.test(s) || s.startsWith('@')) return shopRoutes(path.join(dir, s), segs)
      const seg = s.startsWith('[...') ? '.+' : s.startsWith('[') ? '[^/]+' : s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return shopRoutes(path.join(dir, s), [...segs, seg])
    })
  return [...own, ...below]
}

const HREF = /href\s*(?:=\s*\{?\s*|:\s*)["'`](\/[^"'`$]*)["'`]/g

/** Every written-out internal link in a theme's section sources, with its page. */
function themeLinks(style: string, file: unknown) {
  const pages = (file as { pages: Record<string, { sections?: { source?: string }[] }> }).pages
  return Object.entries(pages).flatMap(([page, p]) =>
    (p.sections ?? []).flatMap(s => [...(s.source ?? '').matchAll(HREF)].map(m => ({ style, page, href: m[1] })))
  )
}

const routes = shopRoutes()
const links = Object.entries(STORE_TEMPLATES).flatMap(([style, file]) => themeLinks(style, file))

describe('links of the ready-made themes', () => {
  it('are found, as are the shop pages', () => {
    expect(routes.length).toBeGreaterThan(30)
    expect(links.length).toBeGreaterThan(100)
  })

  it('open a page the shop has', () => {
    const lost = links.filter(l => !routes.some(r => r.test(l.href.split(/[?#]/)[0].replace(/(.)\/$/, '$1'))))
    expect(lost).toEqual([])
  })

  it('ask the product list only for filters and orders it knows', () => {
    const unknown = links.filter(l => {
      const [p, q = ''] = l.href.split('?')
      if (p !== '/products') return false
      const params = new URLSearchParams(q)
      const sort = params.get('sort')
      const onSale = params.get('onSale')
      // best_sellers: the list has no such order yet and draws them as Featured.
      const sortKnown = sort == null || sort === 'best_sellers' || normalizeProductSort(sort) === '' || productSortKey(sort) !== 'featured'
      return !sortKnown || (onSale != null && onSale !== '1')
    })
    expect(unknown).toEqual([])
  })
})

describe('the sort menu of the ready-made themes', () => {
  it('stands without a "Sort by" of the theme beside it, as it names itself ("Sort by:")', () => {
    const doubled = Object.entries(STORE_TEMPLATES).flatMap(([style, file]) =>
      Object.entries((file as { pages: Record<string, { sections?: { source?: string }[] }> }).pages).flatMap(([page, p]) =>
        (p.sections ?? []).filter(sec => /Sort by<\/span>\s*<SortMenu/.test(sec.source ?? '')).map(() => `${style} ${page}`)
      )
    )
    expect(doubled).toEqual([])
  })
})
