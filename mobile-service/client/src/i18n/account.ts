import AsyncStorage from '@react-native-async-storage/async-storage'
import type { Locale } from '@jeffi/i18n'
import { getAccountLocale, putAccountLocale } from '../api/locale'
import { useAuthStore } from '../stores/authStore'
import { useLocaleStore } from './store'

// The user id whose save failed; it is sent again instead of being overwritten by the account's older value.
const UNSAVED_KEY = 'app-locale-unsaved'

async function save(userId: string, locale: Locale) {
  try {
    await putAccountLocale(locale)
    await AsyncStorage.removeItem(UNSAVED_KEY)
  } catch {
    await AsyncStorage.setItem(UNSAVED_KEY, userId).catch(() => {})
  }
}

/** The language picker: this phone now, and the account when signed in. */
export function pickLanguage(locale: Locale) {
  useLocaleStore.getState().choose(locale)
  const userId = useAuthStore.getState().user?.id
  if (userId) void save(userId, locale)
}

/** At launch and sign-in: the account's language wins; an account without one takes this phone's choice. */
export async function syncAccountLocale(userId: string) {
  const before = useLocaleStore.getState().choice
  const unsaved = await AsyncStorage.getItem(UNSAVED_KEY).catch(() => null)
  if (unsaved === userId && before) return save(userId, before)
  const saved = await getAccountLocale().catch(() => undefined)
  // Unreachable, or a language was picked while we asked.
  if (saved === undefined || useLocaleStore.getState().choice !== before) return
  if (saved) useLocaleStore.getState().choose(saved)
  else if (before) await save(userId, before)
}
