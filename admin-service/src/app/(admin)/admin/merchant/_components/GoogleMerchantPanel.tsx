'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { ExportButton } from '@/components/admin/export/ExportButton'
import BrandApprovalsPanel from '@/components/admin/channels/BrandApprovalsPanel'
import ScopedPushPanel, { type ScopedPushResult } from '@/components/admin/channels/ScopedPushPanel'
import { useToast } from '@/contexts/ToastContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { groupSyncErrors, countSyncErrorItems, type MerchantSyncError } from '@/lib/merchant/sync-errors'
import { DataTable, fetchJson, useInfiniteList, useListSort, Kpi, LoadingKpis, StatusBadge, btnGhost, btnPrimary, fieldInputCls, type DataCol, type StatusMap } from '@/components/admin/kit'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

interface Summary {
  last_refreshed_at: string | null
  total: number
  approved: number
  pending: number
  disapproved: number
}
interface Row {
  offer_id: string
  title: string | null
  status: string | null
  link: string | null
  price: string | null
  item_issues: Array<{ code?: string; description?: string; servability?: string }>
}
interface SyncStatus {
  status: 'success' | 'error' | 'running' | null
  synced?: number
  errors?: MerchantSyncError[] | null
  finished_at?: string
}

const STATUS_POLL_MS = 5000
const DATE_TIME: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }

type T = ReturnType<typeof useTranslations>

function SyncErrors({ errors }: { errors: MerchantSyncError[] }) {
  const t = useTranslations('admin.marketing')
  const groups = groupSyncErrors(errors)
  return (
    <div className="rounded-lg border border-red-500/40 bg-red-500/5 p-3 space-y-2">
      <p className="text-xs font-semibold text-red-600 dark:text-red-400">
        {t('merchant.products.lastPushErrors', { errors: formatNumber(countSyncErrorItems(errors)), reasons: String(groups.length) })}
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

const PAGE_SIZE = 50

const itemStatus = (t: T): StatusMap => ({
  approved: { label: t('merchant.products.status.approved'), tone: 'green' },
  disapproved: { label: t('merchant.products.status.disapproved'), tone: 'red' },
  pending: { label: t('merchant.products.status.pending'), tone: 'amber' },
  unknown: { label: t('merchant.products.status.unknown'), tone: 'muted' },
})

const itemCols = (t: T, statuses: StatusMap): DataCol<Row>[] => [
  { key: 'offer', label: t('merchant.cols.offerId'), sortParam: 'offer', render: r => <span className="font-mono text-xs">{r.offer_id}</span> },
  { key: 'title', label: t('merchant.cols.title'), sortParam: 'title', render: r => <span className="block max-w-md truncate" title={r.title || undefined}>{r.title || '-'}</span> },
  { key: 'status', label: t('merchant.cols.status'), sortParam: 'status', render: r => <StatusBadge status={(r.status || 'unknown').toLowerCase()} map={statuses} /> },
  {
    key: 'issue',
    label: t('merchant.cols.topIssue'),
    sortParam: 'issue',
    render: r => <span className="block max-w-xs truncate text-xs text-foreground-secondary" title={r.item_issues?.[0]?.description}>{r.item_issues?.[0]?.description || (r.status === 'approved' ? '-' : '')}</span>,
  },
]

export default function GoogleMerchantPanel() {
  const { count } = useStoreKpiFormats()
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const sf = useStoreFormatters()
  const statuses = useMemo(() => itemStatus(t), [t])
  const cols = useMemo(() => itemCols(t, statuses), [t, statuses])
  const [summary, setSummary] = useState<Summary | null>(null)
  const [search, setSearch] = useState('')
  const [applied, setApplied] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [refreshing, setRefreshing] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null)
  const [syncRunning, setSyncRunning] = useState(false)
  const { showToast } = useToast()

  const { sort, dir } = useListSort()
  const list = useInfiniteList<Row>({
    key: `${applied}|${statusFilter}|${sort ?? ''}|${dir}`,
    pageSize: PAGE_SIZE,
    getKey: r => r.offer_id,
    fetchPage: async (p, signal) => {
      const params = new URLSearchParams({ page: String(p), pageSize: String(PAGE_SIZE) })
      if (applied) params.set('search', applied)
      if (statusFilter && statusFilter !== 'all') params.set('status', statusFilter)
      if (sort) {
        params.set('sort', sort)
        params.set('dir', dir)
      }
      const data = await fetchJson(`/api/admin/merchant/gmc-status?${params.toString()}`, signal)
      if (p === 1) setSummary(data.summary)
      return { rows: data.rows, total: data.total }
    },
  })

  // DB->GMC sync status banner; `running` reflects the server-side sync lock (any tab or the cron).
  const loadSyncStatus = useCallback(async () => {
    try {
      const r = await fetch('/api/admin/merchant/status')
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
      const res = await fetch('/api/admin/merchant/gmc-status/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-requested-with': 'jeffi-admin' },
        body: '{}',
      })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || t('merchant.console.refreshFailed'), 'error')
        return
      }
      setSummary(data.summary)
      list.reload()
      showToast(t('merchant.products.refreshed'), 'success')
    } catch {
      showToast(t('merchant.products.refreshFailed'), 'error')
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
      const res = await fetch('/api/admin/merchant/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-requested-with': 'jeffi-admin' },
        body: '{}',
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 409) {
        setSyncRunning(true)
        showToast(data.error || t('merchant.products.alreadyRunning'), 'warning')
        return
      }
      if (!res.ok) {
        showToast(data.error || t('merchant.products.syncFailed'), 'error')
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
        showToast(t('merchant.products.syncFinishedErrors', { count: formatNumber(countSyncErrorItems(data.errors)) }), 'warning')
      } else {
        showToast(t('merchant.products.pushedItems', { count: String(data.synced ?? 0) }), 'success')
      }
    } catch {
      showToast(t('merchant.products.syncFailed'), 'error')
    } finally {
      setSyncing(false)
    }
  }

  const doSearch = () => setApplied(search.trim())
  const changeStatus = (st: string) => setStatusFilter(st)
  const btn =
    'control-sm border border-border-default text-foreground-secondary hover:bg-surface-secondary disabled:opacity-40 disabled:pointer-events-none transition-colors'

  return (
    <div className="space-y-4">
    <section className="rounded-xl border border-border-default bg-surface-elevated">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-default px-4 py-3">
        <div className="flex items-center gap-2">
          {summary?.last_refreshed_at ? (
            <span className="text-xs text-foreground-muted">
              {t('merchant.products.syncedAt', { date: sf.date(summary.last_refreshed_at, DATE_TIME) })}
            </span>
          ) : (
            <span className="text-xs text-foreground-muted">{t('merchant.products.notRefreshed')}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ExportButton exportKey="merchant.products" filters={statusFilter !== 'all' ? { status: [statusFilter] } : undefined} />
          <RequireWrite scope="merchant_sync:write">
            <button
              onClick={syncNow}
              disabled={syncing || syncRunning}
              className={btnGhost}
            >
              {syncing || syncRunning ? t('merchant.products.syncing') : t('merchant.products.syncNow')}
            </button>
            <button
              onClick={refresh}
              disabled={refreshing}
              className={btnPrimary}
            >
              {refreshing ? t('merchant.products.refreshing') : t('merchant.products.refreshFromGoogle')}
            </button>
          </RequireWrite>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {syncRunning && !syncing ? (
          <p className="text-xs text-foreground-muted">{t('merchant.products.running')}</p>
        ) : null}
        {syncStatus?.status === 'error' && syncStatus.errors?.length ? <SyncErrors errors={syncStatus.errors} /> : null}

        <ScopedPushPanel
          channel="gmc"
          endpoint="/api/admin/merchant/sync"
          writeScope="merchant_sync:write"
          running={syncing || syncRunning}
          onPushed={onScopedPush}
          onRunning={() => setSyncRunning(true)}
        />

        {list.loading && !summary ? (
          <LoadingKpis labels={[t('merchant.products.totalInFeed'), t('merchant.products.approved'), tc('status.pending'), t('merchant.products.disapproved')]} />
        ) : (
          <WidgetArea area="merchant.products.kpis" className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Kpi label={t('merchant.products.totalInFeed')} value={count(summary?.total ?? 0)} />
            <Kpi label={t('merchant.products.approved')} value={count(summary?.approved ?? 0)} />
            <Kpi label={tc('status.pending')} value={count(summary?.pending ?? 0)} />
            <Kpi label={t('merchant.products.disapproved')} value={count(summary?.disapproved ?? 0)} />
          </WidgetArea>
        )}

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex w-full items-center gap-1 sm:w-auto">
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') doSearch()
              }}
              placeholder={t('merchant.products.searchPlaceholder')}
              aria-label={t('merchant.products.searchPlaceholder')}
              className={`${fieldInputCls} min-w-0 flex-1 sm:!w-64 sm:flex-none`}
            />
            <button onClick={doSearch} className={btn}>
              {tc('actions.search')}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {['all', 'approved', 'pending', 'disapproved'].map(st => (
              <button
                key={st}
                onClick={() => changeStatus(st)}
                className={`control-sm text-xs border transition-colors ${statusFilter === st ? 'bg-accent-500 text-white border-accent-500' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
              >
                {st === 'all' ? t('merchant.products.all') : statuses[st].label}
              </button>
            ))}
          </div>
        </div>

        <DataTable
          rows={list.rows}
          infinite={list}
          cols={cols}
          rowKey={r => r.offer_id}
          empty={summary?.last_refreshed_at ? t('merchant.products.noMatch') : t('merchant.products.noData')}
          mobileCard={r => (
            <div data-list-card="" className="rounded-xl border border-border-default bg-surface-elevated p-3 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 font-mono text-xs text-foreground truncate" title={r.offer_id}>{r.offer_id}</span>
                <StatusBadge status={(r.status || 'unknown').toLowerCase()} map={statuses} />
              </div>
              <p className="text-sm text-foreground truncate" title={r.title || undefined}>{r.title || '-'}</p>
              {r.item_issues?.[0]?.description && <p className="text-xs text-foreground-muted">{r.item_issues[0].description}</p>}
            </div>
          )}
        />

      </div>
    </section>
    <BrandApprovalsPanel channel="gmc" />
    </div>
  )
}
