'use client'

import { useEffect } from 'react'
import { useLocale, useMessages } from 'next-intl'
import { restorePlace } from '@/lib/client/keep-place'
import { watchInteraction } from '@/lib/client/live-refresh'
import { reportFault, type FaultKind } from '@/lib/client/fault-report'
import { rememberFaultTexts } from '@/lib/client/fault-texts'
import { isReleaseSkew, reloadFor, watchReleaseSkew } from '@/lib/client/release-skew'

// Mounted once in each app's root layout. A page older than the release loads itself again (release-skew), with what
// was typed put back; faults that no error page catches (a click handler, a promise) go to our log; and the fault texts
// are kept for global-error, which draws outside the providers.

/** Faults that are not ours or not faults: another site's script, a cancelled request, the browser's layout notes. */
export function ignoredFault(err: unknown, filename?: string): boolean {
  const e = err as { name?: unknown; message?: unknown; digest?: unknown } | null
  const message = typeof err === 'string' ? err : typeof e?.message === 'string' ? e.message : ''
  if (e?.name === 'AbortError' || /^Script error\.?$/.test(message) || /ResizeObserver loop/.test(message)) return true
  // Next's redirect and not-found travel as errors: they are its way to go on, not faults.
  if (typeof e?.digest === 'string' && /^NEXT_(?:REDIRECT|NOT_FOUND|HTTP_ERROR_FALLBACK)/.test(e.digest)) return true
  if (filename && typeof window !== 'undefined') {
    try {
      return new URL(filename, window.location.href).origin !== window.location.origin
    } catch {
      return false
    }
  }
  return false
}

function caught(err: unknown, kind: FaultKind, filename?: string) {
  if (isReleaseSkew(err)) {
    // No error page here: a page that stays (in use, or no newer release) keeps going, and its next link brings the release.
    reportFault(err, 'release')
    void reloadFor(err)
    return
  }
  if (!ignoredFault(err, filename)) reportFault(err, kind)
}

export default function FaultWatch() {
  const locale = useLocale()
  const texts = (useMessages() as { common?: { fault?: unknown } }).common?.fault
  useEffect(() => rememberFaultTexts(locale, texts), [locale, texts])

  useEffect(() => {
    const unwatch = watchInteraction()
    const settled = restorePlace()
    const stopSkew = watchReleaseSkew()
    const onError = (e: ErrorEvent) => caught(e.error ?? e.message, 'window', e.filename)
    const onRejection = (e: PromiseRejectionEvent) => caught(e.reason, 'rejection')
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    return () => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
      stopSkew()
      settled()
      unwatch()
    }
  }, [])
  return null
}
