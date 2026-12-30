import { describe, it, expect } from 'vitest'
import { detectScriptLocale } from '@/lib/i18n/content/language'

describe('detectScriptLocale', () => {
  it('names the language of the script', () => {
    expect(detectScriptLocale('மிகவும் நல்ல தயாரிப்பு')).toBe('ta')
    expect(detectScriptLocale('చాలా బాగుంది')).toBe('te')
    expect(detectScriptLocale('ತುಂಬಾ ಚೆನ್ನಾಗಿದೆ')).toBe('kn')
    expect(detectScriptLocale('വളരെ നല്ലത്')).toBe('ml')
    expect(detectScriptLocale('খুব ভালো')).toBe('bn')
    expect(detectScriptLocale('ખૂબ સરસ')).toBe('gu')
    expect(detectScriptLocale('बहुत अच्छा')).toBe('hi')
    expect(detectScriptLocale('Very good, bahut accha')).toBe('en')
  })

  it('goes by the script with the most letters', () => {
    expect(detectScriptLocale('Good quality, மிகவும் நல்ல தயாரிப்பு')).toBe('ta')
  })

  it('reads Devanagari as Marathi only on a store with Marathi and no Hindi', () => {
    expect(detectScriptLocale('खूप छान', ['en', 'mr'])).toBe('mr')
    expect(detectScriptLocale('खूप छान', ['en', 'hi', 'mr'])).toBe('hi')
  })

  it('is null for text without letters', () => {
    expect(detectScriptLocale('5/5 !!!')).toBeNull()
    expect(detectScriptLocale('')).toBeNull()
  })
})
