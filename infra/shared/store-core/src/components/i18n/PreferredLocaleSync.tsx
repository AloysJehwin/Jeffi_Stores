'use client'

import { useEffect } from 'react'
import { useAuthOptional } from '@/contexts/AuthContext'
import { ownLocaleAction, saveLocaleAction } from '@/lib/i18n/set-locale-action'
import { planLocaleSync } from '@/lib/i18n/locale-sync'
import { useLocaleRouting } from './LocaleRouting'
import { readLocaleCookie, rememberLocale, switchLanguage } from './LanguageSwitcher'

const MARK = 'jeffi_locale_sync'

function synced(userId: string): boolean {
  try {
    if (sessionStorage.getItem(MARK) === userId) return true
    sessionStorage.setItem(MARK, userId)
  } catch {}
  return false
}

/** Storefront only: on sign-in, the language saved on the account follows the customer to this device; an account with none
 *  takes the one they read the shop in. */
export default function PreferredLocaleSync() {
  const userId = useAuthOptional()?.user?.id
  const { locale, defaultLocale, enabled, prefixed } = useLocaleRouting()

  useEffect(() => {
    // Once per tab and account: later pages already carry the cookie.
    if (!userId || !prefixed || enabled.length < 2 || synced(userId)) return
    // No cancel on cleanup: the mark is already set, so a re-run (strict mode) would never act.
    void ownLocaleAction()
      .catch(() => null)
      .then(saved => {
        const plan = planLocaleSync({ saved, cookie: readLocaleCookie(), current: locale, defaultLocale, enabled })
        if (plan.kind === 'adopt') {
          rememberLocale(plan.locale)
          void saveLocaleAction(plan.locale).catch(() => null)
        } else if (plan.kind === 'apply') {
          if (plan.reload) void switchLanguage(plan.locale, { defaultLocale, prefixed })
          else rememberLocale(plan.locale)
        }
      })
  }, [userId, prefixed, enabled, locale, defaultLocale])

  return null
}
