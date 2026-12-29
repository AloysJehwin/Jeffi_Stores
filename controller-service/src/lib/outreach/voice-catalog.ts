// The `voice` catalog (infra/shared/i18n/messages/<locale>/voice.json), shared with voice-service: the lines the code
// speaks or sends itself, with English under any key a language lacks. Static imports because callers are synchronous.
// i18n-keys: voice.*
import { mergeWithFallback, translatorFor, type Messages, type Translate } from '@jeffi/i18n'
import bn from '../../../../infra/shared/i18n/messages/bn/voice.json'
import en from '../../../../infra/shared/i18n/messages/en/voice.json'
import gu from '../../../../infra/shared/i18n/messages/gu/voice.json'
import hi from '../../../../infra/shared/i18n/messages/hi/voice.json'
import kn from '../../../../infra/shared/i18n/messages/kn/voice.json'
import ml from '../../../../infra/shared/i18n/messages/ml/voice.json'
import mr from '../../../../infra/shared/i18n/messages/mr/voice.json'
import ta from '../../../../infra/shared/i18n/messages/ta/voice.json'
import te from '../../../../infra/shared/i18n/messages/te/voice.json'
import { LANGUAGES, type OutreachLanguage } from './types'

const CATALOGS: Record<OutreachLanguage, Messages> = { en, hi, ta, te, kn, ml, mr, bn, gu }

const translators = Object.fromEntries(
  LANGUAGES.map(l => [l, translatorFor(l, mergeWithFallback(en, CATALOGS[l]).messages)]),
) as Record<OutreachLanguage, Translate>

export const voiceText = (language: OutreachLanguage): Translate => translators[language] ?? translators.en

/** One value per language, built from that language's lines. */
export const perLanguage = <T>(build: (t: Translate, language: OutreachLanguage) => T): Record<OutreachLanguage, T> =>
  Object.fromEntries(LANGUAGES.map(l => [l, build(translators[l], l)])) as Record<OutreachLanguage, T>
