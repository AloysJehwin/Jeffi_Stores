import { describe, it, expect } from 'vitest'
import { classifyText, customerLanguage, needsTranslation } from '@/lib/support/lang-detect'

describe('classifyText', () => {
  it('reads native scripts', () => {
    expect(classifyText('வணக்கம்')).toEqual({ kind: 'native', lang: 'ta' })
    expect(classifyText('मेरा ऑर्डर कहाँ है')).toEqual({ kind: 'native', lang: 'hi' })
    expect(classifyText('నమస్కారం')).toEqual({ kind: 'native', lang: 'te' })
  })

  it('reads plain English, with or without links and numbers', () => {
    expect(classifyText('Where is my order please')).toEqual({ kind: 'english', lang: 'en' })
    expect(classifyText('https://example.com/o/123 and 4567')).toEqual({ kind: 'english', lang: 'en' })
    expect(classifyText('Jeffi Drill 18V')).toEqual({ kind: 'english', lang: 'en' })
  })

  it('has no language for text without letters', () => {
    expect(classifyText('👍 123 ?!')).toEqual({ kind: 'empty', lang: null })
    expect(classifyText('')).toEqual({ kind: 'empty', lang: null })
  })

  it.each([
    ['mera order kab aayega', 'hi'],
    ['mujhe refund chahiye abhi', 'hi'],
    ['enna ordar eppo varum', 'ta'],
    ['vanakkam', 'ta'],
    ['nandri anna romba nalla irukku', 'ta'],
    ['nenu ravali ekkada undi', 'te'],
    ['ami kothay pabo apnar dokan', 'bn'],
  ])('reads %j as romanised %s', (text, lang) => {
    expect(classifyText(text)).toEqual({ kind: 'romanised', lang })
  })

  it('does not take a lone ambiguous word or a name for romanised text', () => {
    expect(classifyText('Anna')).toEqual({ kind: 'english', lang: 'en' })
    expect(classifyText('Hello Asha, the cash is fine, kay')).toEqual({ kind: 'english', lang: 'en' })
  })

  it('calls English-heavy romanised text mixed', () => {
    expect(classifyText('please send the order details kya hai').kind).toBe('mixed')
  })

  it('calls native text with English words in it mixed', () => {
    expect(classifyText('என் order number எங்கே')).toEqual({ kind: 'mixed', lang: 'ta' })
    expect(classifyText('வணக்கம் iPhone')).toEqual({ kind: 'native', lang: 'ta' })
  })
})

describe('needsTranslation', () => {
  it('never translates English for an English reader, or empty text', () => {
    expect(needsTranslation('Where is my order', 'en')).toBe(false)
    expect(needsTranslation('👍', 'en')).toBe(false)
  })

  it('translates English for a reader of another language', () => {
    expect(needsTranslation('Where is my order', 'ta')).toBe(true)
  })

  it('leaves native text the reader already reads, Marathi readers included for Devanagari', () => {
    expect(needsTranslation('வணக்கம்', 'ta')).toBe(false)
    expect(needsTranslation('वणक्कम', 'mr')).toBe(false)
    expect(needsTranslation('வணக்கம்', 'en')).toBe(true)
    expect(needsTranslation('வணக்கம்', 'hi')).toBe(true)
  })

  it('translates romanised and mixed text for every reader', () => {
    expect(needsTranslation('mera order kab aayega', 'en')).toBe(true)
    expect(needsTranslation('enna ordar eppo varum', 'ta')).toBe(true)
    expect(needsTranslation('என் order number எங்கே', 'ta')).toBe(true)
  })
})

describe('customerLanguage', () => {
  it('takes the language most of the recent messages use, newest counting more', () => {
    expect(customerLanguage(['mera order kab aayega', 'ok', 'mujhe refund chahiye'], 'en')).toBe('hi')
    expect(customerLanguage(['vanakkam', 'nenu ravali ekkada undi', 'enna ordar eppo varum'], null)).toBe('ta')
    expect(customerLanguage(['vanakkam', 'enna ordar eppo varum', 'nenu ravali ekkada undi'], null)).toBe('ta')
  })

  it('is English only when nothing else shows', () => {
    expect(customerLanguage(['Where is my order', 'Thanks'], 'ta')).toBe('en')
  })

  it('falls back to the chat language when there is nothing to read', () => {
    expect(customerLanguage([], 'ml')).toBe('ml')
    expect(customerLanguage(['👍'], null)).toBe('en')
  })
})
