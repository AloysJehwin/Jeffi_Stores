'use server'

// gate: own session. Writes only the caller's own preferred_locale, found from their session cookie; a caller with
// no session changes nothing. The language cookie itself is set in the browser.
import { isLocale } from '@jeffi/i18n'
import { intlApp } from './surfaces'

export async function saveLocaleAction(locale: string): Promise<{ saved: boolean }> {
  if (!isLocale(locale)) return { saved: false }
  const [{ currentPrincipal }, { setPreferredLocale }] = await Promise.all([import('./principal'), import('./preference')])
  const principal = await currentPrincipal(intlApp())
  return { saved: principal ? await setPreferredLocale(principal, locale) : false }
}
