import { describe, it, expect } from 'vitest'
import { wordy, wrongScript } from '@/lib/site/studio/script-check'

// One language per site: a text is in the wrong one when most of its letters are of another script than the site's.

describe('wrongScript', () => {
  it('finds English on a Tamil site and Tamil on an English one', () => {
    expect(wrongScript('Wedding photography in Chennai', 'ta')).toBe(true)
    expect(wrongScript('திருமண புகைப்படம்', 'ta')).toBe(false)
    expect(wrongScript('திருமண புகைப்படம்', null)).toBe(true)
    expect(wrongScript('Wedding photography', 'en')).toBe(false)
  })

  it('lets a brand or a word of English pass in a sentence of the site’s language', () => {
    expect(wrongScript('Lens & Light ஸ்டுடியோவில் திருமண புகைப்படங்கள் எடுக்கிறோம்', 'ta')).toBe(false)
    expect(wrongScript('Fresh mithai and பால்கோவா every morning', null)).toBe(false)
  })

  it('tells only scripts apart: Hindi passes on a Marathi site, Spanish on an English one', () => {
    expect(wrongScript('शादी की तस्वीरें', 'mr')).toBe(false)
    expect(wrongScript('Fotografía de bodas', null)).toBe(false)
    expect(wrongScript('शादी की तस्वीरें', 'bn')).toBe(true)
  })

  it('has nothing to say about texts without words', () => {
    expect(wrongScript('4.6★', 'ta')).toBe(false)
    expect(wrongScript('', 'ta')).toBe(false)
    expect(wordy('/')).toBe(false)
    expect(wordy('Hi')).toBe(true)
  })
})
