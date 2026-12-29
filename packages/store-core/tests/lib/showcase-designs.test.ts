import { describe, it, expect, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'

// The ready-made Showcase designs as whole pages: each design is sound (its own look's versions, header first, footer
// last, a contact section), keeps to what a business has (swaps or drops what it cannot fill, shows each fact once),
// takes the owner's choices, builds a valid page doc, and draws for five kinds of business with one h1, no dead link,
// no empty picture place, no half-empty row, no fact twice and no sentence twice.

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))

import { designPage, designSections, needsOf, showcaseDesign, showcaseDesigns, showcaseVersion, versionOf, versionsFor, KEPT_KINDS, NEEDS, SECTION_KINDS } from '@/lib/site/themes/showcase'
import { SHOWCASE_APPROACHES } from '@/lib/site/studio/plan-showcase'
import { SHOWCASE_TRADES } from '@/lib/showcase/words'
import { DATA, LITTLE, LITTLE_CONTENT, RICH, RICH_CONTENT, deadLinks, drawPage, emptyPictures, factCounts, halfRows, saidTwice, viewOf } from '../helpers/showcase-pages'
import { monogram } from '@/lib/site/monogram'

const DESIGNS = showcaseDesigns()

describe('the designs', () => {
  it('are fewer than fifty, four a look at most, each id once', () => {
    expect(DESIGNS.length).toBeGreaterThanOrEqual(12)
    expect(DESIGNS.length).toBeLessThan(50)
    expect(new Set(DESIGNS.map(d => d.id)).size).toBe(DESIGNS.length)
    const perLook = DESIGNS.reduce<Record<string, number>>((m, d) => ({ ...m, [d.look]: (m[d.look] ?? 0) + 1 }), {})
    for (const n of Object.values(perLook)) expect(n).toBeLessThanOrEqual(4)
  })

  for (const d of DESIGNS)
    it(`${d.id}: its own look's versions, header first, opening next, contact, footer last`, () => {
      const versions = d.sections.map(id => showcaseVersion(id))
      expect(versions.every(Boolean), 'unknown version').toBe(true)
      const kinds = versions.map(v => v!.kind)
      expect(versions.every(v => v!.look === d.look)).toBe(true)
      expect(kinds[0]).toBe('header')
      expect(kinds[1]).toBe('opening')
      expect(kinds.at(-1)).toBe('footer')
      expect(kinds).toContain('contact')
      expect(new Set(kinds).size, 'a kind twice').toBe(kinds.length)
      expect(SHOWCASE_APPROACHES.map(a => a.id as string)).toContain(d.plan)
      expect(d.trades.every(t => (SHOWCASE_TRADES as readonly string[]).includes(t))).toBe(true)
      expect(d.needs.every(n => (NEEDS as readonly string[]).includes(n))).toBe(true)
      expect(d.name.length).toBeGreaterThan(0)
    })

  it('differ within a look in their opening, services and reviews', () => {
    const looks = [...new Set(DESIGNS.map(d => d.look))]
    for (const look of looks) {
      const mine = DESIGNS.filter(d => d.look === look)
      const of = (kind: string) => mine.map(d => d.sections.find(s => s.startsWith(`${look}/${kind}.`)))
      expect(new Set(of('opening')).size, `${look} openings`).toBe(mine.length)
      expect(new Set(of('services')).size, `${look} services`).toBeGreaterThan(1)
      expect(new Set(of('reviews')).size, `${look} reviews`).toBeGreaterThan(1)
      // No two show their services and their reviews the same way.
      const pairs = of('services').map((s, i) => `${s} ${of('reviews')[i]}`)
      expect(new Set(pairs).size, `${look} services with reviews`).toBe(mine.length)
    }
  })
})

describe('what a business has', () => {
  it('reads the needs from the page it would show', () => {
    expect(needsOf(RICH, RICH_CONTENT).sort()).toEqual(['hours', 'map', 'numbers2', 'photo', 'photos3', 'prices', 'rating', 'reviews2', 'services3', 'story', 'work3'])
    expect(needsOf(LITTLE, LITTLE_CONTENT)).toEqual([])
    expect(needsOf({ name: 'A' }, { ...LITTLE_CONTENT, words: { story_text: 'Our own story, told in a few words.' } })).toEqual(['story'])
  })
})

describe('a design kept to what a business has', () => {
  it('keeps every section when it has everything', () => {
    for (const d of DESIGNS) expect(designSections(d, { has: needsOf(RICH, RICH_CONTENT) }).map(v => v.id)).toEqual(d.sections)
  })

  it('swaps a section it cannot fill for one of its kind, and drops one with none', () => {
    const d = showcaseDesign('glass-portfolio')!
    const ids = designSections(d, { has: [] }).map(v => v.id)
    expect(ids).not.toContain('glass/opening.photo')
    expect(ids.some(id => id.startsWith('glass/opening.'))).toBe(true)
    expect(ids.some(id => id.startsWith('glass/work.'))).toBe(false)
    expect(ids).toContain('glass/reviews.single')
    for (const id of ids) expect(showcaseVersion(id)!.needs).toEqual([])
  })

  it('never drops the header, the opening or the contact section', () => {
    for (const d of DESIGNS) {
      const kinds = designSections(d, { has: [], hide: [...SECTION_KINDS] }).map(v => v.kind)
      expect(kinds).toEqual(KEPT_KINDS.filter(k => d.sections.some(s => showcaseVersion(s)!.kind === k)))
    }
  })

  it('shows each fact once, whatever it has', () => {
    const sets = DATA.map(([, b, c]) => needsOf(b, c))
    for (const d of DESIGNS)
      for (const has of sets) {
        const facts = designSections(d, { has }).flatMap(v => v.facts)
        expect(new Set(facts).size, `${d.id} ${has.join(',')}`).toBe(facts.length)
      }
  })

  it("takes the owner's version of a kind, and adds a kind the design lacks in its place", () => {
    const d = showcaseDesign('glass-local')!
    const has = needsOf(RICH, RICH_CONTENT)
    const ids = designSections(d, { has, use: { opening: 'glass/opening.centered', steps: 'glass/steps.three' } }).map(v => v.id)
    expect(ids[1]).toBe('glass/opening.centered')
    const kinds = ids.map(id => showcaseVersion(id)!.kind)
    expect(kinds).toContain('steps')
    expect(kinds.indexOf('steps')).toBeGreaterThan(kinds.indexOf('reviews'))
    expect(kinds.indexOf('steps')).toBeLessThan(kinds.indexOf('questions'))
    // another look's version, or one whose needs fail, is not taken
    expect(designSections(d, { has: [], use: { opening: 'minimalist/opening.type' } })[1].look).toBe('glass')
    expect(designSections(d, { has: [], use: { work: 'glass/work.mosaic' } }).some(v => v.kind === 'work')).toBe(false)
  })

  it('puts the richest version it can fill first', () => {
    const all = versionsFor('glass', 'opening', needsOf(RICH, RICH_CONTENT))
    expect(all.length).toBeGreaterThan(1)
    expect(all[0].needs.length).toBeGreaterThanOrEqual(all.at(-1)!.needs.length)
    expect(versionsFor('glass', 'opening', []).every(v => v.needs.length === 0)).toBe(true)
  })
})

describe('a design as a page doc', () => {
  it('builds valid blocks that know their version', async () => {
    const doc = await designPage('minimalist-practical', { has: needsOf(RICH, RICH_CONTENT) })
    expect(doc).not.toBeNull()
    const blocks = doc!.order.map(id => doc!.blocks[id])
    expect(blocks.map(b => versionOf(b)?.id)).toEqual(showcaseDesign('minimalist-practical')!.sections)
    for (const b of blocks) expect((b.props as { compiled?: unknown }).compiled).toBeTruthy()
    const again = await designPage('minimalist-practical', { has: needsOf(RICH, RICH_CONTENT) })
    expect(again!.order).not.toEqual(doc!.order)
  }, 60_000)

  for (const d of DESIGNS)
    it(`${d.id}: keeps every section of a full business through the page check`, async () => {
      const has = needsOf(RICH, RICH_CONTENT)
      const doc = await designPage(d.id, { has })
      expect(doc!.order.map(id => versionOf(doc!.blocks[id])?.id)).toEqual(designSections(d, { has }).map(s => s.id))
    }, 120_000)

  it('knows no design it was not given', async () => {
    expect(await designPage('nope', { has: [] })).toBeNull()
    expect(versionOf({ props: { version: 'glass/nope' } })).toBeNull()
    expect(versionOf(null)).toBeNull()
  })
})

describe('every design drawn', () => {
  for (const d of DESIGNS)
    it(`${d.id}: rich, very little, no photo, very long words and abroad`, async () => {
      for (const [kind, business, content] of DATA) {
        const has = needsOf(business, content)
        const sources = designSections(d, { has }).map(v => v.source)
        const { root } = await drawPage(sources, viewOf(business, content))
        const at = `${d.id} with ${kind}`
        expect(root.querySelectorAll('h1').length, `${at}: one h1`).toBe(1)
        expect(deadLinks(root), `${at}: dead links`).toEqual([])
        expect(emptyPictures(root), `${at}: empty picture place`).toEqual([])
        expect(halfRows(root), `${at}: half-empty rows`).toEqual([])
        for (const [fact, n] of Object.entries(factCounts(root, business))) expect(n, `${at}: ${fact} twice`).toBeLessThanOrEqual(1)
        expect(saidTwice(root, business.name), `${at}: said twice`).toEqual([])
        expect(root.querySelector('#contact'), `${at}: contact`).not.toBeNull()
      }
    }, 120_000)
})

describe('a gallery under an opening with a picture', () => {
  const has = needsOf(RICH, RICH_CONTENT)

  it('leaves out the work the opening shows, and only then', () => {
    let skipped = 0
    for (const d of DESIGNS) {
      const page = designSections(d, { has })
      const work = page.find(v => v.kind === 'work')
      if (!work) continue
      const picture = /<BusinessPicture\b/.test(page.find(v => v.kind === 'opening')!.source)
      expect(work.source.includes('skipFirst={'), d.id).toBe(picture)
      if (picture) skipped++
    }
    expect(skipped).toBeGreaterThan(0)
  })

  it('draws without the first picture while three or more remain', async () => {
    const source = (skip: number) => `export default function Section() { return (<section id="work"><Work limit={7} skipFirst={${skip}}>{w => <Image src={w.image} alt={w.title} aspect="1:1" />}</Work></section>) }`
    const pictures = async (skip: number, content = RICH_CONTENT) => [...(await drawPage([source(skip)], viewOf(RICH, content))).root.querySelectorAll('img')].map(i => i.getAttribute('src') ?? '')
    const first = (list: string[]) => list.filter(s => s.includes('/work1.')).length
    const all = await pictures(0)
    expect(first(all)).toBe(1)
    const rest = await pictures(1)
    expect(first(rest)).toBe(0)
    expect(rest).toHaveLength(all.length - 1)
    expect(await pictures(1, { ...RICH_CONTENT, work: RICH_CONTENT.work!.slice(0, 3) })).toHaveLength(3)
  })
})

describe('every service, question and review can be read', () => {
  const nr = (i: number) => String(i + 1).padStart(2, '0')
  const MANY = {
    ...RICH_CONTENT,
    services: Array.from({ length: 14 }, (_, i) => ({ title: `Service ${nr(i)}`, description: 'Done with care.' })),
    faqs: Array.from({ length: 13 }, (_, i) => ({ q: `Question ${nr(i)}?`, a: 'Yes, gladly.' })),
    reviews: Array.from({ length: 9 }, (_, i) => ({ name: `Client ${nr(i)}`, quote: `Quote ${nr(i)} on the work.`, rating: i % 3 === 2 ? 3 : 5 })),
  }

  it('shows a grid\'s first ones and the rest under "Show all", a list all at once', async () => {
    const section = (part: string) => `export default function Section() { return (<section id="services">${part}</section>) }`
    const grid = (await drawPage([section('<Services limit={3} />')], viewOf(RICH, MANY))).root
    expect(grid.querySelector('details summary')?.textContent).toContain('Show all (14)')
    expect(grid.querySelectorAll('article')).toHaveLength(14)
    expect(grid.querySelectorAll('details article')).toHaveLength(11)
    const list = (await drawPage([section('<Services layout="list" limit={3} />')], viewOf(RICH, MANY))).root
    expect(list.querySelector('details')).toBeNull()
    expect(list.querySelectorAll('article')).toHaveLength(14)
    // The reviews a version features come first; those under its lowest rating follow under "Show all".
    const reviews = (await drawPage([section('<Testimonials limit={1} minRating={4} />')], viewOf(RICH, MANY))).root
    const more = reviews.querySelector('details')?.textContent ?? ''
    expect(more).toContain('Quote 03 on the work.')
    expect(more).not.toContain('Quote 01 on the work.')
    expect(reviews.textContent).toContain('Quote 01 on the work.')
  })

  it('in every design, with more than any version shows at first', async () => {
    const has = needsOf(RICH, MANY)
    for (const d of DESIGNS) {
      const page = designSections(d, { has })
      const text = (await drawPage(page.map(v => v.source), viewOf(RICH, MANY))).root.textContent ?? ''
      const shown = (kind: string, all: string[]) => (page.some(v => v.kind === kind) ? all.filter(s => !text.includes(s)) : [])
      expect(shown('services', MANY.services.map(s => s.title)), `${d.id}: services`).toEqual([])
      expect(shown('questions', MANY.faqs.map(f => f.q)), `${d.id}: questions`).toEqual([])
      expect(shown('reviews', MANY.reviews.map(r => r.quote)), `${d.id}: reviews`).toEqual([])
    }
  }, 300_000)
})

describe('the mark and the map', () => {
  const LINK = 'https://maps.google.com/?q=18.5204,73.8567'
  const MAPPED = { ...RICH, mapUrl: LINK, mapPin: { from: LINK, lat: 18.5204, lng: 73.8567 } }
  const marks = (el: Element | null) => [...(el?.querySelectorAll('svg[viewBox="0 0 64 64"] text') ?? [])].map(x => x.textContent)
  const draw = async (d: (typeof DESIGNS)[number], business: typeof RICH) => (await drawPage(designSections(d, { has: needsOf(business, RICH_CONTENT) }).map(v => v.source), viewOf(business, RICH_CONTENT))).root

  it('shows the two letters wherever a design shows a mark and there is no logo, the logo where there is one', async () => {
    for (const d of DESIGNS) {
      const root = await draw(d, RICH)
      expect(marks(root.querySelector('header')), `${d.id}: header`).toEqual([monogram(RICH.name)])
      expect(designSections(d, { has: needsOf(RICH, RICH_CONTENT) }).filter(v => /\bb\.initial\b/.test(v.source)).map(v => v.id), `${d.id}: one letter`).toEqual([])
      expect(marks((await draw(d, { ...RICH, logo: '/uploads/logo.png' })).querySelector('header')), `${d.id}: logo`).toEqual([])
    }
  }, 300_000)

  it('shows the map once where the place is known, in the visit or contact section, in place of its directions link', async () => {
    for (const d of DESIGNS) {
      const root = await draw(d, MAPPED)
      const maps = [...root.querySelectorAll('iframe[src*="google.com/maps"]')]
      expect(maps.length, `${d.id}: one map`).toBe(1)
      const home = maps[0].closest('#visit, #contact')
      expect(home, `${d.id}: where`).not.toBeNull()
      expect([...home!.querySelectorAll('a')].filter(a => /directions/i.test(a.textContent ?? '')).length, `${d.id}: directions`).toBe(1)
      const plain = await draw(d, RICH)
      expect(plain.querySelector('iframe'), `${d.id}: no map without the place`).toBeNull()
      if (home!.id === 'visit') expect(plain.querySelector('#visit')?.textContent, `${d.id}: the visit without a map`).toContain(RICH.address)
      const sources = designSections(d, { has: needsOf(MAPPED, RICH_CONTENT) }).map(v => v.source)
      expect(sources.filter(s => s.includes('<BusinessMap')).length, `${d.id}: one section draws it`).toBe(1)
    }
  }, 300_000)
})
