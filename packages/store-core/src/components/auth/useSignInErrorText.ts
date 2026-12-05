'use client'

import { useTranslations } from 'next-intl'
import { OAUTH_ERRORS } from '@/lib/auth/social/types'

// The Google popup helper reports these in English; anything else is shown as it came.
const POPUP_KEYS: Record<string, string> = {
  'Popup was blocked. Please allow popups and try again.': 'social.popupBlocked',
  'Sign-in timed out. Please try again.': 'social.popupTimeout',
}

/** The OAuth callback's error code, or a Google popup error, in the visitor's language. */
export function useSignInErrorText() {
  const t = useTranslations('auth')
  return {
    oauth: (code: string | null | undefined) => {
      if (!code) return ''
      const key = code === 'not_available' ? 'notAvailable' : code in OAUTH_ERRORS ? code : 'failed'
      return t(`social.errors.${key}`)
    },
    // i18n-keys: auth.social.*
    popup: (message: string) => (POPUP_KEYS[message] ? t(POPUP_KEYS[message]) : message),
  }
}
