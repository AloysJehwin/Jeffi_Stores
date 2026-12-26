'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Badge, Kpi, Section, api, count, money, when, type Col } from '@/components/admin/kit/core'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { ErrorState } from '@/components/admin/kit/states'
import type { MarketplaceEventRow, MarketplaceOverview as Overview } from '@/lib/marketplace/console'
import { CHANNEL_NAME, type Channel } from './queue-shared'
import { MarketplaceOverviewLoading } from './skeletons'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { consoleApiBase } from '@/lib/marketplace/channels'

// Overview tab: today's and the week's orders, what needs action (accept, SLA, dispatch, returns),
// and the last pushes from the marketplace.

const EVENT_TONE: Record<string, 'green' | 'amber' | 'red' | 'muted'> = { done: 'green', pending: 'amber', failed: 'red', ignored: 'muted' }

export default function MarketplaceOverview({ channel }: { channel: Channel }) {
  const name = CHANNEL_NAME[channel]
  const t = useTranslations('admin.marketing')
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (quiet = false) => {
    const r = await api<Overview>(`${consoleApiBase(channel)}/console`)
    if (r.ok) {
      setData(r.data)
      setError(null)
    } else if (!quiet) setError(r.data.error || t('marketplace.overview.loadFailed'))
  }, [channel, t])
  useEffect(() => {
    load()
  }, [load])
  useLiveRefresh(() => void load(true).catch(() => {}))

  // i18n-keys: admin.marketing.marketplace.eventStatus.*
  // i18n-keys: admin.marketing.marketplace.eventSource.*
  const word = (group: string, code: string) => (t.has(`marketplace.${group}.${code}`) ? t(`marketplace.${group}.${code}`) : code)

  if (error) return <ErrorState body={error} />
  if (!data) return <MarketplaceOverviewLoading />
  const k = data.kpis
  const byFile = channel === 'ajio'
  const lastAt = data.lastPushAt ? when(data.lastPushAt) : t('marketplace.common.noneYet')

  const cols: Col<MarketplaceEventRow>[] = [
    { key: 'at', label: t('marketplace.overview.received'), render: e => <span className="text-xs text-foreground-muted">{when(e.received_at)}</span> },
    { key: 'type', label: t('marketplace.overview.event'), render: e => <span className="text-foreground">{e.event_type ?? '-'}</span> },
    { key: 'order', label: t('marketplace.columns.order'), render: e => e.external_order_id ?? '-' },
    {
      key: 'status',
      label: t('marketplace.columns.status'),
      render: e => (
        <span title={e.last_error ?? ''}>
          <Badge tone={EVENT_TONE[e.status] ?? 'muted'}>{word('eventStatus', e.status)}</Badge>
          {e.source !== 'push' && <span className="ms-1 text-xs text-foreground-muted">{word('eventSource', e.source)}</span>}
        </span>
      ),
    },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area={`marketplace.${channel}.overview.kpis`}>
        <Kpi label={t('marketplace.overview.ordersToday')} value={count(k.ordersToday)} />
        <Kpi label={t('marketplace.overview.orders7d')} value={count(k.orders7d)} sub={t('marketplace.overview.salesSub', { amount: money(k.sales7d) })} />
        <Kpi label={t('marketplace.overview.awaitingAccept')} value={count(k.awaitingAccept)} highlight={k.awaitingAccept > 0} />
        <Kpi label={t('marketplace.overview.breachingSla')} value={count(k.breachingSla)} highlight={k.breachingSla > 0} sub={t('marketplace.overview.breachingSlaSub')} />
        <Kpi label={t('marketplace.overview.rtdPending')} value={count(k.rtdPending)} sub={t('marketplace.overview.rtdPendingSub')} />
        <Kpi label={t('marketplace.overview.returnsOpen')} value={count(k.returnsOpen)} />
      </WidgetArea>

      {(k.stockIssues > 0 || data.failedEvents > 0) && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-sm text-foreground">
          {k.stockIssues > 0 && <p>{t('marketplace.overview.stockIssues', { count: k.stockIssues })}</p>}
          {data.failedEvents > 0 && <p>{t('marketplace.overview.failedEvents', { count: data.failedEvents })}</p>}
        </div>
      )}

      <Section title={byFile ? t('marketplace.overview.recentImports') : t('marketplace.overview.recentPushes')}>
        <p className="mb-3 text-xs text-foreground-muted">
          {byFile ? t('marketplace.overview.lastImport', { time: lastAt }) : t('marketplace.overview.lastPush', { channel: name, time: lastAt })}
          {data.pendingEvents > 0 && ` · ${t('marketplace.overview.waiting', { count: data.pendingEvents })}`}
        </p>
        <Table rows={data.recentEvents} cols={cols} rowKey={e => e.id} empty={t('marketplace.overview.noEvents', { channel: name })} />
      </Section>
    </div>
  )
}
