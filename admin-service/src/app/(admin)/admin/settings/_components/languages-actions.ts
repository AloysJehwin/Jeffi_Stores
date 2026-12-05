'use server'

import { isLocale } from '@jeffi/i18n'
import { requireActionScope } from '@/lib/auth/action-scope'
import { setStoreLocales, type StoreLocales } from '@/lib/i18n/store-locales'

export type SaveStoreLanguagesResult = ({ ok: true } & StoreLocales) | { ok: false }

export async function saveStoreLanguages(input: { defaultLocale: string; enabled: string[] }): Promise<SaveStoreLanguagesResult> {
  await requireActionScope('settings:write')
  if (!isLocale(input?.defaultLocale) || !Array.isArray(input.enabled) || !input.enabled.every(isLocale)) return { ok: false }
  return { ok: true, ...(await setStoreLocales(input)) }
}
