'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate, formatNumber } from '@jeffi/i18n'
import CopySku from '@/components/ui/CopySku'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import BrandApprovalsPanel from '@/components/admin/channels/BrandApprovalsPanel'
import ScopedPushPanel, { type ScopedPushResult } from '@/components/admin/channels/ScopedPushPanel'
import { useToast } from '@/contexts/ToastContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { countSyncErrorItems, type MerchantSyncError } from '@/lib/merchant/sync-errors'
import { groupAmazonSyncErrors } from '@/lib/amazon/sync-errors'
import { DataTable, ListFilters, OwnCardBody, fetchJson, useFilterQuery, useInfiniteList, useListSort, Kpi, LoadingKpis, StatusBadge, btnGhost, btnPrimary, count, type DataCol, type StatusMap } from '@/components/admin/kit'
import { AMAZON_LISTING_FIELDS, AMAZON_LISTING_SEARCH } from '@/lib/filters/fields/amazon-listings'
import Ltr from '@/components/ui/Ltr'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

interface Summary {
  last_refreshed_at: string | null
  total: number
  approved: number
  pending: number
  disapproved: number
}
interface Row {
  sku: string
  title: string | null
  status: string | null
  asin: string | null
  price: string | null
  issues: Array<{ code?: string; severity?: string; message?: string }>
}
interface SyncStatus {
  status: 'success' | 'error' | 'running' | null
  synced?: number
  errors?: MerchantSyncError[] | null
  finished_at?: string
}

const PAGE_SIZE = 50
const STATUS_POLL_MS = 5000
const DATE_TIME: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }

type T = ReturnType<typeof useTranslations>

function SyncErrors({ errors }: { errors: MerchantSyncError[] }) {
  const t = useTranslations('admin.marketing')
  const groups = groupAmazonSyncErrors(errors)
  return (
    <div className="rounded-lg border border-red-500/40 bg-red-500/5 p-3 space-y-2">
      <p className="text-xs font-semibold text-red-600 dark:text-red-400">
        {t('amazon.listings.lastPushErrors', { errors: formatNumber(countSyncErrorItems(errors)), reasons: String(groups.length) })}
      </p>
      <ul className="space-y-1.5">
        {groups.map(g => (
          <li key={g.reason} className="[overflow-wrap:anywhere] text-xs text-red-600 dark:text-red-400">
            <details>
              <summary className="cursor-pointer">
                <span className="font-semibold">{formatNumber(g.count)}</span> {g.reason}
              </summary>
              <p className="mt-1 font-mono text-[11px] text-foreground-secondary break-words">
                {g.skus.join(', ')}
                {g.skus.length < g.count ? ' …' : ''}
              </p>
            </details>
          </li>
        ))}
      </ul>
    </div>
  )
}

const listingStatus = (t: T): StatusMap => ({
  approved: { label: t('amazon.listings.status.approved'), tone: 'green' },
  disapproved: { label: t('amazon.listings.status.disapproved'), tone: 'red' },
  pending: { label: t('amazon.listings.status.pending'), tone: 'amber' },
  unknown: { label: t('amazon.listings.status.unknown'), tone: 'muted' },
})

// i18n-keys: admin.marketing.amazon.listings.filters.*
function listingFields(t: T) {
  const tr = (key: string, fallback: string) => (t.has(`amazon.listings.filters.${key}`) ? t(`amazon.listings.filters.${key}`) : fallback)
  return AMAZON_LISTING_FIELDS.map(f => ({
    ...f,
    label: tr(f.key, f.label),
    section: f.section && tr('section', f.section),
    options: f.options?.map(o => ({ ...o, label: tr(`options.${o.value}`, o.label) })),
  }))
}

const listingCols = (t: T, statuses: StatusMap): DataCol<Row>[] => [
  {
    key: 'sku',
    label: t('amazon.cols.sku'),
    sortParam: 'sku',
    render: r => (
      <span className="inline-flex items-center gap-1 font-mono text-xs">
        {r.sku}
        {r.sku && <CopySku sku={r.sku} />}
      </span>
    ),
  },
  { key: 'title', label: t('amazon.cols.title'), sortParam: 'title', render: r => <span className="block max-w-md truncate" title={r.title || undefined}>{r.title || '-'}</span> },
  { key: 'status', label: t('amazon.cols.status'), sortParam: 'status', render: r => <StatusBadge status={(r.status || 'unknown').toLowerCase()} map={statuses} /> },
  { key: 'issue', label: t('amazon.cols.topIssue'), sortParam: 'issue', render: r => <span className="block max-w-xs truncate text-xs text-foreground-secondary" title={r.issues?.[0]?.message}>{r.issues?.[0]?.message || (r.status === 'approved' ? '-' : '')}</span> },
]

export default function AmazonMerchantPanel() {
  const t = useTranslations('admin.marketing')
  const statuses = useMemo(() => listingStatus(t), [t])
  const cols = useMemo(() => listingCols(t, statuses), [t, statuses])
  const fields = useMemo(() => listingFields(t), [t])
  const search = useMemo(() => ({ ...AMAZON_LISTING_SEARCH, placeholder: t('amazon.listings.searchPlaceholder') }), [t])
  const [summary, setSummary] = useState<Summary | null>(null)
  // The filters live in the URL (next to ?tab=listings); the cards follow them.
  const filters = useFilterQuery(AMAZON_LISTING_FIELDS)
  const [refreshing, setRefreshing] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null)
  const [syncRunning, setSyncRunning] = useState(false)
  const { showToast } = useToast()
  const locale = useLocale()

  const { sort, dir } = useListSort()
  const list = useInfiniteList<Row>({
    key: `${filters}|${sort ?? ''}|${dir}`,
    pageSize: PAGE_SIZE,
    getKey: r => r.sku,
    fetchPage: async (p, signal) => {
      const params = new URLSearchParams(filters)
      params.set('page', String(p))
      params.set('pageSize', String(PAGE_SIZE))
      if (sort) {
        params.set('sort', sort)
        params.set('dir', dir)
      }
      const data = await fetchJson(`/api/admin/merchant/amazon/listing-status?${params.toString()}`, signal)
      if (p === 1) setSummary(data.summary)
      return { rows: data.rows, total: data.total }
    },
  })

  // DB->Amazon push status; `running` reflects the server-side sync lock (any tab or the cron).
  const loadSyncStatus = useCallback(async () => {
    try {
      const r = await fetch('/api/admin/merchant/amazon/status')
      if (!r.ok) return
      const d = await r.json()
      setSyncStatus(d.status)
      setSyncRunning(!!d.running)
    } catch {}
  }, [])

  useEffect(() => {
    loadSyncStatus()
  }, [loadSyncStatus])
  useLiveRefresh(() => void loadSyncStatus())

  useEffect(() => {
    if (!syncRunning || syncing) return
    const timer = setInterval(loadSyncStatus, STATUS_POLL_MS)
    return () => clearInterval(timer)
  }, [syncRunning, syncing, loadSyncStatus])

  const refresh = async () => {
    setRefreshing(true)
    try {
      const res = await fetch('/api/admin/merchant/amazon/listing-status/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-requested-with': 'jeffi-admin' },
        body: '{}',
      })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || t('amazon.listings.refreshFailed'), 'error')
        return
      }
      list.reload()
      showToast(t('amazon.listings.refreshed'), 'success')
    } catch {
      showToast(t('amazon.listings.refreshFailedDot'), 'error')
    } finally {
      setRefreshing(false)
    }
  }

  const onScopedPush = (data: ScopedPushResult) => {
    setSyncStatus({ status: data.errors?.length ? 'error' : 'success', synced: data.synced, errors: data.errors, finished_at: data.finishedAt })
    setSyncRunning(false)
  }

  const syncNow = async () => {
    setSyncing(true)
    try {
      const res = await fetch('/api/admin/merchant/amazon/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-requested-with': 'jeffi-admin' },
        body: '{}',
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 409) {
        setSyncRunning(true)
        showToast(data.error || t('amazon.listings.alreadyRunning'), 'warning')
        return
      }
      if (!res.ok) {
        showToast(data.error || t('amazon.listings.syncFailed'), 'error')
        return
      }
      setSyncStatus({
        status: data.errors?.length ? 'error' : 'success',
        synced: data.synced,
        errors: data.errors,
        finished_at: data.finishedAt,
      })
      setSyncRunning(false)
      if (data.errors?.length) {
        showToast(t('amazon.listings.syncFinishedErrors', { count: formatNumber(countSyncErrorItems(data.errors)) }), 'warning')
      } else {
        showToast(t('amazon.listings.pushedItems', { count: String(data.synced ?? 0) }), 'success')
      }
    } catch {
      showToast(t('amazon.listings.syncFailed'), 'error')
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div className="space-y-4">
    <section className="rounded-xl border border-border-default bg-surface-elevated">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-default px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          {summary?.last_refreshed_at ? (
            <span className="text-xs text-foreground-muted">
              {t('amazon.listings.syncedAt', { date: formatDate(summary.last_refreshed_at, locale, DATE_TIME) })}
            </span>
          ) : (
            <span className="text-xs text-foreground-muted">{t('amazon.listings.notRefreshed')}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RequireWrite scope="merchant_sync:write">
            <button
              onClick={syncNow}
              disabled={syncing || syncRunning}
              className={btnGhost}
            >
              {syncing || syncRunning ? t('amazon.listings.pushing') : t('amazon.listings.syncNow')}
            </button>
            <button
              onClick={refresh}
              disabled={refreshing}
              className={btnPrimary}
            >
              {refreshing ? t('amazon.listings.refreshing') : t('amazon.listings.refreshFromAmazon')}
            </button>
          </RequireWrite>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {syncRunning && !syncing ? (
          <p className="text-xs text-foreground-muted">{t('amazon.listings.running')}</p>
        ) : null}
        {syncStatus?.status === 'error' && syncStatus.errors?.length ? <SyncErrors errors={syncStatus.errors} /> : null}

        <ScopedPushPanel
          channel="amazon"
          endpoint="/api/admin/merchant/amazon/sync"
          writeScope="merchant_sync:write"
          dryRun
          running={syncing || syncRunning}
          onPushed={onScopedPush}
          onRunning={() => setSyncRunning(true)}
        />

        {list.loading && !summary ? (
          <LoadingKpis labels={[t('amazon.listings.totalListings'), t('amazon.listings.approved'), t('amazon.listings.pending'), t('amazon.listings.blocked')]} />
        ) : (
          <WidgetArea area="amazon.listings.kpis" className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Kpi label={t('amazon.listings.totalListings')} value={count(summary?.total ?? 0)} />
            <Kpi label={t('amazon.listings.approved')} value={count(summary?.approved ?? 0)} />
            <Kpi label={t('amazon.listings.pending')} value={count(summary?.pending ?? 0)} />
            <Kpi label={t('amazon.listings.blocked')} value={count(summary?.disapproved ?? 0)} />
          </WidgetArea>
        )}

        <ListFilters
          entity="amazon.listings"
          fields={fields}
          search={search}
          noun={t('amazon.listings.noun')}
          tab="listings"
          exportable
        />

        <DataTable
          rows={list.rows}
          infinite={list}
          cols={cols}
          rowKey={r => r.sku}
          exportKey="amazon.listings"
          ownColumns={{ list: 'amazon.listings' }}
          cardHead={{ title: 'sku', status: 'status' }}
          empty={summary?.last_refreshed_at ? t('amazon.listings.noMatch') : t('amazon.listings.noData')}
          mobileCard={r => (
            <div data-list-card="" className="rounded-xl border border-border-default bg-surface-elevated p-3 space-y-1">
              <OwnCardBody id={r.sku}>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-1 font-mono text-xs text-foreground">
                    <span className="truncate" title={r.sku}><Ltr>{r.sku}</Ltr></span>
                    {r.sku && <CopySku sku={r.sku} />}
                  </span>
                  <StatusBadge status={(r.status || 'unknown').toLowerCase()} map={statuses} />
                </div>
                <p className="text-sm text-foreground truncate" title={r.title || undefined}>{r.title || '-'}</p>
                {r.issues?.[0]?.message && <p className="[overflow-wrap:anywhere] text-xs text-foreground-muted">{r.issues[0].message}</p>}
              </OwnCardBody>
            </div>
          )}
        />

      </div>
    </section>
    <BrandApprovalsPanel channel="amazon" />
    </div>
  )
}
