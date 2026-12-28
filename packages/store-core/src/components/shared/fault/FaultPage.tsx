'use client'

import { startTransition, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import FaultScreen from './FaultScreen'
import { faultRef, reportFault } from '@/lib/client/fault-report'
import { isReleaseSkew, RELOAD_KEPT, releaseReloadUnderway, reloadForRelease } from '@/lib/client/release-skew'

// What every app's error.tsx shows: a fault below a layout appears inside it (menu, header and footer stay), in the
// person's language, with Try again, Back and the reference. A page older than the release reloads itself instead,
// once and without a word; only if that would repeat does it say so.
export default function FaultPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations('common.fault')
  const router = useRouter()
  const skew = isReleaseSkew(error)
  const ref = faultRef(error)
  const [reloading, setReloading] = useState(() => skew && releaseReloadUnderway())

  useEffect(() => {
    if (!skew) {
      reportFault(error, 'boundary', ref)
      return
    }
    reportFault(error, 'release', ref)
    const kept = () => setReloading(false)
    window.addEventListener(RELOAD_KEPT, kept)
    setReloading(reloadForRelease())
    return () => window.removeEventListener(RELOAD_KEPT, kept)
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
