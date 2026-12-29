'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmDialog } from '@/components/admin/kit/dialog'
import { isOpenPage, launchTarget } from '@/lib/admin/open-link'
import { pageUsed, unsavedWork } from '@/lib/client/live-refresh'
import { takeHandoffs } from '@/lib/client/open-handoff'

type LaunchQueue = { setConsumer(consumer: (params: { targetURL?: string }) => void): void }

/** Links from outside open in this admin: the installed app's launches (manifest launch_handler: focus-existing)
 * and the hand-over page's requests (lib/client/open-handoff). */
export default function AdminOpenHandoff() {
  const router = useRouter()
  const t = useTranslations('admin.core')
  const [asking, setAsking] = useState<string | null>(null)
  useEffect(() => {
    // Never from inside the store previews.
    if (window.self !== window.top) return
    const go = (to: string) => {
      router.push(to)
      window.focus()
    }
    const stop = takeHandoffs(go)
    const queue = (window as unknown as { launchQueue?: LaunchQueue }).launchQueue
    queue?.setConsumer(({ targetURL }) => {
      const here = window.location
      if (isOpenPage(here.pathname)) return
      const to = launchTarget(targetURL, here.origin)
      // The app's own icon (its start_url, ?source=pwa) only brings the window forward.
      if (!to || to === here.pathname + here.search + here.hash || /[?&]source=pwa(?:[&#]|$)/.test(to)) return
      // The window is in front now: ask before leaving work on the page, saved or guarded or not.
      if (pageUsed() || unsavedWork()) setAsking(to)
      else go(to)
    })
    return stop
  }, [router])
  if (!asking) return null
  return (
    <ConfirmDialog
      open
      variant="danger"
      title={t('pwa.open.unsavedTitle')}
      message={t('pwa.open.unsaved')}
      confirmLabel={t('pwa.open.leave')}
      onClose={ok => {
        setAsking(null)
        if (ok) router.push(asking)
      }}
    />
  )
}
