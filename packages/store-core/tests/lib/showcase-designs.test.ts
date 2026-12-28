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
import { DATA, LITTLE, LITTLE_CONTENT, RICH, RICH_CONTENT, deadLinks, drawPage, factCounts, halfRows, viewOf } from '../helpers/showcase-pages'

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

  it('knows no design it was not given', async () => {
    expect(await designPage('nope', { has: [] })).toBeNull()
    expect(versionOf({ props: { version: 'glass/nope' } })).toBeNull()
    expect(versionOf(null)).toBeNull()
  })
})

/** Sentences of more than 30 characters a reader meets twice, but the name (a running strip's copies are hidden). */
function twice(root: HTMLElement, name: string): string[] {
  const seen = new Map<string, number>()
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const text = (n.textContent ?? '').trim()
    if (text.length <= 30 || text === name || n.parentElement?.closest('[aria-hidden="true"], form, details > div, [hidden]')) continue
    seen.set(text, (seen.get(text) ?? 0) + 1)
  }
  return [...seen].filter(([, k]) => k > 1).map(([t]) => t)
}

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
        if (!has.includes('photo')) expect(root.querySelectorAll('[data-picture-fallback]').length, `${at}: empty picture place`).toBe(0)
        expect(halfRows(root), `${at}: half-empty rows`).toEqual([])
        for (const [fact, n] of Object.entries(factCounts(root, business))) expect(n, `${at}: ${fact} twice`).toBeLessThanOrEqual(1)
        expect(twice(root, business.name), `${at}: said twice`).toEqual([])
        expect(root.querySelector('#contact'), `${at}: contact`).not.toBeNull()
      }
    }, 120_000)
})
