'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ExternalLink, Loader2, Sparkles } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import type { RevisionView } from '@controller/lib/showcase-builder/revisions'
import { Card } from '../../_components/Card'
import Truncate from '../Truncate'

const btn = 'inline-flex max-w-full items-center justify-center gap-1.5 rounded-full border px-5 py-2 max-md:py-1.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-control'
const primary = `${btn} border-transparent ecom-accent-bg ecom-sheen text-white`
const secondary = `${btn} border-border-default text-foreground hover:bg-surface-secondary`

/** How often a version being made is looked at again. */
const POLL_MS = 15_000
/** The route's refusals, in the owner's language. */
const ERRORS = { building: 'errBuilding', decided: 'errDecided', running: 'errRunning', apply_failed: 'errApply' } as const

/**
 * The new version of the site made from a redesign asked for on a call or WhatsApp: while it is made, ready to preview
 * and publish or discard, or failed (discard). Nothing shows without one.
 */
export default function RevisionCard({ siteId, tenantSlug, initial }: { siteId: string; tenantSlug: string; initial: RevisionView | null }) {
  const t = useTranslations('controller.ecom.showcaseRevision')
  const router = useRouter()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [rev, setRev] = useState(initial)
  const [busy, setBusy] = useState<'publish' | 'discard' | null>(null)
  const query = `?tenant=${encodeURIComponent(tenantSlug)}`
  const api = `/api/ecom/showcase/${siteId}/revision${query}`
  const building = rev?.status === 'building'

  useEffect(() => {
    if (!building) return
    const timer = setInterval(async () => {
      const res = await fetch(api).catch(() => null)
      const data = res?.ok ? await res.json().catch(() => null) : null
      if (!data || !('revision' in data)) return
      setRev(data.revision)
      if (data.revision?.status === 'ready') showToast(t('readyNow'), 'success')
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [building, api, showToast, t])

  if (!rev) return null

  async function act(action: 'publish' | 'discard') {
    const ok = await confirm(
      action === 'publish'
        ? { title: t('publishTitle'), message: t('publishMessage'), confirmLabel: t('publish') }
        : { title: t('discardTitle'), message: t('discardMessage'), confirmLabel: t('discard'), variant: 'danger' }
    )
    if (!ok || !rev) return
    setBusy(action)
    try {
      const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, id: rev.id }) })
      const data = await res.json().catch(() => ({}))
      if ('revision' in data) setRev(data.revision)
      if (!res.ok) {
        const key = ERRORS[data.code as keyof typeof ERRORS]
        showToast(key ? t(key) : t('error'), 'error')
        return
      }
      showToast(action === 'publish' ? t('published') : t('discarded'), 'success')
      if (action === 'publish') router.refresh()
    } catch {
      showToast(t('error'), 'error')
    } finally {
      setBusy(null)
    }
  }

  const from = rev.source === 'call' ? t('fromCall') : rev.source === 'chat' ? t('fromChat') : t('fromUs')
  const spin = (a: 'publish' | 'discard') => (busy === a ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : null)

  return (
    <Card title={t('heading')} zari={rev.status === 'ready'}>
      <div className="flex flex-wrap items-start gap-4">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full org-gold-soft ecom-accent-text">
          {building ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />}
        </span>
        <div className="min-w-[min(100%,16rem)] flex-1 space-y-1">
          <p className="text-sm font-semibold text-foreground">{building ? t('building') : rev.status === 'ready' ? t('ready') : t('failed')}</p>
          <p className="text-sm text-foreground-secondary">{from}</p>
          {rev.asked.length > 0 && <p className="break-words text-sm text-foreground-secondary">{t('asked', { items: rev.asked.join(' · ') })}</p>}
          <p className="text-sm text-foreground-secondary">{rev.status === 'failed' ? t('failedNote') : t('staysLive')}</p>
        </div>
      </div>
      {!building && (
        <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-border-default pt-5">
          {rev.status === 'ready' && (
            <a href={`/dashboard/showcase/${siteId}/revision${query}`} target="_blank" rel="noopener noreferrer" className={secondary}>
              <Truncate>{t('preview')}</Truncate> <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            </a>
          )}
          <button type="button" onClick={() => act('discard')} disabled={!!busy} className={secondary}>
            {spin('discard')} <Truncate>{t('discard')}</Truncate>
          </button>
          {rev.status === 'ready' && (
            <button type="button" onClick={() => act('publish')} disabled={!!busy} className={primary}>
              {spin('publish')} <Truncate>{t('publish')}</Truncate>
            </button>
          )}
        </div>
      )}
    </Card>
  )
}
