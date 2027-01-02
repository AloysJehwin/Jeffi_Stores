'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { AlertCircle, ArrowRight, Check, Eye } from 'lucide-react'
import { noteCls, primaryBtn, secondaryBtn } from '../ui'
import { studioGet, type StudioView } from './api'
import { LiveBuildLine, liveBuild } from './LiveBuild'

// The wizard's other steps while the AI builds the site in the background: how far it has got, and the way back to
// Your site to watch it live. A build that ends while the owner is elsewhere says so until they go and look.

const POLL_MS = 5000

/** Hidden for a theme or our standard pages, and on Your site and Review, which draw the build themselves. */
export const buildBannerHidden = (mode: string, step: string) => mode !== 'ai' || step === 'site' || step === 'review'

export default function SiteBuildBanner({
  hidden = false,
  onOpen,
  onView,
}: {
  /** On Your site (and Review), which show the build themselves: no banner and no polling. */
  hidden?: boolean
  onOpen: () => void
  /** Each look at the studio, so the wizard's summary stays current. */
  onView?: (v: StudioView) => void
}) {
  const t = useTranslations('controller.ecom')
  const [view, setView] = useState<StudioView | null>(null)
  const [ended, setEnded] = useState(false)
  const followed = useRef(false)
  const report = useRef(onView)
  report.current = onView

  useEffect(() => {
    if (hidden) {
      followed.current = false
      setEnded(false)
      setView(null)
      return
    }
    let stop = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = async () => {
      const v = await studioGet().catch(() => null)
      if (stop) return
      if (!v) {
        if (followed.current) timer = setTimeout(load, POLL_MS * 3)
        return
      }
      setView(v)
      report.current?.(v)
      if (v.session?.status === 'building') {
        followed.current = true
        timer = setTimeout(load, POLL_MS)
      } else if (followed.current) setEnded(true)
    }
    void load()
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [hidden])

  if (hidden || !view) return null
  const live = liveBuild(view.session, t)
  const row = `${noteCls} mb-6 flex flex-wrap items-center justify-between gap-3`
  if (live)
    return (
      <div className={`${row} org-mist`}>
        <LiveBuildLine live={live} className="flex-1 basis-56" />
        <button type="button" onClick={onOpen} className={`${primaryBtn} max-sm:w-full`}>
          <Eye className="h-4 w-4" aria-hidden /> {t('studio.live.watch')}
        </button>
      </div>
    )
  if (!ended) return null
  if (view.session?.status === 'ready')
    return (
      <div className={`${row} org-mint`} role="status">
        <span className="inline-flex min-w-0 items-center gap-2 font-semibold org-mint-text">
          <Check className="h-4 w-4 shrink-0" strokeWidth={3} aria-hidden /> {t('studio.build.ready')}
        </span>
        <button type="button" onClick={onOpen} className={`${secondaryBtn} max-sm:w-full`}>
          {t('studio.site.seeSite')} <ArrowRight className="h-4 w-4" aria-hidden />
        </button>
      </div>
    )
  if (view.session?.status !== 'failed') return null
  return (
    <div className={`${row} org-blush`} role="status">
      <span className="inline-flex min-w-0 items-start gap-2 org-ink-soft">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span className="min-w-0">
          {t.rich('studio.review.failed', {
            back: chunks => (
              <button type="button" onClick={onOpen} className="font-semibold text-foreground underline underline-offset-2 max-md:relative max-md:hit-44">
                {chunks}
              </button>
            ),
          })}
        </span>
      </span>
    </div>
  )
}
