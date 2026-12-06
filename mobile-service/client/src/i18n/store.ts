import { I18nManager, Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { DEFAULT_LOCALE, isLocale, matchLocale, type Locale } from '@jeffi/i18n'

const KEY = 'app-locale'
const OFFERED_KEY = 'app-locales-offered'

/** The phone's language when we have it, else English. */
export function deviceLocale(): Locale {
  let tag: string | undefined
  try {
    const native = Platform.OS === 'android' ? (I18nManager.getConstants() as { localeIdentifier?: string }).localeIdentifier : undefined
    tag = native || Intl.DateTimeFormat().resolvedOptions().locale
  } catch {}
  return matchLocale(tag) ?? DEFAULT_LOCALE
}

/** The store's languages (mobile-service /v1/app/config `locales`). */
export type OfferedLocales = { default: Locale; enabled: Locale[] }

/** Only well-formed values; null for anything else (an older backend sends none). */
export function parseOffered(raw: unknown): OfferedLocales | null {
  const r = raw as { default?: unknown; enabled?: unknown } | null
  if (!r || !isLocale(r.default) || !Array.isArray(r.enabled)) return null
  const enabled = r.enabled.filter(isLocale)
  return { default: r.default, enabled: enabled.includes(r.default) ? enabled : [r.default, ...enabled] }
}

/** The person's pick when the store offers it, else the phone's language, else the store's default. */
export function effectiveLocale(wanted: Locale | null, offered: OfferedLocales | null, device: Locale = deviceLocale()): Locale {
  if (!offered) return wanted ?? device
  if (wanted && offered.enabled.includes(wanted)) return wanted
  return offered.enabled.includes(device) ? device : offered.default
}

interface LocaleState {
  locale: Locale
  /** Picked by the person, here or on their account; null follows the phone. Kept even while the store doesn't offer it. */
  choice: Locale | null
  /** Null until the store has said (or on a backend that doesn't): every language is allowed. */
  offered: OfferedLocales | null
  hydrated: boolean
  choose: (locale: Locale) => void
  offer: (offered: OfferedLocales) => void
  hydrate: () => Promise<void>
}

export const useLocaleStore = create<LocaleState>((set, get) => ({
  locale: deviceLocale(),
  choice: null,
  offered: null,
  hydrated: false,
  choose: locale => {
    set({ choice: locale, locale: effectiveLocale(locale, get().offered) })
    AsyncStorage.setItem(KEY, locale).catch(() => {})
  },
  offer: offered => {
    set({ offered, locale: effectiveLocale(get().choice, offered) })
    AsyncStorage.setItem(OFFERED_KEY, JSON.stringify(offered)).catch(() => {})
  },
  hydrate: async () => {
    const [saved, stored] = await Promise.all([AsyncStorage.getItem(KEY).catch(() => null), AsyncStorage.getItem(OFFERED_KEY).catch(() => null)])
    let offered: OfferedLocales | null = null
    try {
      offered = parseOffered(stored ? JSON.parse(stored) : null)
    } catch {}
    // A fresher answer from the store may have landed while we read.
    offered = get().offered ?? offered
    const choice = isLocale(saved) ? saved : null
    set({ choice, offered, locale: effectiveLocale(choice, offered), hydrated: true })
  },
}))

export const currentLocale = () => useLocaleStore.getState().locale
