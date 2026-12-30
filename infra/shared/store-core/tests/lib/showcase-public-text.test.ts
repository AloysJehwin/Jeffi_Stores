// @vitest-environment node
import { describe, expect, it } from 'vitest'

// A note about the job (the call, a preview, what the owner asked for) never reaches a visitor: not through the saved
// details, the saved content, nor the page drawn from a site saved before the rule. A made-up sweet shop.

import { jobTalk, publicText } from '@/lib/showcase/public-text'
import { cleanBusiness, cleanContent } from '@/lib/showcase/clean'
import { wordsView } from '@/lib/showcase/words'

const NOTE = 'The owner approved the preview and asked for sweet photos to be added.'
const shop = { name: 'Sample Sweets', profession: 'Sweet shop', city: 'Madurai', about: `Sample Sweets is a sweet shop. ${NOTE}` }

describe('text a visitor reads', () => {
  it('drops each sentence about the job and keeps the rest', () => {
    expect(publicText(shop.about)).toBe('Sample Sweets is a sweet shop.')
    expect(publicText(NOTE)).toBe('')
    expect(publicText('We make milk sweets.\n\nThe customer wants more photos on the website. Gift boxes too.')).toBe('We make milk sweets.\n\nGift boxes too.')
    for (const s of [NOTE, 'Photos to be added.', 'The owner said the design looks good.', 'He liked the preview.', 'As discussed on the call, laddus are the main item.', 'Customer wants more pictures of the sweets.'])
      expect(jobTalk(s), s).toBe(true)
  })

  it('keeps what a business says of itself, even near those words', () => {
    for (const s of ['Customers asked for sugar-free sweets, so we started making them.', 'Our customers love the gift boxes.', 'We build websites for small shops.', 'Call us for festival orders.', 'Photos of every cake we make are on Instagram.'])
      expect(jobTalk(s), s).toBe(false)
  })

  it('is never saved as their details or the page content', () => {
    expect(cleanBusiness(shop).about).toBe('Sample Sweets is a sweet shop.')
    expect(cleanBusiness({ ...shop, about: NOTE, tagline: 'Photos to be added' })).not.toHaveProperty('about')
    const c = cleanContent({
      services: [{ title: 'Milk sweets', description: `Made fresh each day. ${NOTE}` }],
      faqs: [{ q: 'Do you take orders?', a: 'Yes, for festivals and weddings.' }, { q: 'Were the photos added?', a: NOTE }],
      words: { headline: 'Sweets for every festival', lead: NOTE },
    })
    expect(c.services[0].description).toBe('Made fresh each day.')
    expect(c.faqs.map(f => f.q)).toEqual(['Do you take orders?'])
    expect(c.words).toEqual({ headline: 'Sweets for every festival' })
  })

  it('is never drawn from a site saved before the rule', () => {
    const v = wordsView({ lead: NOTE }, shop as never)
    expect(v.story_text).toBe('Sample Sweets is a sweet shop.')
    expect(Object.values(v).some(t => typeof t === 'string' && jobTalk(t))).toBe(false)
    expect(wordsView({}, { ...shop, about: NOTE } as never).story_text).not.toContain('owner')
  })
})
