// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// The site's own texts in the words pass: those not in its language's script, never reviews, names or the listing's
// numbers; written back only where a text still reads as it did.

const m = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: m.query }) }))

import { applyContentWords, contentSection, siteTexts } from '@controller/lib/showcase-builder/content-words'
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

beforeEach(() => {
  vi.clearAllMocks()
  m.query.mockResolvedValue({ rowCount: 1 })
})

describe('the site’s own texts', () => {
  it('are its details and lists, never reviews, its name or address, or the listing’s numbers', () => {
    const ids = siteTexts(site).map(w => w.id)
    expect(ids).toEqual(expect.arrayContaining(['business.tagline', 'business.about', 'services.0.title', 'faqs.0.answer', 'stats.1.label', 'pictures.0.alt']))
    expect(ids.some(id => /reviews|business\.(name|address)|stats\.0/.test(id))).toBe(false)
  })

  it('go into the words pass only when not in the script of the site’s language', () => {
    const ta = contentSection(site, 'ta')!.words.map(w => w.id)
    expect(ta).toContain('business.tagline')
    expect(ta).not.toContain('business.about')
    expect(ta).not.toContain('services.1.title')
    expect(contentSection(site, null)!.words.map(w => w.id)).toEqual(['business.about', 'services.1.title'])
  })

  it('are written back one by one, each only where it still reads as before', async () => {
    const slots = contentSection(site, null)!.words
    m.query.mockResolvedValueOnce({ rowCount: 1 }).mockResolvedValueOnce({ rowCount: 0 })
    expect(await applyContentWords('site-1', slots, { 'business.about': 'Wedding photographs', 'services.1.title': 'Albums' })).toBe(1)
    expect(m.query.mock.calls[0][1]).toEqual(['site-1', ['about'], 'Wedding photographs', 'திருமண புகைப்படங்கள்'])
    expect(m.query.mock.calls[0][0]).toMatch(/SET business = jsonb_set\(business, \$2::text\[\], to_jsonb\(\$3::text\)\).*business #>> \$2::text\[\] = \$4/)
    expect(m.query.mock.calls[1][1]).toEqual(['site-1', ['services', '1', 'title'], 'Albums', 'ஆல்பங்கள்'])
  })
})
