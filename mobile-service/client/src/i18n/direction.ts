import { DevSettings, I18nManager } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Updates from 'expo-updates'
import { localeDir, type Locale } from '@jeffi/i18n'
import { flagsFor, turnFor, type Dir } from './turn'

const TRIED_KEY = 'app-rtl-tried'

/** The layout's direction for this run. React Native reads it once at start (I18nManager), on both systems. */
export const layoutDir = (): Dir => (I18nManager.isRTL ? 'rtl' : 'ltr')

/**
 * Turns the layout when the language's direction differs from this run's. RN 0.88 keeps the flags in
 * SharedPreferences (Android, effective only with android:supportsRtl, which Expo's manifest sets) and
 * NSUserDefaults (iOS) and reads them at the next start. Only the language screen may reload.
 */
export async function applyDirection(locale: Locale, mayReload = false): Promise<void> {
  const wanted = localeDir(locale) as Dir
  const tried = await AsyncStorage.getItem(TRIED_KEY).catch(() => null)
  const turn = turnFor(wanted, layoutDir(), tried, mayReload)
  if (turn.clearTried) await AsyncStorage.removeItem(TRIED_KEY).catch(() => {})
  if (turn.action === 'none') return
  const flags = flagsFor(wanted)
  try {
    I18nManager.allowRTL(flags.allowRTL)
    I18nManager.forceRTL(flags.forceRTL)
  } catch {
    return
  }
  if (turn.action !== 'reload') return
  // Remembered before the reload: if the phone keeps the old direction, the next run doesn't try again.
  await AsyncStorage.setItem(TRIED_KEY, wanted).catch(() => {})
  try {
    // A development build has no update reload; Expo Go ignores both, and the change waits for the next start.
    if (__DEV__) DevSettings.reload()
    else await Updates.reloadAsync()
  } catch {}
}
