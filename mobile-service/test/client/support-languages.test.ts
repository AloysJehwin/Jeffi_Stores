import { describe, expect, it } from 'vitest'
import { LOCALES, LOCALE_INFO } from '@jeffi/i18n'
import { SUPPORT_LANGUAGES, firstSupportLanguage, isSupportLanguage, languageLabel } from '../../client/src/types/support'

describe('the chat languages in the app', () => {
  it('offer every shop language in its own script, as the web does', () => {
    for (const l of LOCALES) {
      expect(isSupportLanguage(l), l).toBe(true)
      expect(SUPPORT_LANGUAGES.find(x => x.code === l)?.native, l).toBe(LOCALE_INFO[l].label)
      expect(languageLabel(l), l).toBe(LOCALE_INFO[l].english)
    }
  })

  it('start a chat in the choice kept on the phone, else the app\'s language, else the phone\'s', () => {
    expect(firstSupportLanguage('ar', 'hi')).toBe('ar')
    expect(firstSupportLanguage(null, 'de', 'en')).toBe('de')
    expect(firstSupportLanguage('xx', undefined, 'ta')).toBe('ta')
    expect(firstSupportLanguage(null, undefined)).toBeNull()
  })
})
