'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Badge, Section, Table, api } from '@/components/admin/kit/core'
import { FormButton } from '@/components/admin/kit/form'
import { TableSkeleton } from '@/components/admin/kit/states'
import { count } from '@/lib/google-ads/format'
import type { ActionStatus, QueueStats } from '@controller/lib/marketing/google-ads/conversions'
import { API } from './ConnectionPanel'

interface Data {
  queue: QueueStats[]
  actions: ActionStatus[] | null
  writeMode: 'live' | 'validate'
  dataManager: boolean | null
  error?: string
}

export default function ConversionsView({ canWrite }: { canWrite: boolean }) {
  const t = useTranslations('controller.marketing')
  const [data, setData] = useState<Data | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  // i18n-keys: controller.marketing.googleAds.conversions.names.*
  const name = (a: string) => (t.has(`googleAds.conversions.names.${a}`) ? t(`googleAds.conversions.names.${a}`) : a)

  const load = useCallback(() => {
    api<Data>(`${API}/conversions`).then(r => setData(r.ok ? r.data : { queue: [], actions: null, writeMode: 'validate', dataManager: null, error: r.data.error }))
  }, [])
  useEffect(load, [load])

  const setUp = async () => {
    setBusy(true)
    setMessage(null)
    const r = await api<{ created: string[]; validated: string[] }>(`${API}/conversions`, { method: 'POST', json: {} })
    setBusy(false)
    if (!r.ok) return setMessage(r.data.error ?? null)
    const list = (xs: string[]) => xs.map(name).join(', ')
    setMessage(
      r.data.created.length
        ? t('googleAds.conversions.setUpDone', { list: list(r.data.created) })
        : r.data.validated.length
          ? t('googleAds.conversions.setUpValidated', { list: list(r.data.validated) })
          : t('googleAds.conversions.nothingMissing')
    )
    load()
  }

  if (!data) return <TableSkeleton rows={3} cols={4} />
  const missing = data.actions?.some(a => !a.present)
  return (
    <div className="space-y-4">
      <p className="text-xs text-foreground-muted">{t('googleAds.conversions.intro')}</p>
      {data.writeMode === 'validate' && <p className="text-xs text-amber-700">{t('googleAds.conversions.validateQueue')}</p>}
      {data.dataManager === false && <p className="text-xs text-amber-700">{t('googleAds.conversions.dataManagerMissing')}</p>}
      {data.error && <p role="alert" className="text-xs text-red-600">{data.error}</p>}
      <Section title={t('googleAds.conversions.queue')}>
        <Table
          rows={data.queue}
          rowKey={r => r.action}
          cols={[
            { key: 'action', label: t('googleAds.conversions.cols.action'), render: r => name(r.action) },
            { key: 'pending', label: t('googleAds.conversions.cols.pending'), render: r => count(r.pending), num: true },
            { key: 'uploaded', label: t('googleAds.conversions.cols.uploaded'), render: r => count(r.uploaded), num: true },
            { key: 'failed', label: t('googleAds.conversions.cols.failed'), render: r => count(r.failed), num: true },
            { key: 'last', label: t('googleAds.conversions.cols.lastUpload'), render: r => (r.lastUploadAt ? new Date(r.lastUploadAt).toLocaleString('en-IN') : '-'), hideUnder: 'md' },
            { key: 'err', label: t('googleAds.conversions.cols.lastError'), render: r => r.lastError ?? '-', wrap: true, hideUnder: 'lg' },
          ]}
        />
      </Section>
      <Section
        title={t('googleAds.conversions.actions')}
        action={
          canWrite && missing ? (
            <FormButton type="button" pending={busy} onClick={setUp}>
              {t('googleAds.conversions.setUp')}
            </FormButton>
          ) : undefined
        }
      >
        {message && <p className="text-xs text-foreground-secondary mb-2">{message}</p>}
        {!data.actions ? (
          <p className="text-xs text-foreground-muted">{t('googleAds.conversions.notConnected')}</p>
        ) : (
          <ul className="divide-y divide-border-default">
            {data.actions.map(a => (
              <li key={a.action} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span>
                  {name(a.action)} <span className="text-xs text-foreground-muted">{a.action}</span>
                  {a.primary && <span className="ml-2 text-xs text-foreground-muted">{t('googleAds.conversions.primary')}</span>}
                </span>
                <Badge tone={a.present ? 'green' : 'amber'}>{a.present ? t('googleAds.conversions.present') : t('googleAds.conversions.missing')}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  )
}
