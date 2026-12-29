'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { studioErrorText, studioGet, studioStream, type StudioView } from './api'
import StudioPreview, { DeviceToggle, usePreviewDevice } from './StudioPreview'
import PageAssembling from './PageAssembling'
import { pageName } from './PlanStep'
import { designingText, liveBuild, newestPage } from './LiveBuild'
import { paysHere, waitsForPlan } from './pay'
import { secondaryBtn } from '../ui'

// A look at the owner's site: the preview when it is built, its progress while it builds (polled; the build runs on the
// server, so the application can be sent meanwhile), a short note otherwise. On the Review step it leads back to Your
// site, and a paid design that stopped is tried again from here; while the store is set up (`setup`) it follows the AI
// design from before it starts until it is ready, and shows nothing when there is none. While it builds, the preview is
// drawn again as each page is finished and moves to it, unless the owner picked a page.

const POLL_MS = 5000

export default function ReviewSitePreview({
  onEdit = () => {},
  onView,
  setup = false,
  themeMode = false,
}: {
  onEdit?: () => void
  /** Each look at the studio, so the wizard's summary stays current. */
  onView?: (v: StudioView) => void
  setup?: boolean
  /** A ready-made theme is chosen, so an unbuilt AI design doesn't count. */
  themeMode?: boolean
}) {
  const t = useTranslations('controller.ecom')
  const [view, setView] = useState<StudioView | null>(null)
  const [error, setError] = useState(false)
  const [page, setPage] = useState('store:home')
  const picked = useRef(false)
  const [device, setDevice] = usePreviewDevice()
  const [version, setVersion] = useState(0)
  // Each start of a fresh look (a build tried again from here); and that try, with what went wrong.
  const [round, setRound] = useState(0)
  const [retrying, setRetrying] = useState(false)
  const [retryErr, setRetryErr] = useState<string | null>(null)
  const report = useRef(onView)
  report.current = onView
  const s = view?.session ?? null
  const building = s?.status === 'building'

  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    // The pages already drawn (none before the first look), and whether the last look found the site building.
    let seen: Set<string> | null = null
    let wasBuilding = false
    const load = async () => {
      try {
        const v = await studioGet({ setup })
        if (!alive) return
        setView(v)
        setError(false)
        report.current?.(v)
        const keys = Object.keys(v.session?.pages ?? {})
        const fresh = seen ? keys.filter(k => !seen!.has(k)) : []
        seen = new Set(keys)
        const building = v.session?.status === 'building'
        // Drawn again when a page is finished, and once more when the build ends (the product photos come last).
        if (fresh.length || (wasBuilding && !building)) setVersion(n => n + 1)
        wasBuilding = building
        const latest = newestPage(v.session, fresh)
        if (latest && !picked.current) setPage(latest)
        if (building || (setup && v.session?.direction && v.session.status !== 'ready')) timer = setTimeout(load, POLL_MS)
      } catch {
        if (!alive) return
        setError(true)
        timer = setTimeout(load, POLL_MS * 3)
      }
    }
    void load()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [setup, round])

  // The build runs on the server: it is followed here from its start, and read once more when the try ends.
  const tryAgain = () => {
    setRetrying(true)
    setRetryErr(null)
    studioStream('generate', {}, event => event === 'start' && setRound(n => n + 1))
      .catch(e => setRetryErr(studioErrorText(t, (e as Error).message)))
      .finally(() => {
        setRetrying(false)
        setRound(n => n + 1)
      })
  }

  const built = s ? Object.keys(s.pages ?? {}).length : 0
  const planned = (s?.plan?.pages ?? []).filter(p => p.enabled && !p.key.startsWith('store:announcement') && s?.pages?.[p.key])
  const total = (s?.plan?.pages ?? []).filter(p => p.enabled).length
  const homeReady = !!s?.pages?.['store:home']
  const failed = !!s && !building && (s.status === 'failed' || !homeReady)
  const waits = waitsForPlan(view) && !building && !built
  const paid = view?.allowance.designPaid
  // A theme paid for and none applied: the store opens with the default theme.
  const themePaid = themeMode && !!paid && !built && !building
  // Not paid for: Review waits for the payment in Your site, or for the standard design.
  const unpaid = paysHere(view) && !building && !built
  const aiOut = view?.ai?.available === false
  // Tried again from here: a design paid for (or begun) whose budget is left, while the AI is reachable.
  const canRetry = !setup && !aiOut && view?.allowance.free !== 'used'
  const live = liveBuild(s, t)
  const now = live && designingText(live, t)
  const homeSec = building ? s?.progress?.sections?.['store:home'] : undefined
  const back = (chunks: React.ReactNode) => <Back onEdit={onEdit}>{chunks}</Back>

  if (setup && !s?.direction) return null
  let body: React.ReactNode
  if (!view && !error) {
    body = <Note spin>{t('studio.review.loading')}</Note>
  } else if (themePaid) {
    body = <Note>{t.rich('studio.review.themePaid', { back })}</Note>
  } else if (!s || (themeMode && waits)) {
    body = <Note>{t.rich('studio.review.notDesigned', { back })}</Note>
  } else if (setup && !homeReady && !building) {
    body = <Note spin>{s.status === 'failed' ? t('studio.review.retrying') : t('studio.review.starting')}</Note>
  } else if (waits) {
    body = <Note>{s.direction ? t.rich('studio.review.saved', { style: s.direction.name, back }) : t.rich('studio.review.pickLook', { back })}</Note>
  } else if (unpaid) {
    body = <Note>{t.rich('studio.review.payFirst', { back })}</Note>
  } else if (building && !homeReady) {
    body = (
      <div className="h-64 overflow-hidden rounded-xl border border-border-default">
        <PageAssembling progress={homeSec ? homeSec.index / Math.max(1, homeSec.total) : total ? planned.length / total : 0}>
          <Note spin>
            {total ? t('studio.review.buildingCount', { done: planned.length, total }) : t('studio.review.building')}
            {now && <span className="mt-1 block text-xs [overflow-wrap:anywhere]">{now}</span>}
            {!setup && <span className="mt-1 block text-xs">{t('studio.review.keepsBuilding')}</span>}
          </Note>
        </PageAssembling>
      </div>
    )
  } else if (failed && paid === 'ai' && aiOut && !setup) {
    body = <Note>{t('studio.site.paidAiOut')}</Note>
  } else if (failed) {
    body = canRetry ? (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Note warn>{retryErr ?? t('studio.review.stopped')}</Note>
        <button type="button" onClick={tryAgain} disabled={retrying} className={`${secondaryBtn} max-sm:w-full`}>
          {retrying ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />} {t('studio.build.tryAgain')}
        </button>
      </div>
    ) : (
      <Note warn>
        {t.rich('studio.review.failed', { back })}
      </Note>
    )
  } else {
    body = (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {planned.length > 1 && (
              <div className="min-w-0 max-w-full">
                <AdminSelect
                  sm
                  value={page}
                  onChange={v => {
                    picked.current = true
                    setPage(v)
                  }}
                  ariaLabel={t('studio.review.pageSelect')}
                  options={planned.map(p => ({ value: p.key, label: pageName(t, p.label) }))}
                />
              </div>
            )}
            {building && (
              <span className="flex min-w-0 items-start gap-1.5 text-xs text-foreground-secondary" role="status">
                <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />
                <span className="min-w-0">
                  {t('studio.review.stillBuilding', { done: planned.length, total })}
                  {now && <span className="block [overflow-wrap:anywhere]">{now}</span>}
                  {!setup && <span className="block">{t('studio.review.keepsBuilding')}</span>}
                </span>
              </span>
            )}
          </div>
          <DeviceToggle value={device} onChange={setDevice} />
        </div>
        <StudioPreview sessionId={s.id} page={page} device={device} version={version} />
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-border-default bg-surface-elevated p-4 sm:p-5">
      <div className="mb-3 text-sm font-semibold text-foreground">{t('studio.yourSite')}</div>
      {body}
    </div>
  )
}

function Note({ children, spin, warn }: { children: React.ReactNode; spin?: boolean; warn?: boolean }) {
  return (
    <p className="flex min-w-0 items-start gap-2 text-sm text-foreground-secondary motion-safe:animate-fade-in" role="status">
      {spin ? <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" /> : warn ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" /> : null}
      <span className="min-w-0">{children}</span>
    </p>
  )
}

function Back({ onEdit, children }: { onEdit: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onEdit} className="font-semibold text-foreground underline underline-offset-2 max-md:relative max-md:hit-44">
      {children}
    </button>
  )
}
