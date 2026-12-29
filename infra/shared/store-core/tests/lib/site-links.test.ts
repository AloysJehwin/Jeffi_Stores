import { describe, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

// No shop ships a dead link: every address in the ready-made themes, the built-in site and the shop's own pages leads
// to a page that exists, a policy the store has, or a list with parameters it reads.

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), queryCount: vi.fn(async () => 0) }))

import { filterOn, productSortKey } from '@jeffi/api-contracts'
import { productSortSql } from '@/lib/catalog/product-sort'
import { buildProductFilterClauses } from '@/lib/catalog/product-filters'
import { movedPage } from '@/lib/edge/moved-pages'
import { buildTenantPolicies } from '@/lib/legals/template'
import { INDIA_REGION } from '@/lib/region/store-region'
import { DEFAULT_FOOTER_COLUMNS, DEFAULT_NAV } from '@/lib/site/chrome-types'
import { sitePacks } from '@/lib/site/packs'
import { builtInTemplates } from '@/lib/site/templates'
import { STORE_TEMPLATES } from '@/lib/site/themes/templates/index'

const ROOT = join(__dirname, '../../../../..')

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]))
}

/** The pages of an app as patterns of their address: route groups dropped, [slug] any one segment. */
function pagesOf(app: string): RegExp[] {
  const dir = join(ROOT, app, 'src/app')
  return files(dir)
    .filter(f => f.endsWith('/page.tsx'))
    .map(f => relative(dir, f).split('/').slice(0, -1).filter(s => !s.startsWith('(')))
    .map(parts => new RegExp(`^/${parts.map(p => (p.startsWith('[...') ? '.+' : p.startsWith('[') ? '[^/]+' : p)).join('/')}$`))
}
const PAGES = [...pagesOf('storefront-service'), ...pagesOf('business-service')]

const STORE = { businessName: 'Store', slug: 'store', address: 'Main Street 1' }
const POLICIES = [INDIA_REGION, { country: 'DE', currency: 'EUR', isIndia: false }, { country: 'US', currency: 'USD', isIndia: false }].map(
  region => new Set(buildTenantPolicies(STORE, region).filter(p => !p.slug.startsWith('merchant-agreement')).map(p => p.slug))
)

const LISTS = /^\/(?:products|(?:categories|brands)\/[^/]+)$/
/** What the list reads besides sort and its yes/no filters. */
const LIST_PARAMS = ['search', 'category', 'brand', 'offer', 'minPrice', 'maxPrice', 'page', 'dir']

/**
 * What is wrong with an address of the shop; null when it leads somewhere. `x` stands for a value only the page knows.
 * A theme goes to every store, so its policies must be in each (`everywhere`); code may show a link only where one is.
 */
function wrong(href: string, everywhere = true): string | null {
  const [path, query = ''] = href.split('#')[0].split('?')
  if (!path) return null
  if (!PAGES.some(p => p.test(path))) return 'no such page'
  const policy = /^\/legal\/([^/]+)$/.exec(path)?.[1]
  if (policy && policy !== 'x' && !POLICIES[everywhere ? 'every' : 'some'](slugs => slugs.has(policy))) return 'no such policy'
  if (!LISTS.test(path)) return null
  for (const [name, value] of new URLSearchParams(query)) {
    if (value === 'x') continue
    if (name === 'sort') {
      if (!productSortSql({ sort: value }, true)) return `the list has no order "${value}"`
    } else if (name === 'onSale' || name === 'inStock') {
      if (!buildProductFilterClauses({ [name]: value }, 1, true).conditions.length) return `the list does not read ${name}=${value}`
    } else if (!LIST_PARAMS.includes(name)) return `the list does not know "${name}"`
  }
  return null
}

const STRING = /(["'`])(\/(?!\/)(?:(?!\1)[^\\\n])*)\1/g
/** What only the page knows becomes x: `${…}` in an address, and what is added to one that ends in a slash. */
const plain = (href: string) => href.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, 'x').split('${')[0].replace(/(.)\/$/, '$1/x')
const strings = (source: string) => [...source.matchAll(STRING)].map(m => plain(m[2]))

/** The addresses in a page's code: whatever href gets (a list's `href:` too) and where the router is sent. */
const LINK = /\bhref=\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|\bhref\s*[=:]\s*(["'`])(?:(?!\1)[^\\\n])*\1|\b(?:push|replace|redirect|permanentRedirect)\(\s*(["'`])\/(?:(?!\2)[^\\\n])*\2/g
const links = (source: string) => [...source.matchAll(LINK)].flatMap(m => strings(m[0])).filter(href => !href.startsWith('/api/') && href !== '/x')

/** Links that a moved address leads on (moved-pages.ts). */
const LEADS_ON = ['infra/shared/store-core/src/components/visitor/ProductDetailClient.tsx: /legal/terms (no such policy)']

const dead = (at: string, hrefs: string[], everywhere = true) =>
  hrefs.flatMap(href => (wrong(href, everywhere) ? [`${at}: ${href} (${wrong(href, everywhere)})`] : []))

/** Every address in a built-in page's data: the link fields of its blocks. */
function linksIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(linksIn)
  if (!value || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([k, v]) => (typeof v === 'string' ? (/(?:href|url)$/i.test(k) && v.startsWith('/') ? [v] : []) : linksIn(v)))
}

describe('links of the shop', () => {
  it('knows a dead link when it sees one', () => {
    expect(PAGES.length).toBeGreaterThan(60)
    for (const href of ['/offers', '/policies/terms', '/legal/terms', '/legal/grievance', '/products?sort=latest', '/products?onSale=yes', '/products?colour=red', '/deals']) expect(wrong(href), href).not.toBeNull()
    for (const href of ['/', '/products?sort=best_sellers', '/products?onSale=1', '/legal/privacy-policy', '/categories/x?sort=x', '/account/orders#top']) expect(wrong(href), href).toBeNull()
  })

  it('has no dead one in a ready-made theme', () => {
    const at = Object.entries(STORE_TEMPLATES as Record<string, { pages: Record<string, { sections: { source: string }[] }> }>).flatMap(([style, file]) =>
      Object.entries(file.pages).flatMap(([page, p]) => p.sections.map((s, i) => ({ at: `${style} ${page}#${i + 1}`, hrefs: strings(s.source) })))
    )
    expect(at.flatMap(s => s.hrefs).length).toBeGreaterThan(100)
    expect(at.flatMap(s => dead(s.at, s.hrefs))).toEqual([])
  })

  it('has none in the built-in header, footer, packs and page templates', () => {
    const built = { nav: DEFAULT_NAV, footer: DEFAULT_FOOTER_COLUMNS, packs: [sitePacks(true), sitePacks(false)], templates: [builtInTemplates(true), builtInTemplates(false)] }
    expect(linksIn(built).length).toBeGreaterThan(20)
    expect(Object.entries(built).flatMap(([at, data]) => dead(at, linksIn(data)))).toEqual([])
  })

  it('has none in the code of the shop and the portal', () => {
    const dirs = ['infra/shared/store-core/src/components/visitor', 'infra/shared/store-core/src/components/shared', 'infra/shared/store-core/src/lib/site', 'storefront-service/src/app', 'business-service/src/app']
    const code = dirs.flatMap(d => files(join(ROOT, d))).filter(f => /\.tsx?$/.test(f) && !/\/app\/(?:api|\(vault\))\//.test(f))
    const found = code.map(f => ({ at: relative(ROOT, f), hrefs: links(readFileSync(f, 'utf8')) }))
    expect(found.flatMap(f => f.hrefs).length).toBeGreaterThan(200)
    expect(found.flatMap(f => dead(f.at, f.hrefs, false)).filter(d => !LEADS_ON.includes(d))).toEqual([])
  })

  it('names only policies the shop has in the app', () => {
    const app = ['app', 'src'].flatMap(d => files(join(ROOT, 'mobile-service/client', d))).filter(f => /\.tsx?$/.test(f))
    const found = app.flatMap(f => dead(relative(ROOT, f), links(readFileSync(f, 'utf8')).filter(href => href.startsWith('/legal/')), false))
    expect(found).toEqual([])
  })

  it('leads every moved address to a page, and any other policy to the list of them', () => {
    for (const path of ['/offers', '/legal/terms', '/policies', '/policies/shipping', '/policies/returns', '/policies/privacy', '/policies/terms', '/policies/cookies']) {
      expect(wrong(movedPage(path)!), path).toBeNull()
    }
    expect(movedPage('/policies/cookies')).toBe('/legal')
    expect(movedPage('/offers', '?utm_source=mail')).toBe('/products?onSale=1&utm_source=mail')
    expect(movedPage('/policies/terms', '?utm_source=mail')).toBe('/legal/terms-and-conditions?utm_source=mail')
    for (const path of ['/', '/products', '/offers/summer', '/policies/a/b', '/constructor']) expect(movedPage(path), path).toBeNull()
  })

  it('has no "Sort by" of a theme beside the sort menu, which names itself', () => {
    const doubled = Object.entries(STORE_TEMPLATES as Record<string, { pages: Record<string, { sections: { source: string }[] }> }>).flatMap(([style, file]) =>
      Object.entries(file.pages).flatMap(([page, p]) => p.sections.filter(s => /Sort by<\/span>\s*<SortMenu/.test(s.source)).map(() => `${style} ${page}`))
    )
    expect(doubled).toEqual([])
  })

  it("reads the themes' old words for its order and its offers", () => {
    expect(productSortKey('new')).toBe('newest')
    expect(productSortKey('best_sellers')).toBe('best_sellers')
    expect(filterOn('true')).toBe(true)
  })
})
