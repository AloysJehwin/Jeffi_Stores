import { describe, it, expect, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), queryOne: vi.fn(), query: vi.fn() }))
vi.mock('@/lib/support/messages', () => ({ saveTranslations: vi.fn() }))
vi.mock('@/lib/support/sessions', () => ({ updateSession: vi.fn() }))

import { aiChat } from '@/lib/shared/ai-client'
import { detectScriptLocale } from '@/lib/i18n/content/language'
import { readsIn } from '@/lib/i18n/content/on-demand-shared'
import { latinLocale, scriptProblem } from '@/lib/i18n/content/script'
import { acceptTranslation } from '@/lib/i18n/content/translate'
import { classifyText, customerLanguage, needsTranslation } from '@/lib/support/lang-detect'
import { LOCALES, LOCALE_INFO } from '@jeffi/i18n'
import { detectLang, detectLangAi, translateMany } from '@/lib/support/translate'
import { SUPPORT_LANGUAGES, firstSupportLanguage, isSupportLanguage, languageLabel } from '@/lib/support/types'

const GERMAN = 'Die Lieferung kam heute, aber das Paket war leider beschädigt.'
const ENGLISH = 'The parcel arrived today but the box was damaged.'

// German and English share the Latin script: the store's own language is the source, and a reply is compared with it.
describe('languages written in Latin letters', () => {
  it('take Latin text to be the store\'s language when it writes in Latin letters, else English as before', () => {
    expect(latinLocale('de')).toBe('de')
    expect(latinLocale('ta')).toBe('en')
    expect(latinLocale(null)).toBe('en')
    expect(detectScriptLocale(GERMAN)).toBe('en')
    expect(detectScriptLocale(GERMAN, ['de', 'en'], 'de')).toBe('de')
    expect(detectScriptLocale('மிகவும் நல்ல', [], 'de')).toBe('ta')
    expect(detectScriptLocale(ENGLISH, ['ta', 'en'], 'ta')).toBe('en')
  })

  it('read Arabic letters as Arabic only in a store with Arabic', () => {
    expect(detectScriptLocale('منتج رائع جدا')).toBeNull()
    expect(detectScriptLocale('منتج رائع جدا', ['ar', 'en'])).toBe('ar')
    expect(detectScriptLocale('منتج رائع جدا', [], 'ar')).toBe('ar')
  })

  it('translate a German store\'s text for an English reader, and not for a German one', () => {
    expect(readsIn(GERMAN, 'en')).toBe(true)
    expect(readsIn(GERMAN, 'en', 'de')).toBe(false)
    expect(readsIn(GERMAN, 'de', 'de')).toBe(true)
  })

  it('refuse a reply that repeats its source between two languages in Latin letters', () => {
    expect(scriptProblem(ENGLISH, ENGLISH, 'de', [], 'en')).toBe('untranslated')
    expect(scriptProblem(GERMAN, `  ${GERMAN} `, 'en', [], 'de')).toBe('untranslated')
    expect(scriptProblem(ENGLISH, GERMAN, 'de', [], 'en')).toBeNull()
    // Short names and codes may stay as they are.
    expect(scriptProblem('Jeffi Pro', 'Jeffi Pro', 'de', [], 'en')).toBeNull()
    // No source language, or an Indian pair: as before.
    expect(scriptProblem(ENGLISH, ENGLISH, 'de')).toBeNull()
    expect(scriptProblem('Steel Hammer Heavy Duty', 'Steel Hammer Heavy Duty', 'en', [], 'hi')).toBeNull()
    expect(acceptTranslation(ENGLISH, 'short', ENGLISH, { locale: 'de', from: 'en' })).toBe(false)
    expect(acceptTranslation(ENGLISH, 'short', ENGLISH, { locale: 'de' })).toBe(true)
  })
})

describe('support chats in a store abroad', () => {
  it('tell German from English by the store\'s language, and India\'s chats as before', () => {
    expect(classifyText(GERMAN)).toEqual({ kind: 'english', lang: 'en' })
    expect(classifyText(GERMAN, 'de')).toEqual({ kind: 'native', lang: 'de' })
    expect(classifyText(ENGLISH, 'de')).toEqual({ kind: 'english', lang: 'en' })
    expect(classifyText('mera order kab aayega bhai', 'hi')).toEqual(classifyText('mera order kab aayega bhai'))
    expect(classifyText('أين طلبي؟')).toEqual({ kind: 'native', lang: 'ur' })
    expect(classifyText('أين طلبي؟', 'ar')).toEqual({ kind: 'native', lang: 'ar' })
    expect(needsTranslation(GERMAN, 'de', classifyText(GERMAN, 'de'))).toBe(false)
    expect(needsTranslation(GERMAN, 'en', classifyText(GERMAN, 'de'))).toBe(true)
    expect(customerLanguage([GERMAN, 'Wann kommt meine Bestellung?'], 'de', 'de')).toBe('de')
  })

  it('detect a message\'s language with the store\'s as the source', () => {
    expect(detectLang(GERMAN)).toBe('en')
    expect(detectLang(GERMAN, null, 'de')).toBe('de')
    expect(detectLang(GERMAN, null, 'ta')).toBe('en')
    expect(detectLang('أين طلبي؟', null, 'ar')).toBe('ar')
    expect(detectLang('أين طلبي؟')).toBe('ur')
    expect(languageLabel('de')).toBe('German')
    expect(languageLabel('ta')).toBe('Tamil')
  })

  it('offer every shop language to pick, and tell one from abroad in a message only in a store abroad', async () => {
    for (const l of LOCALES) {
      expect(isSupportLanguage(l), l).toBe(true)
      expect(SUPPORT_LANGUAGES.find(x => x.code === l)?.native, l).toBe(LOCALE_INFO[l].label)
      expect(languageLabel(l), l).toBe(LOCALE_INFO[l].english)
    }
    expect(firstSupportLanguage(null, 'xx', 'ar', 'de')).toBe('ar')
    expect(firstSupportLanguage(undefined, null)).toBeNull()
    vi.mocked(aiChat).mockResolvedValue({ content: JSON.stringify({ lang: 'de' }) } as never)
    expect(await detectLangAi(GERMAN, 'ta')).toBeNull()
    expect(await detectLangAi(GERMAN, 'de')).toBe('de')
    vi.mocked(aiChat).mockResolvedValue({ content: JSON.stringify({ lang: 'hi' }) } as never)
    expect(await detectLangAi('mera order kab aayega', 'ta')).toBe('hi')
  })

  it('drop a chat translation the model left in its source language', async () => {
    vi.mocked(aiChat).mockResolvedValue({ content: JSON.stringify({ t: [ENGLISH, 'Danke'] }) } as never)
    expect(await translateMany([ENGLISH, 'Thanks'], 'de', 'en')).toEqual([null, 'Danke'])
    expect(await translateMany([ENGLISH, 'Thanks'], 'hi', 'en')).toEqual([ENGLISH, 'Danke'])
  })
})
