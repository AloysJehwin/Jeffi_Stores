import { mergeTrees, mergeWithFallback, nestNamespace, type Locale, type Messages } from '@jeffi/i18n'

// Metro needs literal requires; a language's files are read only once it is used. `common` holds the shared words.
const files: Record<Locale, () => [Messages, Messages]> = {
  en: () => [require('../../../../packages/i18n/messages/en/common.json'), require('../../../../packages/i18n/messages/en/mobile.json')],
  hi: () => [require('../../../../packages/i18n/messages/hi/common.json'), require('../../../../packages/i18n/messages/hi/mobile.json')],
  ta: () => [require('../../../../packages/i18n/messages/ta/common.json'), require('../../../../packages/i18n/messages/ta/mobile.json')],
  te: () => [require('../../../../packages/i18n/messages/te/common.json'), require('../../../../packages/i18n/messages/te/mobile.json')],
  kn: () => [require('../../../../packages/i18n/messages/kn/common.json'), require('../../../../packages/i18n/messages/kn/mobile.json')],
  ml: () => [require('../../../../packages/i18n/messages/ml/common.json'), require('../../../../packages/i18n/messages/ml/mobile.json')],
  mr: () => [require('../../../../packages/i18n/messages/mr/common.json'), require('../../../../packages/i18n/messages/mr/mobile.json')],
  bn: () => [require('../../../../packages/i18n/messages/bn/common.json'), require('../../../../packages/i18n/messages/bn/mobile.json')],
  gu: () => [require('../../../../packages/i18n/messages/gu/common.json'), require('../../../../packages/i18n/messages/gu/mobile.json')],
}

const cache = new Map<Locale, Messages>()

/** English with the language over it, so a missing key reads in English. */
export function messagesFor(locale: Locale): Messages {
  let messages = cache.get(locale)
  if (!messages) {
    const [enCommon, enMobile] = files.en()
    const [common, mobile] = files[locale]()
    messages = mergeTrees(
      nestNamespace('common', mergeWithFallback(enCommon, common).messages),
      nestNamespace('mobile', mergeWithFallback(enMobile, mobile).messages),
    )
    cache.set(locale, messages)
  }
  return messages
}
