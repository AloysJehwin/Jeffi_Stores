import { describe, it, expect } from 'vitest'
import { parsePastedReviews } from '@/lib/showcase/reviews-paste'
import { initialsOf, testimonialViews } from '@/lib/showcase/views'
import { cleanFacts, factStats, isFactLabel, OTHER_SOURCE } from '@/lib/site/studio/facts'
import { emptyShowcaseContent } from '@/lib/showcase/types'
import { cleanContent } from '@/lib/showcase/clean'
import { needsOf } from '@/lib/site/themes/showcase/needs'

// Reviews pasted as text: name, stars, date and source as given, words unchanged, nothing made up.

const GOOGLE = `Google reviews
4.6
★★★★★
238 reviews

Asha Raman
Local Guide · 23 reviews · 5 photos
★★★★★ 2 months ago
Lovely candid photos, the team was patient with everyone.
Like
Share

Vikram S
3 reviews
a year ago
Albums came on time.
Response from the owner a year ago
Thank you Vikram!`

const LISTING = `4.4 ★ 1,024 Ratings
Meena K
5.0
12 Mar 2024
Very good service and on time delivery
Ravi
4.0
02 Jan 2024
Good`

const TYPED = `"Beautiful wedding album" – Sneha, Google ★★★★★
Arun (Justdial, 4/5): Quick and friendly.
Deepa: The best studio in town.
Lovely people, would go again.`

describe('parsePastedReviews', () => {
  it('reads a copy of Google reviews: names, stars only where given, dates, the source, no owner reply', () => {
    const r = parsePastedReviews(GOOGLE)
    expect(r.rating).toEqual({ rating: 4.6, count: 238, source: 'Google' })
    expect(r.reviews).toEqual([
      { name: 'Asha Raman', quote: 'Lovely candid photos, the team was patient with everyone.', rating: 5, date: '2 months ago', source: 'Google' },
      { name: 'Vikram S', quote: 'Albums came on time.', date: 'a year ago', source: 'Google' },
    ])
  })

  it('reads a listing’s copy, and names no source the text does not', () => {
    const r = parsePastedReviews(LISTING)
    expect(r.rating).toEqual({ rating: 4.4, count: 1024 })
    expect(r.reviews).toEqual([
      { name: 'Meena K', quote: 'Very good service and on time delivery', rating: 5, date: '12 Mar 2024' },
      { name: 'Ravi', quote: 'Good', rating: 4, date: '02 Jan 2024' },
    ])
  })

  it('reads typed lines, and makes no review of words without a name', () => {
    const r = parsePastedReviews(TYPED)
    expect(r.rating).toBeUndefined()
    expect(r.reviews).toEqual([
      { name: 'Sneha', quote: 'Beautiful wedding album', rating: 5, source: 'Google' },
      { name: 'Arun', quote: 'Quick and friendly.', rating: 4, source: 'Justdial' },
      { name: 'Deepa', quote: 'The best studio in town.' },
    ])
  })

  it('keeps a review’s words in its own language and script', () => {
    const r = parsePastedReviews('முருகன்\n★★★★☆\n3 மாதங்கள் முன்பு\nமிகவும் நல்ல சேவை, நன்றி!')
    expect(r.reviews).toEqual([{ name: 'முருகன்', quote: '3 மாதங்கள் முன்பு மிகவும் நல்ல சேவை, நன்றி!', rating: 4 }])
  })

  it('has nothing for empty or unreadable text', () => {
    expect(parsePastedReviews('')).toEqual({ reviews: [] })
    expect(parsePastedReviews('great place, everyone should go')).toEqual({ reviews: [] })
  })
})

describe('a pasted review on the page', () => {
  it('has initials (whole letters in any script), its date, and a tint that stays with the name', () => {
    expect(initialsOf('Asha Raman')).toBe('AR')
    expect(initialsOf('Ravi')).toBe('R')
    expect(initialsOf('முருகன் செல்வம்')).toBe('முசெ')
    const [a, b] = testimonialViews({ ...emptyShowcaseContent(), reviews: [{ name: 'Asha Raman', quote: 'Lovely', date: '2 months ago', source: 'Google' }, { name: 'Asha Raman', quote: 'Again' }] })
    expect(a).toMatchObject({ initials: 'AR', date: '2 months ago', rating: null, stars: '' })
    expect(b.tone).toBe(a.tone)
  })

  it('keeps a review the owner took off without showing it, puts it back when asked, and gives no stars nobody chose', () => {
    const two = [{ name: 'Asha Raman', quote: 'Lovely', rating: 5 }, { name: 'Ravi K', quote: 'Kind people' }]
    const shown = cleanContent({ reviews: two })
    expect(shown.reviews[1]).toEqual({ name: 'Ravi K', quote: 'Kind people' })
    const off = cleanContent({ reviews: [{ ...two[0], hidden: true }, two[1]] })
    expect(off.reviews).toHaveLength(2)
    expect(off.reviews[0].hidden).toBe(true)
    expect(testimonialViews(off).map(r => r.name)).toEqual(['Ravi K'])
    // The page's sections count only what shows: one review left and no stars.
    expect(needsOf({ name: 'Sample Bakes' } as never, off)).not.toEqual(expect.arrayContaining(['reviews2']))
    expect(needsOf({ name: 'Sample Bakes' } as never, off)).not.toEqual(expect.arrayContaining(['rating']))
    const back = cleanContent({ reviews: off.reviews.map(r => ({ ...r, hidden: false })) })
    expect(back.reviews.some(r => 'hidden' in r)).toBe(false)
    expect(testimonialViews(back)).toHaveLength(2)
    expect(needsOf({ name: 'Sample Bakes' } as never, back)).toEqual(expect.arrayContaining(['reviews2', 'rating']))
  })
})

describe('a rating given elsewhere than Google', () => {
  it('names where it was given, in the site’s language, and is known as the listing’s number', () => {
    const f = cleanFacts({ rating: 4.4, reviewCount: 1024, source: 'justdial' })
    expect(f).toMatchObject({ source: 'Justdial' })
    expect(factStats(f)).toEqual([{ value: '4.4★', label: 'on Justdial' }, { value: '1024', label: 'Justdial reviews' }])
    expect(factStats(f, 'ta').map(s => s.label)).toEqual(['Justdial-இல்', 'Justdial ரிவ்யூக்கள்'])
    for (const s of [...factStats(f), ...factStats(f, 'hi')]) expect(isFactLabel(s.label)).toBe(true)
    expect(isFactLabel('on time, every time')).toBe(false)
  })

  it('names no place it does not know, and none without a rating', () => {
    expect(cleanFacts({ rating: 4.5, source: 'my cousin' })?.source).toBe(OTHER_SOURCE)
    expect(cleanFacts({ yearsRunning: 5, source: 'Justdial' })?.source).toBeUndefined()
  })
})

