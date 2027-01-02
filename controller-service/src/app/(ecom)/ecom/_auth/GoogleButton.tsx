'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import type { GoogleOAuthResult } from '@/lib/client/google-oauth-popup'
import { trackOwnerAuth } from '@controller/lib/client/ecom-analytics'
import { useLeaveTo } from '@/components/auth/useLeaveTo'
import { afterAuth, Spinner } from './parts'

// The page leaves for Google and comes back: the tick waits here.
const TICKED = 'ecom-terms'

// Google sign-in — uses the same popup OAuth flow as the storefront (returns an
// access token from Google), then posts it to the ecom owner auth route. This
// avoids Google Identity Services One Tap, which needs stricter origin config.
export default function GoogleButton({
  mode,
  onboardQuery,
  returnTo,
  accepted,
  onAskTerms,
  onNewAccount,
  onError,
}: {
  mode: 'signup' | 'signin'
  onboardQuery: string | null
  returnTo: string | null
  accepted: boolean
  /** The sign-up's box isn't ticked yet. */
  onAskTerms: () => void
  /** Google proved an email no account has: the terms come first. */
  onNewAccount: (email: string, accessToken: string) => void
  onError: (m: string) => void
}) {
  const t = useTranslations('controller.ecom')
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const { leaving, go } = useLeaveTo()

  // Back from Google in this tab: finish sign-in with the returned token.
  useEffect(() => {
    if (/(^|[#&])access_token=/.test(window.location.hash)) setBusy(true)
    import('@/lib/client/google-oauth-popup').then(m => {
      const r = m.consumeGoogleRedirect()
      if (r) start(r)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function start(returned?: GoogleOAuthResult) {
    if (!returned && mode === 'signup' && !accepted) return onAskTerms()
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
    if (!clientId) {
      onError(t('auth.googleNotConfigured'))
      return
    }
    setBusy(true)
    const acceptTerms = returned ? takeTick() : accepted
    try {
      if (!returned) keepTick(accepted)
      const { openGoogleOAuthPopup } = await import('@/lib/client/google-oauth-popup')
      const result = returned ?? (await openGoogleOAuthPopup({ clientId }))
      if (!result.accessToken) {
        if (result.error && result.error !== 'popup_closed') onError(result.error)
        return
      }
      const res = await fetch('/api/ecom/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken: result.accessToken, acceptTerms }),
      })
      const data = await res.json()
      if (!res.ok) {
        onError(data.error || t('auth.googleFailed'))
        return
      }
      if (data.needTerms) return onNewAccount(data.email, result.accessToken)
      trackOwnerAuth(mode, 'google')
      go(afterAuth(mode, onboardQuery, returnTo))
      router.refresh()
    } catch {
      onError(t('auth.networkError'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        onClick={() => start()}
        disabled={busy || leaving}
        className="org-mist org-mist-hover w-full inline-flex items-center justify-center gap-2 rounded-full py-3 max-md:min-h-control max-md:py-1.5 text-sm font-semibold text-foreground transition-colors disabled:opacity-50"
      >
        {busy || leaving ? (
          <Spinner />
        ) : (
          <svg className="w-4 h-4" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z"
            />
            <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84z" />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84C6.71 7.3 9.14 5.38 12 5.38z"
            />
          </svg>
        )}
        {busy || leaving ? t('auth.signingIn') : t('auth.continueGoogle')}
      </button>
    </>
  )
}

function keepTick(on: boolean) {
  try {
    if (on) sessionStorage.setItem(TICKED, '1')
    else sessionStorage.removeItem(TICKED)
  } catch {}
}

function takeTick(): boolean {
  try {
    const on = sessionStorage.getItem(TICKED) === '1'
    sessionStorage.removeItem(TICKED)
    return on
  } catch {
    return false
  }
}
