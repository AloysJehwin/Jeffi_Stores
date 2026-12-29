// @vitest-environment node
import { describe, it, expect } from 'vitest'

// The site's own texts: those not in its language's script, never reviews, names or the listing's numbers.

import { contentSection, siteTexts } from '@controller/lib/showcase-builder/content-words'
import { factStatsOf } from '@controller/lib/outreach/build/facts'

const site = {
  business: { name: 'Lens & Light', tagline: 'Wedding photos that last', about: 'திருமண புகைப்படங்கள்', profession: 'Photographer', address: '12 Anna Salai' },
  content: {
    services: [{ title: 'Candid shoots', description: 'Natural moments' }, { title: 'ஆல்பங்கள்' }],
    faqs: [{ question: 'Do you travel?', answer: 'Yes, across Tamil Nadu.' }],
    stats: [factStatsOf({ yearsRunning: 14 }, 'Chennai')[0], { value: '500+', label: 'Weddings shot' }],
    reviews: [{ name: 'Priya', quote: 'Lovely photos' }],
    pictures: [{ image: 'https://images.example.com/a.jpg', alt: 'A bride smiling' }],
    work: [],
  },
} as never

describe('the site’s own texts', () => {
  it('are its details and lists, never reviews, its name or address, or the listing’s numbers', () => {
    const ids = siteTexts(site).map(w => w.id)
    expect(ids).toEqual(expect.arrayContaining(['business.tagline', 'business.about', 'services.0.title', 'faqs.0.answer', 'stats.1.label', 'pictures.0.alt']))
    expect(ids.some(id => /reviews|business\.(name|address)|stats\.0/.test(id))).toBe(false)
  })

  it('are taken only when not in the script of the site’s language', () => {
    const ta = contentSection(site, 'ta')!.words.map(w => w.id)
    expect(ta).toContain('business.tagline')
    expect(ta).not.toContain('business.about')
    expect(ta).not.toContain('services.1.title')
    expect(contentSection(site, null)!.words.map(w => w.id)).toEqual(['business.about', 'services.1.title'])
  })
})
