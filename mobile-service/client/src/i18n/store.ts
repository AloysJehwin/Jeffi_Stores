import { I18nManager, Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { DEFAULT_LOCALE, isLocale, isOffered, matchLocale, type Locale } from '@jeffi/i18n'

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

// A beta language is the store owner's choice; a hidden one is offered nowhere.
const usable = (code: unknown): code is Locale => isOffered(code, { beta: true })

/** Only well-formed values; null for anything else (an older backend sends none). A hidden language drops out, a
 *  hidden default becomes English. */
export function parseOffered(raw: unknown): OfferedLocales | null {
  const r = raw as { default?: unknown; enabled?: unknown } | null
  if (!r || !isLocale(r.default) || !Array.isArray(r.enabled)) return null
  const fallback = usable(r.default) ? r.default : DEFAULT_LOCALE
  const enabled = r.enabled.filter(usable)
  return { default: fallback, enabled: enabled.includes(fallback) ? enabled : [fallback, ...enabled] }
}

/** The person's pick when the store offers it, else the phone's language, else the store's default. Until the store
 *  has said, only a live language: a beta one needs a store that enabled it. */
export function effectiveLocale(wanted: Locale | null, offered: OfferedLocales | null, device: Locale = deviceLocale()): Locale {
  if (!offered) return wanted && isOffered(wanted) ? wanted : isOffered(device) ? device : DEFAULT_LOCALE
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
  /** Resolves once the choice is kept on the phone. */
  choose: (locale: Locale) => Promise<void>
  offer: (offered: OfferedLocales) => void
  hydrate: () => Promise<void>
}

export const useLocaleStore = create<LocaleState>((set, get) => ({
  // Until the store has said, a beta phone language reads English (effectiveLocale).
  locale: effectiveLocale(null, null),
  choice: null,
  offered: null,
  hydrated: false,
  choose: locale => {
    set({ choice: locale, locale: effectiveLocale(locale, get().offered) })
    return AsyncStorage.setItem(KEY, locale).catch(() => {})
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
