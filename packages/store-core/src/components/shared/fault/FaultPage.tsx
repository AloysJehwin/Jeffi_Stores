'use client'

import { startTransition, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import FaultScreen from './FaultScreen'
import { faultRef, reportFault } from '@/lib/client/fault-report'
import { isReleaseSkew, RELOAD_KEPT, reloadFor } from '@/lib/client/release-skew'

// What every app's error.tsx shows: a fault below a layout appears inside it (menu, header and footer stay), in the
// person's language, with Try again, Back and the reference. A page older than the release reloads itself instead,
// once and without a word, where release-skew allows it (reloadFor); else it says the page was updated, with Reload.
export default function FaultPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations('common.fault')
  const router = useRouter()
  const skew = isReleaseSkew(error)
  const ref = faultRef(error)
  // Blank while it is decided, so the words never flash before a reload.
  const [reloading, setReloading] = useState(skew)

  useEffect(() => {
    if (!skew) {
      reportFault(error, 'boundary', ref)
      return
    }
    reportFault(error, 'release', ref)
    let alive = true
    const kept = () => setReloading(false)
    window.addEventListener(RELOAD_KEPT, kept)
    void reloadFor(error).then(r => alive && setReloading(r))
    return () => {
      alive = false
      window.removeEventListener(RELOAD_KEPT, kept)
    }
  }, [error, skew, ref])

  if (reloading) return <div aria-busy="true" className="min-h-[60vh]" />
  const retry = () => {
    if (skew) return window.location.reload()
    // A server part that failed is drawn again only after a refresh; reset alone shows the same answer.
    startTransition(() => {
      router.refresh()
      reset()
    })
  }
  return (
    <FaultScreen
      texts={{
        title: t(skew ? 'updatedTitle' : 'title'),
        body: t(skew ? 'updatedBody' : 'body'),
        retry: t(skew ? 'reload' : 'retry'),
        back: t('back'),
        reference: t('reference'),
        copy: t('copy'),
        copied: t('copied'),
      }}
      reference={ref}
      onRetry={retry}
    />
  )
}
