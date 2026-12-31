import { describe, it, expect, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'

// Full pages for made-up shops of ten trades that give only a name, a kind and a place, with what the build adds
// (the words, three services with stock pictures, questions, pictures fitting the kind; no reviews, no prices): every
// design that fits the kind shows an opening with a picture, what they sell, about, why, the questions, where to find
// them when there is an address, how to reach them, and nothing invented (no reviews, no numbers but their own).

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))

import { designSections, FULL_PAGE, kindOfBusiness, lookFit, needsOf, showcaseDesigns, type TradeKind } from '@/lib/site/themes/showcase'
import { emptyShowcaseContent, type ShowcaseBusiness, type ShowcaseContent } from '@/lib/showcase/types'
import { READING } from '@/lib/showcase/words'
import { deadLinks, drawPage, emptyPictures, factCounts, viewOf } from '../helpers/showcase-pages'

const pic = (name: string) => `https://cdn.example.com/test/${name}.webp`
const credit = { name: 'A photographer', url: 'https://example.com/who', source: 'pexels' as const, pageUrl: 'https://example.com/photo' }

const SHOPS: [string, string, string][] = [
  ['Lakshmi Sweets', 'Sweet shop', 'sweets'],
  ['Daily Crust', 'Bakery', 'bakery'],
  ['Glow Studio', 'Beauty parlour', 'salon'],
  ['Care Point', 'Medical clinic', 'clinic'],
  ['Speed Motors', 'Two wheeler service', 'garage'],
  ['Bright Minds', 'Tuition centre', 'tuition'],
  ['Swarna Jewellers', 'Jewellery shop', 'jeweller'],
  ['Builders Corner', 'Hardware store', 'hardware'],
  ['Annam Caterers', 'Caterer', 'caterer'],
  ['Fine Stitch', 'Tailor', 'tailor'],
]

/** What the build gives a shop that said only its name, kind and place (and, for half of them, an address and hours). */
function built(name: string, profession: string, kind: TradeKind, i: number): { business: ShowcaseBusiness; content: ShowcaseContent } {
  const full = i % 2 === 0
  const business: ShowcaseBusiness = { name, profession, city: 'Madurai', phone: '98765 43210', ...(full ? { address: '12 Sample Street, Example Nagar', hours: 'Mon to Sat, 9 am to 8 pm' } : {}) }
  const content: ShowcaseContent = {
    ...emptyShowcaseContent(),
    services: kind.subjects.map((s, n) => ({ title: `${kind.label} ${['classics', 'specials', 'orders'][n]}`, description: `Made with care: ${s.split(',')[0]}.`, image: pic(`${kind.id}-s${n}`), credit, ai: true })),
    faqs: [{ q: 'Do you take orders ahead?', a: 'Yes, tell us a day ahead.', ai: true }, { q: 'Can I ask for something special?', a: 'Yes, ask us.', ai: true }],
    pictures: [0, 1, 2, 3].map(n => ({ image: pic(`${kind.id}-p${n}`), alt: kind.subjects[n % 3], credit })),
    // Drawn by the current generator: its mark.
    words: { story_text: `${name} is a ${profession.toLowerCase()} in Madurai.`, why_title: 'Why people come to us', reading: READING },
  }
  return { business, content }
}

describe('full pages for shops that gave only a name, a kind and a place', () => {
  for (const [[name, profession, id], i] of SHOPS.map((s, n) => [s, n] as const))
    it(`${profession}: every fitting design shows the full page and invents nothing`, async () => {
      const kind = kindOfBusiness({ category: profession })
      expect(kind.id).toBe(id)
      const { business, content } = built(name, profession, kind, i)
      const has = needsOf(business, content)
      const designs = showcaseDesigns().filter(d => lookFit(kind, d.look) > 0 && (!d.kinds?.length || d.kinds.includes(kind.id)))
      expect(designs.length).toBeGreaterThanOrEqual(2)
      for (const d of designs) {
        const page = designSections(d, { has, fill: FULL_PAGE })
        const kinds = page.map(v => v.kind)
        for (const k of ['opening', 'services', 'story', 'why', 'questions', 'contact'] as const) expect(kinds, `${d.id} lacks ${k}`).toContain(k)
        const { root, shown } = await drawPage(page.map(v => v.source), viewOf(business, content))
        const at = (k: string) => kinds.indexOf(k as never)
        expect(shown[at('opening')] && !!root.children[at('opening')]?.querySelector('img'), `${d.id}: opening without a picture`).toBe(true)
        for (const k of ['services', 'story', 'why', 'contact']) expect(shown[at(k)], `${d.id}: ${k} empty`).toBe(true)
        if (at('reviews') >= 0) expect(shown[at('reviews')], `${d.id}: reviews without reviews`).toBe(false)
        const seen = root.cloneNode(true) as HTMLElement
        for (const el of seen.querySelectorAll('style, script, [aria-hidden="true"]')) el.remove()
        const text = seen.textContent ?? ''
        for (const s of content.services) expect(text, d.id).toContain(s.title)
        expect(deadLinks(root), d.id).toEqual([])
        expect(emptyPictures(root), d.id).toEqual([])
        const facts = factCounts(root, business)
        if (business.hours) expect(facts.hours, `${d.id}: hours`).toBe(1)
        if (business.address) expect(facts.address, `${d.id}: where to find them`).toBe(1)
        // No number but their own: phone, address, hours, the year in the footer.
        const rest = [businessPhone(business), business.address, business.hours].reduce<string>((t, own) => (own ? t.split(own).join(' ') : t), text).replace(/©\s*\d{4}|\b20\d\d\b/g, ' ')
        expect(notCounting((rest.match(/\d+/g) ?? []).map(Number)), `${d.id}: invented numbers in ${(rest.match(/\d+/g) ?? []).join(' ')}`).toEqual([])
        expect(text, d.id).not.toMatch(/★|\bstars?\b|\breviews?\b|\byears?\b|₹/i)
      }
    })
})

/** Numbers that are not counting runs from one (1 2 3, a list's or steps' order): a gap as in 01 02 05 06 is one too. */
function notCounting(nums: number[]): number[] {
  let prev = 0
  return nums.filter(n => {
    const ok = n === 1 || n === prev + 1
    prev = ok ? n : prev
    return !ok
  })
}

const businessPhone = (b: ShowcaseBusiness) => b.phone ?? ''
