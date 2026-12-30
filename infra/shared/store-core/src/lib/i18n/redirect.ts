import { redirect } from 'next/navigation'
import { getLocale } from 'next-intl/server'
import { localizeHref } from '@jeffi/i18n'
import { getStoreLocales } from './store-locales'

/** Storefront server redirect that keeps the language prefix. */
export async function localeRedirect(path: string): Promise<never> {
  const [locale, store] = await Promise.all([getLocale(), getStoreLocales()])
  redirect(localizeHref(path, locale, store.defaultLocale))
}
