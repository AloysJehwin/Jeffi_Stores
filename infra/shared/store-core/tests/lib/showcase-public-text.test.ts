// @vitest-environment node
import { describe, expect, it } from 'vitest'

// Two rules for a note about the job (the call, a preview, what the owner asked for). The broad one runs only on what
// a call or the AI wrote; the narrow one on every page as drawn, for a sentence that can only be such a note. Neither
// takes a true sentence of a business, and what an owner types is saved as typed. A made-up sweet shop.

import { jobNote, jobTalk, publicNote, publicText } from '@/lib/showcase/public-text'
import { cleanBusiness, cleanContent } from '@/lib/showcase/clean'
import { wordsView } from '@/lib/showcase/words'

const NOTE = 'The owner approved the preview and asked for sweet photos to be added.'
const shop = { name: 'Sample Sweets', profession: 'Sweet shop', city: 'Madurai', about: `Sample Sweets is a sweet shop. ${NOTE}` }

// What businesses say of themselves, near the words of the rules.
const TRUE = [
  'Attend a demo class before you join.',
  'Damaged pieces will be replaced free of cost.',
  'We bake exactly what the customer wants.',
  'For anyone who wants passport photos in ten minutes.',
  'Our sales team helps you choose the right plan.',
  'Want a website for your shop?',
  'The preview day is on Sunday, before the sale.',
  'Customers asked for sugar-free sweets, so we started making them.',
  'Our customers love the gift boxes.',
  'We build websites for small shops.',
  'Call us for festival orders.',
  'Photos of every cake we make are on Instagram.',
  'Photos to be added to your album the same day.',
  'New designs will be added every week.',
  'Ask for a free demo of the software.',
  'Book a trial class: the first one is free.',
]

describe('a note about the job', () => {
  it('the narrow rule: only a sentence that can only be a note, on every page', () => {
    for (const s of [NOTE, 'Photos to be added.', 'More photos to be added soon.', 'More pictures will be added.', 'He liked the preview.', 'The owner is happy with the design.'])
      expect(jobNote(s), s).toBe(true)
    for (const s of [...TRUE, 'Customer wants more pictures of the sweets.', 'As discussed on the call, laddus are the main item.']) expect(jobNote(s), s).toBe(false)
  })

  it('the broad rule: also what the call or the AI says of the job', () => {
    for (const s of [NOTE, 'Photos to be added.', 'The owner said the design looks good.', 'He liked the preview.', 'As discussed on the call, laddus are the main item.', 'Customer wants more pictures of the sweets.'])
      expect(jobTalk(s), s).toBe(true)
    for (const s of TRUE) expect(jobTalk(s), s).toBe(false)
  })

  it('drops such sentences and keeps the rest, else leaves the text exactly as it is', () => {
    expect(publicText(shop.about)).toBe('Sample Sweets is a sweet shop.')
    expect(publicText(NOTE)).toBe('')
    expect(publicText('We make milk sweets.\n\nThe customer wants more photos on the website. Gift boxes too.')).toBe('We make milk sweets.\n\nGift boxes too.')
    const typed = `${TRUE.join('  ')}\n\n\nLast line`
    expect(publicNote(typed)).toBe(typed)
    expect(publicText(typed)).toBe(typed)
  })

  it('never takes what an owner types when it is saved', () => {
    const about = `${TRUE[0]} ${TRUE[1]} ${NOTE}`
    expect(cleanBusiness({ ...shop, about }).about).toBe(about)
    const c = cleanContent({ services: [{ title: 'Milk sweets', description: TRUE[1] }], faqs: [{ q: 'Is there a demo class?', a: TRUE[0] }], words: { lead: TRUE[2] } })
    expect(c.services[0].description).toBe(TRUE[1])
    expect(c.faqs).toHaveLength(1)
    expect(c.words).toEqual({ lead: TRUE[2] })
  })

  it('is never shown on a page, whenever it was saved', () => {
    const v = wordsView({ lead: NOTE }, shop as never)
    expect(v.story_text).toBe('Sample Sweets is a sweet shop.')
    expect(Object.values(v).some(t => typeof t === 'string' && jobNote(t))).toBe(false)
    expect(wordsView({}, { ...shop, about: NOTE } as never).story_text).not.toContain('owner')
    expect(wordsView({ lead: TRUE[2] }, { ...shop, about: TRUE.slice(0, 3).join(' ') } as never)).toMatchObject({ lead: TRUE[2], story_text: TRUE.slice(0, 3).join(' ') })
  })
})
