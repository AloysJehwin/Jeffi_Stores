import 'server-only'
import { resolveRecipientLocale } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import { getStoreLocales } from './store-locales'

/** "From {price}" for askedPrice(): in the reader's language where one is known, else the store's. */
export async function fromPriceWords(lang?: string | null): Promise<string> {
  const locale = lang ? resolveRecipientLocale({ preferred: lang }) : (await getStoreLocales()).defaultLocale
  // i18n-keys: ui.productCard.fromPrice
  return (await getTranslator(locale, 'ui.productCard'))('fromPrice', { price: '{price}' })
}
