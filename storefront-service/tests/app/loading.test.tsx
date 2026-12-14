import { describe, it, expect, vi } from 'vitest'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

vi.mock('@/lib/site/code/parts/product', () => ({}))
vi.mock('@/lib/site/code/parts/listing', () => ({}))
vi.mock('@/lib/site/code/parts/cart', () => ({}))
vi.mock('@/lib/site/code/parts/checkout', () => ({}))
vi.mock('@/lib/site/code/parts/chrome', () => ({}))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), withTransaction: vi.fn() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))
const { loadSitePage } = vi.hoisted(() => ({ loadSitePage: vi.fn() }))
vi.mock('@/lib/site/page', () => ({ loadSitePage }))

import { checkSection } from '@/lib/site/code/compile'
import ContactLoading from '@storefront/app/(marketing)/contact/loading'
import CartLoading from '@storefront/app/(storefront)/cart/loading'

type B = { id: string; type: string; props: Record<string, unknown> }
const published = (blocks: B[]) => ({
  doc: { schemaVersion: 1, blocks: Object.fromEntries(blocks.map(b => [b.id, { ...b, v: 1 }])), order: blocks.map(b => b.id) },
  surface: 'web',
  selectable: false,
  title: null,
})
const html = async (loading: () => Promise<ReactNode>) => renderToStaticMarkup(createElement('div', null, await loading()))

describe('storefront loading screens', () => {
  it("draw the AI design's skeleton when the published page has one, else their own", async () => {
    const r = checkSection('export default function Section() { return <h2 className="text-3xl">Our story</h2> }', { page: 'contact' })
    if (!r.ok) throw new Error(JSON.stringify(r.issues))
    const section: B = { id: 'a', type: 'code_section', props: { compiled: { id: r.id, ast: r.ast, classes: r.classes, css: '', components: [] } } }

    loadSitePage.mockResolvedValueOnce(published([section]))
    const studio = await html(ContactLoading)
    expect(loadSitePage).toHaveBeenCalledWith({ audience: 'store', page: 'contact' })
    expect(studio).toContain(`data-code-section="${r.id}"`)
    expect(studio).not.toContain('How can we help?')

    // A page built from blocks, or none: the route's own skeleton.
    loadSitePage.mockResolvedValueOnce(published([{ id: 'b', type: 'rich_text', props: {} }]))
    expect(await html(ContactLoading)).toContain('How can we help?')
    loadSitePage.mockResolvedValueOnce(null)
    expect(await html(ContactLoading)).toContain('How can we help?')

    // A design that kept the page's own block shows the route's skeleton for it there.
    loadSitePage.mockResolvedValueOnce(published([section, { id: 'c', type: 'cart_main', props: {} }]))
    const cart = await html(CartLoading)
    expect(cart).toContain(`data-code-section="${r.id}"`)
    expect(cart.indexOf('Shopping Cart')).toBeGreaterThan(cart.indexOf('data-code-section'))
  })

  // A loading.tsx is a Suspense boundary: React then sends its skeleton as the visible HTML and the page in a hidden
  // div, so a crawler that does not run scripts sees an empty template on every page.
  it('are left out of the pages crawlers index', () => {
    const app = join(__dirname, '..', '..', 'src', 'app')
    const indexed = [
      '(marketing)/(home)', '(marketing)/about', '(marketing)/support', '(marketing)/legal', '(marketing)/legal/[slug]', '(marketing)/p/[slug]',
      '(storefront)/products/(index)', '(storefront)/products/[slug]', '(storefront)/categories/(index)', '(storefront)/categories/[slug]',
      '(storefront)/brands/(index)', '(storefront)/brands/[slug]',
    ]
    for (const route of indexed) {
      expect(existsSync(join(app, route, 'page.tsx')), route).toBe(true)
      expect(existsSync(join(app, route, 'loading.tsx')), route).toBe(false)
    }
  })
})
