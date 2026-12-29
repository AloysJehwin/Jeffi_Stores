'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { numStr } from '@/components/admin/kit/format'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import type { BackfillEstimate, StoreSummary } from '@/lib/i18n/content/admin'
import { LOCALE_INFO, intlTag } from '@jeffi/i18n'
import { Banner, Badge, api } from '@/components/admin/kit/core'
import { FormButton } from '@/components/admin/kit/form'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { inr } from './run'

// Translates what the store already has: the estimate, then start (free or AI), pause and resume of the store-wide job.

type Loaded = { estimate: BackfillEstimate; store: StoreSummary; ai: boolean }

export default function ContentBackfill() {
  const t = useTranslations('admin.content.backfill')
  const region = useStoreConfig().region
  const zone = region?.isIndia === false ? region.timeZone : undefined
  const toast = useActionToast()
  const canProducts = useCanWrite('products')
  const canCategories = useCanWrite('categories')
  const canWrite = canProducts && canCategories
  const [data, setData] = useState<Loaded | null>(null)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const res = await api<Loaded>('/api/admin/translations/backfill').catch(() => null)
    if (res?.ok) {
      setData(res.data)
      setError(false)
    } else setError(true)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const running = data?.store.backfill?.status === 'running'
  // Progress changes while the job runs.
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => void load(), 5000)
    return () => clearInterval(timer)
  }, [running, load])

  async function act(body: Record<string, unknown>, done: string | ((res: { repaired?: number }) => string)) {
    setBusy(true)
    const res = await api<{ store: StoreSummary; repaired?: number }>('/api/admin/translations/backfill', { method: 'POST', json: body }).catch(() => null)
    setBusy(false)
    if (!res?.ok) return toast.error(res?.data?.error ?? t('failed'))
    toast.success(typeof done === 'string' ? done : done(res.data))
    await load()
  }

  if (error && !data) return <Banner ok={false}>{t('loadFailed')}</Banner>
  if (!data) return <p className="text-sm text-foreground-muted">{t('loading')}</p>

  const { estimate, store } = data
  const { backfill } = store
  if (!estimate.locales.targets.length) return <p className="text-sm text-foreground-muted">{t('noTargets')}</p>

  const targets = estimate.locales.targets.map(l => LOCALE_INFO[l]?.english ?? l).join(', ')
  const stat = (label: string, value: string) => (
    <div className="min-w-0">
      <div className="text-xs text-foreground-muted">{label}</div>
      <div className="text-sm font-medium text-foreground tabular-nums">{value}</div>
    </div>
  )

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {stat(t('languages'), targets)}
        {stat(t('strings'), numStr(estimate.strings, region?.currency))}
        {stat(t('characters'), numStr(estimate.chars, region?.currency))}
        {stat(t('maxCost'), inr(estimate.maxInr))}
      </div>
      <p className="text-xs text-foreground-muted">{t('maxCostNote')}</p>

      {estimate.strings > 0 ? (
        <ul className="space-y-1 text-sm">
          {estimate.entities.map(e => (
            <li key={e.entity} className="flex flex-wrap justify-between gap-2">
              <span className="text-foreground">{t(`entities.${e.entity}`)}</span>
              <span className="text-foreground-muted">{t('entityRow', { strings: e.strings, chars: numStr(e.chars, region?.currency) })}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-foreground-muted">{t('nothingLeft')}</p>
      )}

      {backfill && (
        <div className="space-y-1 rounded-lg border border-border-default p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">{t('progress.title')}</span>
            <Badge tone={backfill.status === 'done' ? 'green' : 'blue'}>{t(`progress.${backfill.status}`)}</Badge>
          </div>
          <p className="text-xs text-foreground-muted">
            {t('progress.startedAt', { time: new Date(backfill.startedAt).toLocaleString(intlTag('en', region?.country), { timeZone: zone }) })} · {backfill.engine === 'free' ? t('progress.free') : t('progress.estimate', { amount: inr(backfill.estimateInr) })}
          </p>
          <ul className="text-xs text-foreground-muted">
            {estimate.entities.map(e => (
              <li key={e.entity}>{t(backfill.done[e.entity] ? 'progress.entityDone' : 'progress.entityPending', { entity: t(`entities.${e.entity}`) })}</li>
            ))}
          </ul>
          {store.paused && <p className="text-xs text-amber-700 dark:text-amber-400">{t('progress.pausedNote')}</p>}
        </div>
      )}

      {canWrite && (
        <div className="flex flex-wrap gap-2">
          <FormButton type="button" disabled={estimate.strings === 0 || busy} pending={busy} pendingLabel={t('starting')} onClick={() => act({ action: 'start', engine: 'free' }, t('started'))}>
            {t('startFree')}
          </FormButton>
          {data.ai && (
            <FormButton type="button" variant="secondary" disabled={estimate.strings === 0 || busy} onClick={() => act({ action: 'start', engine: 'ai', estimateInr: estimate.maxInr }, t('started'))}>
              {t('startAi', { amount: inr(estimate.maxInr) })}
            </FormButton>
          )}
          {store.paused ? (
            <FormButton type="button" variant="secondary" disabled={busy} onClick={() => act({ action: 'resume' }, t('resumed'))}>
              {t('resume')}
            </FormButton>
          ) : (
            <FormButton type="button" variant="secondary" disabled={busy} onClick={() => act({ action: 'pause' }, t('paused'))}>
              {t('pause')}
            </FormButton>
          )}
          <FormButton type="button" variant="secondary" disabled={busy} onClick={() => act({ action: 'repair' }, res => t('repaired', { count: res.repaired ?? 0 }))}>
            {t('repair')}
          </FormButton>
        </div>
      )}
    </div>
  )
}
