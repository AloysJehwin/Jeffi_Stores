import AsyncStorage from '@react-native-async-storage/async-storage'
import type { Locale } from '@jeffi/i18n'
import { getAccountLocale, putAccountLocale } from '../api/locale'
import { useAuthStore } from '../stores/authStore'
import { applyDirection } from './direction'
import { useLocaleStore } from './store'

// The user id whose save failed; it is sent again instead of being overwritten by the account's older value.
const UNSAVED_KEY = 'app-locale-unsaved'

async function save(userId: string, locale: Locale) {
  // Marked first: a reload that cuts the request off sends it again at the next start.
  await AsyncStorage.setItem(UNSAVED_KEY, userId).catch(() => {})
  try {
    await putAccountLocale(locale)
    await AsyncStorage.removeItem(UNSAVED_KEY)
  } catch {
    await AsyncStorage.setItem(UNSAVED_KEY, userId).catch(() => {})
  }
}

const settle = (p: Promise<unknown>, ms: number) => Promise.race([p, new Promise(resolve => setTimeout(resolve, ms))])

/** The language picker: this phone now, and the account when signed in. Then, when the reading direction changes,
 *  the layout turns and the app reloads: the choice is kept before that. */
export async function pickLanguage(locale: Locale) {
  const kept = useLocaleStore.getState().choose(locale)
  const userId = useAuthStore.getState().user?.id
  const sent = userId ? save(userId, locale) : Promise.resolve()
  await kept
  await settle(sent, 4000)
  await applyDirection(useLocaleStore.getState().locale, true)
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
