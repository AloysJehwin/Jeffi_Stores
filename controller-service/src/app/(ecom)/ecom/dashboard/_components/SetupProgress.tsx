'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { AlertTriangle, CheckCircle2, Circle, Clock, Loader2, MinusCircle, XCircle } from 'lucide-react'
import { useStoreZone } from '@controller/components/ecom/StoreRegion'
import type { OwnerPipelineView, StepStatus } from '@controller/lib/provisioning/pipeline-view'
import type { SetupOutcome } from '@/lib/tenant-registry/provisioning'
import StoreClosed from './StoreClosed'
import ProgressRing from './ProgressRing'
import { RISE, rise } from './rise'

const ICON: Record<StepStatus, { icon: typeof Circle; cls: string }> = {
  queued: { icon: Circle, cls: 'text-foreground-muted' },
  running: { icon: Loader2, cls: 'org-burgundy-text animate-spin motion-reduce:animate-none' },
  waiting: { icon: Clock, cls: 'org-gold-text' },
  success: { icon: CheckCircle2, cls: 'org-sage-text' },
  failed: { icon: XCircle, cls: 'text-[var(--org-burgundy-deep)]' },
  skipped: { icon: MinusCircle, cls: 'text-foreground-muted' },
  warning: { icon: AlertTriangle, cls: 'org-gold-text' },
}

const minutes = (t: ReturnType<typeof useTranslations>, ms: number | null) =>
  ms == null ? '' : ms < 60_000 ? t('console.setup.seconds', { count: Math.max(1, Math.round(ms / 1000)) }) : t('console.setup.minutes', { count: Math.round(ms / 60_000) })

/** The owner's live view of their store being set up. Polls until it is done, stopped or closed, then refreshes the page. */
export default function SetupProgress({ tenantId, slug }: { tenantId: string; slug: string }) {
  const t = useTranslations('controller.ecom')
  const router = useRouter()
  const zone = useStoreZone()
  const [p, setP] = useState<OwnerPipelineView | null>(null)
  const [outcome, setOutcome] = useState<SetupOutcome | null>(null)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let stop = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      try {
        const res = await fetch(`/api/ecom/provisioning?tenantId=${tenantId}`, { cache: 'no-store' })
        const d = res.ok ? await res.json() : null
        if (stop) return
        setP(d?.pipeline ?? null)
        setOutcome(d?.outcome ?? null)
        setLoaded(true)
        // Stopped: keep polling until its teardown has closed it.
        if (d?.outcome?.closed) {
          router.refresh()
          return
        }
        if (d?.pipeline?.status === 'success') {
          router.refresh()
          return
        }
        if (d?.pipeline?.status === 'failed') return
      } catch {
        /* try again next tick */
      }
      if (!stop) timer = setTimeout(tick, 5000)
    }
    tick()
    return () => {
      stop = true
      if (timer) clearTimeout(timer)
    }
  }, [tenantId, router])

  if (outcome) return <StoreClosed outcome={outcome} slug={slug} zone={zone} />

  if (!p) {
    return (
      <div className="flex items-center gap-2 text-sm text-foreground-secondary">
        <span className="w-4 h-4 shrink-0 border-2 border-[var(--org-burgundy)] border-t-transparent rounded-full animate-spin" />
        <span className="min-w-0 break-words">{loaded ? t('console.setup.provisioning') : t('console.setup.checking')}</span>
      </div>
    )
  }

  const running = !p.failed && p.status !== 'success'
  return (
    <div className="min-w-0 space-y-4">
      <div className="flex items-center gap-4">
        <ProgressRing done={p.progress.done} total={p.progress.total} label={t('console.setup.progressLabel')} color={p.failed ? 'var(--org-burgundy-deep)' : undefined} />
        <div className="min-w-0 flex-1 text-sm">
          <div className="flex min-w-0 items-center gap-2.5 font-medium text-foreground">
            {running && <span aria-hidden className="ecom-live-dot shrink-0" />}
            <span className="min-w-0 break-words">
              {p.failed ? t('console.setup.paused') : p.status === 'success' ? t('console.setup.ready') : (p.current ?? t('console.setup.starting'))}
            </span>
          </div>
          <div className="mt-0.5 text-xs tabular-nums text-foreground-muted">
            {p.progress.done}/{p.progress.total}
          </div>
        </div>
      </div>
      <ol className="space-y-1.5">
        {p.jobs.map((j, i) => {
          const { icon: Icon, cls } = ICON[j.status]
          return (
            <li key={j.id} className={`flex items-center gap-2 text-sm min-w-0 ${RISE}`} style={rise(i * 50)}>
              <Icon className={`w-4 h-4 shrink-0 ${cls}`} />
              <span className={`min-w-0 flex-1 break-words ${j.status === 'queued' ? 'text-foreground-muted' : 'text-foreground'}`}>{j.label}</span>
              {j.durationMs != null && j.status !== 'queued' && <span className="shrink-0 text-xs tabular-nums text-foreground-muted">{minutes(t, j.durationMs)}</span>}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
