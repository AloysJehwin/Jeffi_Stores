import { describe, expect, it } from 'vitest'
import { answersFor, askTarget, readAsk } from '@controller/app/(ecom)/ecom/(home)/ask'

describe('readAsk', () => {
  it.each([
    ['I sell handmade sarees in Madurai', 'store'],
    ['plants and garden tools', 'store'],
    ['costumes and coffee', 'store'],
    ['a shop website to sell shoes', 'store'],
    ['A website for my salon', 'showcase'],
    ['How much does it cost?', 'price'],
    ['what are your plans', 'price'],
    ['show me the demo', 'demo'],
    ['WhatsApp API for my app', 'apis'],
    ['Which payment methods are supported?', 'question'],
    ['എനിക്ക് സാരി വിൽക്കണം', 'store'],
    ['விலை என்ன?', 'price'],
    ['كيف أستلم المال؟', 'question'],
  ])('%s → %s', (text, card) => expect(readAsk(text)?.card).toBe(card))

  it('takes the name a visitor gives, and nothing from a blank line', () => {
    expect(readAsk('A clothes shop called “Asha Handlooms”, in Madurai')).toMatchObject({ card: 'store', name: 'Asha Handlooms' })
    expect(readAsk('  \n ')).toBeNull()
  })
})

describe('askTarget', () => {
  it('carries a shop’s words and name into the set-up, and the rest to its page', () => {
    expect(askTarget({ card: 'store', text: 'sarees & more', name: 'Asha' })).toEqual({ onboardQuery: 'service=store&name=Asha&about=sarees%20%26%20more', returnTo: null })
    expect(askTarget({ card: 'store' }).onboardQuery).toBe('service=store')
    expect(askTarget({ card: 'showcase', text: 'x' })).toEqual({ onboardQuery: 'service=showcase', returnTo: null })
    expect([askTarget({ card: 'price' }), askTarget({ card: 'apis' }), askTarget({ card: 'demo' }), askTarget({ card: 'question' })].map(t => t.returnTo)).toEqual(['/pricing', '/onboard', '/', '/'])
  })
})

describe('answersFor', () => {
  const items = [
    { q: 'Which payment methods are supported?', a: 'Cards, UPI and Cash on Delivery.' },
    { q: 'How does delivery work?', a: 'A courier picks up from you.' },
  ]
  it('finds the page’s own answers by shared words, the closest first', () => {
    expect(answersFor('what payment methods are there', items)[0]).toBe(items[0])
    expect(answersFor('who picks up the courier delivery', items)[0]).toBe(items[1])
    expect(answersFor('quantum', items)).toEqual([])
  })
})
