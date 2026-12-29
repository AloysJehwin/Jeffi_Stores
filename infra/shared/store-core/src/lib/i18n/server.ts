import { getLocale } from 'next-intl/server'
import { asLocale, localeDir } from '@jeffi/i18n'

/** The request's language and writing direction, for `<html>`. */
export async function requestLocale() {
  const locale = asLocale(await getLocale())
  return { locale, dir: localeDir(locale) }
}
