'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { openTarget } from '@/lib/admin/open-link'
import { handOff, inApp, replaceWith } from '@/lib/client/open-handoff'

/** The hand-over page (admin/open): an admin already open shows the link, else the link opens right here. */
export default function OpenHandoff({ to }: { to: string | null }) {
  const t = useTranslations('admin.core')
  const [taken, setTaken] = useState<'app' | 'tab' | null>(null)
  const target = useRef('')
  useEffect(() => {
    target.current = openTarget(to, window.location.origin) ?? ap('/admin/home')
    // In the installed app the person is where the link should be.
    if (inApp()) return replaceWith(target.current)
    const stop = new AbortController()
    // On a phone only the installed app takes it: another browser tab would have to be found first.
    handOff(target.current, { tabs: !window.matchMedia('(pointer: coarse)').matches, signal: stop.signal }).then(r => {
      if (stop.signal.aborted) return
      if (!r) return replaceWith(target.current)
      setTaken(r.by)
      // Gone only when the page is on screen elsewhere, and where the browser lets it go; else it says where the page went.
      if (r.visible) window.close()
    })
    return () => stop.abort()
  }, [to])
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-surface p-6 text-center">
      {taken ? (
        <>
          <h1 className="text-xl font-semibold text-foreground">{t(taken === 'app' ? 'pwa.open.inApp' : 'pwa.open.inTab')}</h1>
          <p className="max-w-sm text-sm text-foreground-secondary">{t('pwa.open.closeHint')}</p>
          <button
            type="button"
            onClick={() => replaceWith(target.current)}
            className="h-control whitespace-nowrap rounded-lg border border-border-default bg-surface-elevated px-5 text-sm font-medium text-foreground transition-colors hover:bg-surface-secondary"
          >
            {t('pwa.open.here')}
          </button>
        </>
      ) : (
        <p role="status" className="text-sm text-foreground-secondary">
          {t('pwa.open.opening')}
        </p>
      )}
    </main>
  )
}
