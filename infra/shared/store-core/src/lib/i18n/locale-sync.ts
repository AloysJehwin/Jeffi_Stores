// What to do when a customer signs in on a storefront with more than one language.
import type { Locale } from '@jeffi/i18n'

export type LocaleSyncPlan =
  /** Their saved language wins: set the cookie, and reload in it when the page is in another. */
  | { kind: 'apply'; locale: Locale; reload: boolean }
  /** Nothing saved yet: keep the language they picked before signing in, else the one they read the shop in. */
  | { kind: 'adopt'; locale: Locale }
  | { kind: 'none' }

export function planLocaleSync(input: {
  saved: Locale | null
  cookie: Locale | null
  current: Locale
  defaultLocale: Locale
  enabled: readonly Locale[]
}): LocaleSyncPlan {
  const { saved, cookie, current, defaultLocale, enabled } = input
  if (saved && enabled.includes(saved)) {
    return saved === cookie ? { kind: 'none' } : { kind: 'apply', locale: saved, reload: saved !== current }
  }
  // A saved language the store no longer offers is left alone.
  if (!saved && cookie && enabled.includes(cookie)) return { kind: 'adopt', locale: cookie }
  // The store's first language needs no saving: messages take it anyway.
  if (!saved && current !== defaultLocale && enabled.includes(current)) return { kind: 'adopt', locale: current }
  return { kind: 'none' }
}
