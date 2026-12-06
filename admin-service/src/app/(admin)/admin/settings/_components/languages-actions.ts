'use server'

import { isLocale, type Locale } from '@jeffi/i18n'
import { requireActionScope } from '@/lib/auth/action-scope'
import { setStoreLocales, type StoreLocales } from '@/lib/i18n/store-locales'
import { reconcileContentLocale, setContentLocale } from '@/lib/i18n/content/settings'

export type SaveStoreLanguagesResult = ({ ok: true } & StoreLocales) | { ok: false }
export type SaveContentLocaleResult = { ok: true; contentLocale: Locale | null } | { ok: false }

export async function saveStoreLanguages(input: { defaultLocale: string; enabled: string[] }): Promise<SaveStoreLanguagesResult> {
  await requireActionScope('settings:write')
  if (!isLocale(input?.defaultLocale) || !Array.isArray(input.enabled) || !input.enabled.every(isLocale)) return { ok: false }
  const saved = await setStoreLocales(input)
  await reconcileContentLocale()
  return { ok: true, ...saved }
}

/** Empty text means the store's default language. */
export async function saveContentLocale(input: { contentLocale: string }): Promise<SaveContentLocaleResult> {
  await requireActionScope('settings:write')
  const value = input?.contentLocale
  if (value !== '' && !isLocale(value)) return { ok: false }
  return { ok: true, contentLocale: await setContentLocale(value) }
}
