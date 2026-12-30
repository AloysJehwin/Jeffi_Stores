import { describe, it, expect } from 'vitest'
import { pickTemplateVariant, resolveRecipientLocale } from '../src'

describe('resolveRecipientLocale', () => {
  it('takes the override, then the recipient, then the store, then English', () => {
    expect(resolveRecipientLocale({ override: 'hi', preferred: 'ta', storeDefault: 'te' })).toBe('hi')
    expect(resolveRecipientLocale({ preferred: 'ta', storeDefault: 'te' })).toBe('ta')
    expect(resolveRecipientLocale({ override: ' ', preferred: null, storeDefault: 'te' })).toBe('te')
    expect(resolveRecipientLocale({})).toBe('en')
  })

  it('reads regional tags and gives English for a language we do not have', () => {
    expect(resolveRecipientLocale({ preferred: 'hi-IN' })).toBe('hi')
    expect(resolveRecipientLocale({ preferred: 'pa', storeDefault: 'ta' })).toBe('en')
    expect(resolveRecipientLocale({ override: 'xx', preferred: 'ta' })).toBe('en')
  })
})

describe('pickTemplateVariant', () => {
  const variants = [
    { slug: 'order', locale: 'en_US', approved: true, ref: 'english' },
    { slug: 'order', locale: 'hi', approved: true, ref: 'hindi' },
    { slug: 'order', locale: 'ta', approved: false, ref: 'tamil' },
    { slug: 'other', locale: 'te', approved: true, ref: 'other' },
  ]

  it('picks the approved variant in the language', () => {
    expect(pickTemplateVariant(variants, 'order', 'hi')).toEqual({ variant: variants[1], locale: 'hi', fallback: false })
    expect(pickTemplateVariant(variants, 'order', 'en')).toEqual({ variant: variants[0], locale: 'en', fallback: false })
  })

  it('falls back to English and says so', () => {
    for (const locale of ['ta', 'te']) {
      expect(pickTemplateVariant(variants, 'order', locale)).toEqual({ variant: variants[0], locale: 'en', fallback: true })
    }
  })

  it('treats a variant with no language as English', () => {
    const plain = [{ slug: 'otp', approved: true }]
    expect(pickTemplateVariant(plain, 'otp', 'gu')).toEqual({ variant: plain[0], locale: 'en', fallback: true })
  })

  it('gives nothing when not even English is approved', () => {
    expect(pickTemplateVariant(variants, 'missing', 'hi')).toEqual({ variant: null, locale: 'en', fallback: true })
  })
})
