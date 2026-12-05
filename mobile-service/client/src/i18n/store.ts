import { I18nManager, Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { DEFAULT_LOCALE, isLocale, matchLocale, type Locale } from '@jeffi/i18n'

const KEY = 'app-locale'

/** The phone's language when we have it, else English. */
export function deviceLocale(): Locale {
  let tag: string | undefined
  try {
    const native = Platform.OS === 'android' ? (I18nManager.getConstants() as { localeIdentifier?: string }).localeIdentifier : undefined
    tag = native || Intl.DateTimeFormat().resolvedOptions().locale
  } catch {}
  return matchLocale(tag) ?? DEFAULT_LOCALE
}

interface LocaleState {
  locale: Locale
  /** Picked by the person, here or on their account; null follows the phone. */
  choice: Locale | null
  hydrated: boolean
  choose: (locale: Locale) => void
  hydrate: () => Promise<void>
}

export const useLocaleStore = create<LocaleState>(set => ({
  locale: deviceLocale(),
  choice: null,
  hydrated: false,
  choose: locale => {
    set({ locale, choice: locale })
    AsyncStorage.setItem(KEY, locale).catch(() => {})
  },
  hydrate: async () => {
    const saved = await AsyncStorage.getItem(KEY).catch(() => null)
    set(isLocale(saved) ? { locale: saved, choice: saved, hydrated: true } : { hydrated: true })
  },
}))

export const currentLocale = () => useLocaleStore.getState().locale
