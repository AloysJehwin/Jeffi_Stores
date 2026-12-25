'use server'

import { isLocale, storeLocaleChoices, type Locale } from '@jeffi/i18n'
import { requireActionScope } from '@/lib/auth/action-scope'
import { getStoreLocales, setStoreLocales, type StoreLocales } from '@/lib/i18n/store-locales'
import { reconcileContentLocale, setContentLocale } from '@/lib/i18n/content/settings'
import { getStoreRegion } from '@/lib/region/store-region-server'

export type SaveStoreLanguagesResult = ({ ok: true } & StoreLocales) | { ok: false }
export type SaveContentLocaleResult = { ok: true; contentLocale: Locale | null } | { ok: false }

export async function saveStoreLanguages(input: { defaultLocale: string; enabled: string[] }): Promise<SaveStoreLanguagesResult> {
  await requireActionScope('settings:write')
  if (!isLocale(input?.defaultLocale) || !Array.isArray(input.enabled) || !input.enabled.every(isLocale)) return { ok: false }
  // What the page lists: the country's languages, and one the store already offers.
  const [region, current] = await Promise.all([getStoreRegion(), getStoreLocales()])
  const listed = [...storeLocaleChoices(region.country), ...current.enabled]
  if (![input.defaultLocale, ...input.enabled].every(l => listed.includes(l as Locale))) return { ok: false }
  const saved = await setStoreLocales(input)
  await reconcileContentLocale()
  return { ok: true, ...saved }
}

/** Empty text means the store's default language. */
export async function saveContentLocale(input: { contentLocale: string }): Promise<SaveContentLocaleResult> {
  await requireActionScope('settings:write')
  const value = input?.contentLocale
  if (value !== '' && !(await getStoreLocales()).enabled.includes(value as Locale)) return { ok: false }
  return { ok: true, contentLocale: await setContentLocale(value) }
}
