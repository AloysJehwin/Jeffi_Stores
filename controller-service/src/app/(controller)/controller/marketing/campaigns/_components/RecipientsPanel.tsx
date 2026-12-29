'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { Card, CardTable, ErrorState, FormButton, StatusBadge, TableSkeleton, TextInput, count, when, type Col } from '@/components/admin/kit'
import { EMBEDDED_PAGE_SIZE } from '@/components/admin/kit/page-size'
import { useIsMobile } from '@/hooks/useIsMobile'
import type { RecipientRow } from '@controller/lib/ecom-campaigns/insights'
import { API, languageName, reasonText, recipientStatusMap, useLoad } from './shared'

const PAGE = 50
// i18n-keys: controller.marketing.campaigns.recipients.filter.*
const FILTERS = ['', 'sent', 'failed', 'skipped', 'suppressed', 'delivered', 'opened', 'clicked', 'unsubscribed', 'bounced', 'complained'] as const

export default function RecipientsPanel({ id, refresh }: { id: string; refresh: number }) {
  const t = useTranslations('controller.marketing')
  const page = useLocale()
  const [status, setStatus] = useState('')
  const [channel, setChannel] = useState('')
  const [q, setQ] = useState('')
  const [tests, setTests] = useState(false)
  const [offset, setOffset] = useState(0)
  const size = useIsMobile() ? EMBEDDED_PAGE_SIZE : PAGE
  const qs = new URLSearchParams({ status, channel, q, limit: String(size), offset: String(offset), r: String(refresh), ...(tests ? { tests: '1' } : {}) })
  const { data, error, loading } = useLoad<{ rows: RecipientRow[]; total: number }>(`${API}/${id}/recipients?${qs}`)
  const map = recipientStatusMap(t)
  const reset = <V,>(f: (v: V) => void) => (v: V) => (f(v), setOffset(0))

  const cols: Col<RecipientRow>[] = [
    { key: 'to', label: t('campaigns.recipients.to'), render: r => (
      <span>
        <span className="block font-mono text-xs text-foreground">{r.destination}</span>
        {r.name && <span className="block text-xs text-foreground-muted">{r.name}</span>}
      </span>
    ) },
    { key: 'channel', label: t('campaigns.recipients.channel'), render: r => `${t(`campaigns.channels.${r.channel}`)}${r.locale ? ` · ${languageName(r.locale, page)}` : ''}`, hideUnder: 'sm' },
    { key: 'step', label: t('campaigns.recipients.step'), render: r => r.step + 1, num: true, hideUnder: 'md' },
    { key: 'status', label: t('campaigns.recipients.status'), render: r => <StatusBadge status={r.status} map={map} title={reasonText(t, r.reason) || undefined} /> },
    { key: 'reason', label: t('campaigns.recipients.reason'), render: r => reasonText(t, r.reason), wrap: true, hideUnder: 'lg' },
    { key: 'sent', label: t('campaigns.recipients.sentAt'), render: r => when(r.sent_at), hideUnder: 'md' },
    { key: 'engaged', label: t('campaigns.recipients.engaged'), render: r => r.complained_at ? t('campaigns.recipients.complained') : r.bounced_at ? t('campaigns.recipients.bounced') : r.unsubscribed_at ? t('campaigns.recipients.unsubscribed') : r.clicked_at ? t('campaigns.recipients.clicked') : r.opened_at ? t(r.channel === 'email' ? 'campaigns.recipients.opened' : 'campaigns.recipients.read') : r.delivered_at ? t('campaigns.recipients.delivered') : '-' },
  ]
  const total = data?.total ?? 0

  return (
    <Card title={t('campaigns.recipients.title')} hint={t('campaigns.recipients.hint')}>
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_10rem_10rem_auto] sm:items-center">
        <TextInput className="col-span-2 sm:col-span-1" placeholder={t('campaigns.recipients.search')} aria-label={t('campaigns.recipients.search')} value={q} onChange={e => reset(setQ)(e.target.value)} />
        <AdminSelect ariaLabel={t('campaigns.recipients.status')} value={status} onChange={reset(setStatus)} options={FILTERS.map(f => ({ value: f, label: t(`campaigns.recipients.filter.${f || 'all'}`) }))} />
        <AdminSelect
          ariaLabel={t('campaigns.recipients.channel')}
          value={channel}
          onChange={reset(setChannel)}
          options={[{ value: '', label: t('campaigns.recipients.filter.allChannels') }, ...(['email', 'whatsapp', 'sms'] as const).map(c => ({ value: c, label: t(`campaigns.channels.${c}`) }))]}
        />
        <label className="col-span-2 flex min-h-8 items-center gap-2 text-xs text-foreground-muted sm:col-span-1">
          <input type="checkbox" checked={tests} onChange={e => reset(setTests)(e.target.checked)} />
          {t('campaigns.recipients.showTests')}
        </label>
      </div>
      {loading && !data ? <TableSkeleton rows={5} cols={5} /> : error ? <ErrorState body={error} bare /> : (
        <>
          <CardTable rows={data?.rows ?? []} cols={cols} rowKey={r => r.id} pageSize={size} empty={t('campaigns.recipients.empty')} noun={t('campaigns.recipients.noun')} />
          {total > size && (
            <div className="mt-2 flex items-center justify-end gap-2 text-xs text-foreground-muted">
              <span>{t('campaigns.common.range', { from: offset + 1, to: Math.min(offset + size, total), total: count(total) })}</span>
              <FormButton type="button" variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - size))}>{t('campaigns.common.prev')}</FormButton>
              <FormButton type="button" variant="secondary" disabled={offset + size >= total} onClick={() => setOffset(offset + size)}>{t('campaigns.common.next')}</FormButton>
            </div>
          )}
        </>
      )}
    </Card>
  )
}
