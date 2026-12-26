import { describe, it, expect, vi } from 'vitest'
import { cloneElement, createElement, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// Headings over nothing: one design is worn by every store, so its "Follow along" or "Shoppers say" goes with the
// profiles or the reviews a store doesn't have. What says something by itself stays, and so does every word in the editor.

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))
// The chrome's own controls need the shop's contexts.
vi.mock('@/components/visitor/site/code/parts/chrome/client', () => ({
  AccountLinkPart: () => null,
  AnnouncementTextPart: () => null,
  CartIconPart: () => null,
  MenuButtonPart: () => null,
  NewsletterFormPart: () => createElement('form'),
  SearchBoxPart: () => createElement('form'),
}))

import { SHOWCASE_TEMPLATES, STORE_TEMPLATES } from '@/lib/site/themes/templates/index'
import { compileSection } from '@/lib/site/code/compile'
import CodeSection from '@/components/visitor/site/code/CodeSection'
import { Resolve } from '@/components/visitor/site/code/interpret'
import { wordsOverNothing } from '@/components/visitor/site/code/over-nothing'
import { studioPageOf } from '@/lib/site/studio/showcase'
import { sampleSiteData, type SampleCatalog, type SiteData } from '@/lib/site/data'

type Page = Parameters<typeof compileSection>[1]['page']

const catalog: SampleCatalog = {
  store: { name: 'Loom', tagline: 'Handwoven sarees' },
  categories: [{ slug: 'sarees', name: 'Sarees' }],
  brands: [],
  products: [{ slug: 'red', name: 'Red saree', price: 1299, category: 'sarees' }],
  reviews: [],
}
const REVIEWS = [{ productSlug: 'red', rating: 5, comment: 'Beautiful weave and colour.', author: 'Asha K.' }]
/** A live store (not the studio's sample one, which shows stand-ins). */
const shop = (has: { reviews?: boolean; profiles?: boolean } = {}): SiteData => {
  const data = sampleSiteData({ ...catalog, reviews: has.reviews ? REVIEWS : [] })
  return { ...data, sample: false, store: async () => ({ ...(await data.store()), socials: has.profiles ? { instagram: 'https://instagram.com/loom' } : {} }) }
}

async function resolve(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolve))
  if (!isValidElement(node)) return node
  if (node.type === Resolve) return resolve(await (node.props as { promise: Promise<ReactNode> }).promise)
  const kids = (node.props as { children?: ReactNode }).children
  if (kids === undefined) return node
  return cloneElement(node, { children: Array.isArray(kids) ? await Promise.all(kids.map(resolve)) : await resolve(kids) } as never)
}

async function section(source: string, page: Page) {
  const r = await compileSection(source, { page })
  if (!r.ok) throw new Error(JSON.stringify(r.issues))
  return r.section
}

/** What a section says in a store, null when it leaves itself out. */
async function says(source: string, data: SiteData, opts: { page?: Page; always?: boolean; preview?: boolean } = {}): Promise<string | null> {
  const page = opts.page ?? 'home'
  const el = await CodeSection({ section: await section(source, page), page, data, always: opts.always, preview: opts.preview })
  if (!el) return null
  const html = renderToStaticMarkup(createElement('div', null, await resolve(el)))
  return html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}
const jsx = (s: string) => `export default function Section() {\n  return (\n    ${s}\n  )\n}\n`

const SHELF = `<div><p>Most loved</p><Products query={{ limit: 1 }}>{p => <span>{p.name}</span>}</Products></div>`
const footer = (group: string) => jsx(`<footer><Store>{s => <p>© {s.year}</p>}</Store><div>${group}</div></footer>`)

describe('words over an empty list', () => {
  it.each<[string, string, RegExp]>([
    ['a label over the profiles goes', footer(`<span>Follow along</span><SocialLinks />`), /^© \d+$/],
    ['so do a heading and its line', footer(`<h3>Come say hello</h3><p>New arrivals, <em>first</em> on our pages.</p><div><SocialLinks /></div>`), /^© \d+$/],
    ['a sentence with no heading says something by itself', footer(`<p>Good things, sent your way with warmth.</p><SocialLinks />`), /with warmth\.$/],
    ["the store's own name stays", footer(`<Store>{s => <h3>{s.name}</h3>}</Store><SocialLinks />`), /Loom$/],
    ['a link beside the words keeps them', footer(`<h3>Find us</h3><Link href="/contact">Write to us</Link><SocialLinks />`), /Find us Write to us$/],
    ['so does a form', footer(`<h3>Stay in touch</h3><NewsletterForm /><SocialLinks />`), /Stay in touch$/],
  ])('%s', async (_name, source, expected) => {
    expect(await says(source, shop(), { page: 'footer' })).toMatch(expected)
  })

  it("leaves the words in the header's own bar", async () => {
    const bar = (inside: string) => jsx(`<header><div>${inside}</div><Logo /></header>`)
    expect(await says(bar(`<span>Woven by hand</span><SocialLinks />`), shop(), { page: 'header', always: true })).toMatch(/^Woven by hand/)
  })

  it('shows them again with the first profile', async () => {
    expect(await says(footer(`<span>Follow along</span><SocialLinks />`), shop({ profiles: true }), { page: 'footer' })).toContain('Follow along')
  })

  it('leaves every word in the editor, where it can be changed', async () => {
    expect(await says(footer(`<span>Follow along</span><SocialLinks />`), shop(), { page: 'footer', preview: true, always: true })).toContain('Follow along')
  })
})

describe('a band of reviews without a review', () => {
  const band = (inside: string) => jsx(`<section>${inside}</section>`)
  it.each<[string, string, string | null]>([
    ['goes with the products it shows beside them', band(`<div><p>Kind words</p><h2>In their own words</h2></div><Reviews />${SHELF}<Link href="/products">See all</Link>`), null],
    ['goes when they stand under a second label', band(`<h2>In their own words</h2><div><span>Verified shoppers</span><Reviews /></div>${SHELF}`), null],
    ['goes when its title stands in their own column', band(`${SHELF}<div><h2>Kind words</h2><Link href="/products">See all</Link><Reviews /></div>`), null],
    ['only leaves them out below the title of something else', band(`<h2>Fresh from the loom</h2>${SHELF}<div><h3>Shoppers say</h3><Reviews /></div>`), 'Fresh from the loom Most loved Red saree'],
    ['stays with the points it makes itself', band(`<h2>Why shop with us</h2><ul><li>Woven by hand</li></ul><Reviews /><NewsletterForm />`), 'Why shop with us Woven by hand'],
    ["stays under the page's own title", band(`<h1>Sarees for every day</h1><Link href="/products">Shop now</Link><Reviews /><NewsletterForm />`), 'Sarees for every day Shop now'],
    ['stays when it shows one quote beside something else', band(`<h2>Sarees for every day</h2><Link href="/products">Shop now</Link><Reviews limit={1} /><NewsletterForm />`), 'Sarees for every day Shop now'],
    ['only leaves them out of a section with a second topic', band(`<div><h2>Shoppers say</h2><Reviews /></div><div><h2>Visit us</h2><NewsletterForm /></div>`), 'Visit us'],
  ])('%s', async (_name, source, expected) => {
    expect(await says(source, shop())).toBe(expected)
  })

  it('is whole with one review, and as the first thing on a page', async () => {
    const source = band(`<h2>In their own words</h2><Reviews />${SHELF}`)
    expect(await says(source, shop({ reviews: true }))).toMatch(/^In their own words .*Beautiful weave and colour\..* Most loved Red saree$/)
    expect(await says(source, shop(), { always: true })).toBe('In their own words Most loved Red saree')
  })

  it('costs nothing where every list has something', () => {
    expect(wordsOverNothing({ t: 'text', value: 'Follow along' }, new Set())).toBe(false)
  })
})

describe('the ready-made themes', () => {
  type Template = { pages: Record<string, { sections: { label: string; source: string }[] }> }
  const sections = [STORE_TEMPLATES, SHOWCASE_TEMPLATES].flatMap(set =>
    Object.entries(set as Record<string, Template>).flatMap(([style, file]) =>
      Object.entries(file.pages).flatMap(([key, p]) => p.sections.map(s => ({ name: `${style} ${key} "${s.label}"`, source: s.source, page: (key === 'showcase:home' ? 'showcase' : studioPageOf(key)) as Page })))
    )
  )
  const bands = sections.filter(s => s.source.includes('<Reviews'))
  const footers = sections.filter(s => s.page === 'footer' && s.source.includes('<SocialLinks'))

  it('has both to check', () => {
    expect(bands.length).toBeGreaterThanOrEqual(8)
    expect(footers.length).toBeGreaterThanOrEqual(5)
  })

  it('no band of reviews stands there without a review', async () => {
    for (const s of bands) {
      const draw = async (data: SiteData) => CodeSection({ section: await section(s.source, s.page), page: s.page, data })
      expect(await draw(shop()), s.name).toBeNull()
      expect(await draw(shop({ reviews: true })), s.name).not.toBeNull()
    }
  }, 60_000)

  it('no footer calls out profiles the store does not have', async () => {
    const CALL = /Follow along|Say hi\b|Come say hello|on our pages/
    for (const s of footers) {
      const [without, withOne] = await Promise.all([shop(), shop({ profiles: true })].map(data => says(s.source, data, { page: s.page, always: true })))
      expect(without, s.name).not.toMatch(CALL)
      expect(without, s.name).toContain('Loom')
      expect(withOne, s.name).toMatch(CALL)
    }
  }, 60_000)
})
