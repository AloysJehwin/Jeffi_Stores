import { mergeCatalog, mergeTrees, nestNamespace, type Locale, type Messages } from '@jeffi/i18n'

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
  es: () => [require('../../../../packages/i18n/messages/es/common.json'), require('../../../../packages/i18n/messages/es/mobile.json')],
  pt: () => [require('../../../../packages/i18n/messages/pt/common.json'), require('../../../../packages/i18n/messages/pt/mobile.json')],
  fr: () => [require('../../../../packages/i18n/messages/fr/common.json'), require('../../../../packages/i18n/messages/fr/mobile.json')],
  de: () => [require('../../../../packages/i18n/messages/de/common.json'), require('../../../../packages/i18n/messages/de/mobile.json')],
  id: () => [require('../../../../packages/i18n/messages/id/common.json'), require('../../../../packages/i18n/messages/id/mobile.json')],
  ar: () => [require('../../../../packages/i18n/messages/ar/common.json'), require('../../../../packages/i18n/messages/ar/mobile.json')],
}

// The neutral English a store abroad reads over them (packages/i18n/messages/en/intl), in the bundle with India's.
const overlay = (): [Messages | null, Messages | null] => [
  require('../../../../packages/i18n/messages/en/intl/common.json'),
  require('../../../../packages/i18n/messages/en/intl/mobile.json'),
]

const cache = new Map<string, Messages>()

/** English with the language over it, so a missing key reads in English. A store abroad reads the overlay's English,
 *  also in place of an Indian language's text for those keys (it names GST or UPI too). */
export function messagesFor(locale: Locale, abroad = false): Messages {
  const key = abroad ? `${locale}:abroad` : locale
  let messages = cache.get(key)
  if (!messages) {
    const [enCommon, enMobile] = files.en()
    const [common, mobile] = files[locale]()
    const [overCommon, overMobile] = abroad ? overlay() : [null, null]
    messages = mergeTrees(
      nestNamespace('common', mergeCatalog(locale, enCommon, common, overCommon).messages),
      nestNamespace('mobile', mergeCatalog(locale, enMobile, mobile, overMobile).messages),
    )
    cache.set(key, messages)
  }
  return messages
}
