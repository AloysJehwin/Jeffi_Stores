'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useActionToast } from '@/components/admin/kit'
import { Kpi, KpiGrid, Section, Table, api, btnGhost, count, money, when } from '@/components/admin/channels/ui'
import { label } from './shared'
import { InsightsLoading } from './loading-parts'
import { useSocialSurface } from './surface-context'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

interface Totals {
  posts: number
  impressions: number
  reach: number
  engagement: number
  clicks: number
  orders: number
  revenue: number
}
interface NetRow {
  network: string
  posts: number
  impressions: number
  reach: number
  engagement: number
  clicks: number
}
interface TopRow {
  id: string
  platform: string
  caption: string | null
  title: string | null
  permalink: string | null
  scheduled_at: string
  impressions: number | null
  reach: number | null
  clicks: number | null
  engagement: number
  orders: number
  revenue: number
}

/** Each member arranges the store's tiles; ecom's Social page keeps no arrangement. */
function Tiles({ store, children }: { store: boolean; children: ReactNode }) {
  return store ? <WidgetArea area="social.insights.kpis">{children}</WidgetArea> : <KpiGrid>{children}</KpiGrid>
}

export default function Insights({ onSynced }: { onSynced: () => void }) {
  const t = useTranslations('admin.marketing')
  const region = useStoreConfig().region
  const currency = region?.currency
  // ecom sells no store orders, so no revenue columns.
  const sales = useSocialSurface().kind === 'store'
  const canWrite = useCanWrite('social')
  const [days, setDays] = useState(30)
  const [d, setD] = useState<{ totals: Totals; byNetwork: NetRow[]; top: TopRow[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const toast = useActionToast()
  const setBanner = (b: { ok: boolean; text: string } | null) => void (b && toast.result(b))
  const [tick, setTick] = useState(0)

  useEffect(() => {
    setD(null)
    setError(null)
    api(`/api/admin/social/insights?days=${days}`).then(r =>
      r.ok ? setD(r.data) : setError(r.data.error || t('socialPosts.insights.loadFailed'))
    )
  }, [days, tick, t])

  async function sync() {
    setSyncing(true)
    setBanner(null)
    const r = await api<{
      insights: { networks: Record<string, number | string> }
      inbox: { networks: Record<string, number | string> }
    }>('/api/admin/social/sync', {
      method: 'POST',
    })
    setSyncing(false)
    if (!r.ok) return setBanner({ ok: false, text: r.data.error || t('socialPosts.insights.refreshFailed') })
    const errors = [
      ...Object.entries(r.data.insights?.networks ?? {}),
      ...Object.entries(r.data.inbox?.networks ?? {}),
    ].filter(([, v]) => typeof v === 'string')
    setBanner(
      errors.length
        ? { ok: false, text: t('socialPosts.insights.refreshedWithProblems', { errors: errors.map(([k, v]) => `${k}: ${v}`).join('; ') }) }
        : { ok: true, text: t('socialPosts.insights.refreshed') }
    )
    setTick(n => n + 1)
    onSynced()
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex h-control w-fit gap-1 rounded-lg border border-border-default bg-surface-elevated p-0.5">
          {[7, 30, 90].map(n => (
            <button
              key={n}
              type="button"
              onClick={() => setDays(n)}
              className={`h-full px-3 text-xs font-medium rounded-md ${days === n ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:text-foreground'}`}
            >
              {t('socialPosts.insights.days', { count: n })}
            </button>
          ))}
        </div>
        {canWrite && (
          <button type="button" className={btnGhost} disabled={syncing} onClick={sync}>
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />{' '}
            {syncing ? t('socialPosts.insights.refreshing') : t('socialPosts.insights.refreshNow')}
          </button>
        )}
      </div>
      {error ? (
        <p className="text-sm text-red-500 [overflow-wrap:anywhere]">{error}</p>
      ) : !d ? (
        <InsightsLoading />
      ) : (
        <>
          <Tiles store={sales}>
            <Kpi label={t('socialPosts.insights.posts')} value={count(d.totals.posts, currency)} />
            <Kpi label={t('socialPosts.insights.impressions')} value={count(d.totals.impressions, currency)} />
            <Kpi label={t('socialPosts.insights.reach')} value={count(d.totals.reach, currency)} />
            <Kpi label={t('socialPosts.insights.engagement')} value={count(d.totals.engagement, currency)} sub={t('socialPosts.insights.engagementSub')} />
            <Kpi label={t('socialPosts.insights.clicks')} value={count(d.totals.clicks, currency)} />
            {sales && <Kpi label={t('socialPosts.insights.revenue')} value={money(d.totals.revenue, 0, currency)} sub={t('socialPosts.insights.ordersSub', { count: count(d.totals.orders, currency) })} highlight />}
          </Tiles>
          {sales && (
            <p className="text-xs text-foreground-muted">
              {t('socialPosts.insights.attribution')}
            </p>
          )}
          <Section title={t('socialPosts.insights.byNetwork')}>
            <Table
              rows={d.byNetwork}
              rowKey={r => r.network}
              empty={t('socialPosts.insights.noContent')}
              cols={[
                { key: 'n', label: t('socialPosts.insights.network'), render: r => r.network, sort: r => r.network },
                { key: 'posts', label: t('socialPosts.insights.posts'), num: true, render: r => count(r.posts, currency), sort: r => r.posts },
                {
                  key: 'imp',
                  label: t('socialPosts.insights.impressions'),
                  num: true,
                  render: r => count(r.impressions, currency),
                  sort: r => r.impressions,
                },
                { key: 'reach', label: t('socialPosts.insights.reach'), num: true, render: r => count(r.reach, currency), sort: r => r.reach },
                {
                  key: 'eng',
                  label: t('socialPosts.insights.engagement'),
                  num: true,
                  render: r => count(r.engagement, currency),
                  sort: r => r.engagement,
                },
                { key: 'clicks', label: t('socialPosts.insights.clicks'), num: true, render: r => count(r.clicks, currency), sort: r => r.clicks },
              ]}
            />
          </Section>
          <Section title={t('socialPosts.insights.topPosts')}>
            <Table
              rows={d.top}
              rowKey={r => r.id}
              empty={t('socialPosts.insights.noContent')}
              cols={[
                {
                  key: 'post',
                  label: t('socialPosts.insights.post'),
                  sort: r => (r.title || r.caption || '').toLowerCase(),
                  render: r => (
                    <div className="max-w-md">
                      <p className="truncate" title={r.title || r.caption || undefined}>{r.title || r.caption || '-'}</p>
                      <p className="text-xs text-foreground-muted">
                        {label(r.platform)} - {when(r.scheduled_at, region)}
                        {r.permalink && (
                          <a
                            href={r.permalink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ms-1 text-accent-500 hover:underline"
                          >
                            {t('socialPosts.insights.view')}
                          </a>
                        )}
                      </p>
                    </div>
                  ),
                },
                {
                  key: 'imp',
                  label: t('socialPosts.insights.impressions'),
                  num: true,
                  render: r => count(r.impressions, currency),
                  sort: r => r.impressions ?? 0,
                },
                {
                  key: 'eng',
                  label: t('socialPosts.insights.engagement'),
                  num: true,
                  render: r => count(r.engagement, currency),
                  sort: r => r.engagement,
                },
                { key: 'clicks', label: t('socialPosts.insights.clicks'), num: true, render: r => count(r.clicks, currency), sort: r => r.clicks ?? 0 },
                ...(sales
                  ? [
                      { key: 'orders', label: t('socialPosts.insights.orders'), num: true, render: (r: TopRow) => count(r.orders, currency), sort: (r: TopRow) => r.orders },
                      { key: 'rev', label: t('socialPosts.insights.revenue'), num: true, render: (r: TopRow) => money(r.revenue, 0, currency), sort: (r: TopRow) => r.revenue },
                    ]
                  : []),
              ]}
            />
          </Section>
        </>
      )}
    </div>
  )
}
