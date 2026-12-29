import { describe, it, expect } from 'vitest'
import { bareFaqs, STARTER_QUESTIONS, starterFaqs, starterFill } from '@/lib/showcase/starter'
import { emptyShowcaseContent, type ShowcaseBusiness } from '@/lib/showcase/types'

// The questions every business gets, answered with the ways to reach it: what an outreach sketch shows on its first
// link without AI, which a design's own questions then replace, and never on a page in another language.

const B = { name: 'Lens & Light', email: 'hello@example.com' } as ShowcaseBusiness
const OWN = { q: 'Do you travel for weddings?', a: 'Yes, across the state.' }
const fill = (faqs: unknown[], b: ShowcaseBusiness = B, suggested: { q: string; a: string; ai: true }[] = []) =>
  starterFill({ ...emptyShowcaseContent(), services: [{ title: 'Portraits' }], faqs: faqs as never }, { services: [], faqs: suggested }, b)

describe('the questions every business gets', () => {
  it('are answered with the ways to reach it and nothing else', () => {
    expect(starterFaqs(B)).toEqual([
      { q: STARTER_QUESTIONS[0], a: 'Email us or leave your details in the form on this page, and we will get back to you.', ai: true },
      { q: STARTER_QUESTIONS[1], a: 'Yes: email us or leave your details in the form on this page, and tell us what you need.', ai: true },
    ])
  })

  it('are bare only while nobody changed them and nothing else stands beside them', () => {
    expect(bareFaqs(starterFaqs(B))).toBe(true)
    expect(bareFaqs([])).toBe(false)
    expect(bareFaqs([{ ...starterFaqs(B)[0], ai: false }])).toBe(false)
    expect(bareFaqs([...starterFaqs(B), { ...OWN, ai: true }])).toBe(false)
  })

  it("make way for a design's questions and follow a new way to reach them; the owner's stay", () => {
    const made = { q: 'Do you shoot outdoors?', a: 'Yes, tell us the place.', ai: true as const }
    expect(fill(starterFaqs(B), B, [made]).faqs).toEqual([made, ...starterFaqs(B)])
    expect(fill(starterFaqs(B)).faqs).toBeUndefined()
    const phone = { ...B, phone: '+91 90000 00000' }
    expect(fill(starterFaqs(B), phone).faqs).toEqual(starterFaqs(phone))
    expect(fill([OWN], B, [made]).faqs).toBeUndefined()
  })

  it('go from a page in another language, with nothing English in their place', () => {
    const ta = { ...B, language: 'ta' }
    expect(fill(starterFaqs(B), ta).faqs).toEqual([])
    expect(fill([], ta).faqs).toBeUndefined()
  })
})
