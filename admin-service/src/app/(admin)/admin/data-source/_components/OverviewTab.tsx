'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { AttentionList, useOverviewData, type AttentionItem } from '@/components/admin/overview/kit'
import { Banner, Kpi, when } from '@/components/admin/kit/core'
import { duration, jobState, sheetUrl, sourceLabel, type GsheetStatus, type ImportJob } from './shared'
import DataSourceOverviewSkeleton from './DataSourceOverviewSkeleton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useOwnCard } from '@/components/admin/kit/own-card'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

interface OverviewData {
  stats: {
    days: number
    jobs: number
    created: number
    updated: number
    failedRows: number
    failedJobs: number
    withErrors: number
    lastImport: ImportJob | null
    active: ImportJob[]
    stuck: ImportJob[]
    waiting: ImportJob[]
  }
  gsheet: GsheetStatus
  catalog: {
    total: number
    active: number
    from_sheet: number
    from_import: number
    no_category: number
    no_brand: number
    no_price: number
  } | null
  reset?: number
}

/** Default tab: catalogue size, 30-day import results, and jobs that need attention. */
export default function OverviewTab({ refreshKey, onGoto }: { refreshKey: number; onGoto: (tab: 'import' | 'google_sheet' | 'history') => void }) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const region = useStoreConfig().region
  const n = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '-' : f.number(v))
  const { data, loading, error, reload } = useOverviewData<OverviewData>(`/api/admin/data-source/overview?k=${refreshKey}`)
  if (error && !loading) {
    return (
      <div className="space-y-2">
        <Banner ok={false}>{error}</Banner>
        <button type="button" onClick={reload} className="relative hit-44 text-sm text-accent-500 hover:underline">
          {tc('actions.retry')}
        </button>
      </div>
    )
  }
  if (loading || !data) return <DataSourceOverviewSkeleton />
  const { stats, gsheet, catalog } = data

  const lastImportTone = stats.lastImport ? jobState(stats.lastImport.status, stats.lastImport.error_count, t, tc).label : t('dataSource.overview.noneYet')
  const lastSyncTone = gsheet.lastSync ? jobState(gsheet.lastSync.status, gsheet.lastSync.errorCount, t, tc).label : t('dataSource.overview.noneYet')
  const syncTook = gsheet.lastSync ? duration(gsheet.lastSync.createdAt, gsheet.lastSync.finishedAt, t) : null

  const items: AttentionItem[] = []
  if ((data.reset ?? 0) > 0) {
    items.push({ key: 'reset', severity: 'critical', title: t('dataSource.overview.reset', { count: data.reset ?? 0 }), sub: t('dataSource.overview.staleJob') })
  }
  for (const j of stats.stuck) {
    const sub = t('dataSource.overview.stuckSub', { source: sourceLabel(j.source, t), date: when(j.updated_at, region), reason: t('dataSource.overview.staleJob') })
    items.push({ key: `stuck:${j.id}`, severity: 'critical', title: t('dataSource.overview.stuck'), sub })
  }
  for (const j of stats.waiting) {
    items.push({ key: `wait:${j.id}`, severity: 'warning', title: t('dataSource.overview.waiting'), sub: t('dataSource.overview.queuedAt', { source: sourceLabel(j.source, t), date: when(j.created_at, region) }) })
  }
  if (gsheet.state === 'needs_reconnect') {
    items.push({ key: 'reauth', severity: 'critical', title: t('dataSource.overview.refused'), sub: t('dataSource.overview.reconnectHint') })
  } else if (gsheet.connected && gsheet.canCreate === false) {
    items.push({ key: 'scope', severity: 'warning', title: t('dataSource.overview.noDrive'), sub: t('dataSource.overview.noDriveHint') })
  }
  if (gsheet.lastSync && gsheet.lastSync.status === 'done' && (gsheet.lastSync.pendingDeletions?.length ?? 0) > 0) {
    const c = gsheet.lastSync.pendingDeletions!.length
    items.push({ key: 'orphans', severity: 'warning', title: t('dataSource.overview.orphans', { count: c }), sub: t('dataSource.overview.orphansHint') })
  }
  if (gsheet.lastSync && gsheet.lastSync.status === 'done' && gsheet.lastSync.errorCount > 0) {
    items.push({ key: 'sheet-errors', severity: 'warning', title: t('dataSource.overview.syncSkipped', { count: gsheet.lastSync.errorCount }), sub: t('dataSource.overview.syncSkippedHint') })
  }
  if (stats.lastImport?.status === 'failed') {
    items.push({ key: 'last-failed', severity: 'critical', title: t('dataSource.overview.importFailed'), sub: stats.lastImport.last_error || t('dataSource.overview.importFailedHint') })
  } else if (stats.lastImport?.status === 'done' && stats.lastImport.error_count > 0) {
    items.push({ key: 'last-err', severity: 'warning', title: t('dataSource.overview.importSkipped', { count: stats.lastImport.error_count }), sub: t('dataSource.overview.importSkippedHint') })
  }
  if (catalog && catalog.active > 0) {
    if (catalog.no_price > 0) items.push({ key: 'no-price', severity: 'warning', title: t('dataSource.overview.noPrice', { count: n(catalog.no_price) }), sub: t('dataSource.overview.noPriceHint') })
    if (catalog.no_category > 0) items.push({ key: 'no-cat', severity: 'info', title: t('dataSource.overview.noCategory', { count: n(catalog.no_category) }), sub: t('dataSource.overview.noCategoryHint') })
    if (catalog.no_brand > 0) items.push({ key: 'no-brand', severity: 'info', title: t('dataSource.overview.noBrand', { count: n(catalog.no_brand) }), sub: t('dataSource.overview.noBrandHint') })
  }

  const needsNudge = items.length === 0 && stats.jobs === 0 ? t('dataSource.overview.noImports') : undefined

  return (
    <div className="space-y-4">
      <WidgetArea area="data_source.overview.kpis">
        <Kpi label={t('dataSource.overview.kpi.products')} value={n(catalog?.total)} sub={catalog ? t('dataSource.overview.activeCount', { count: n(catalog.active) }) : undefined} />
        <Kpi label={t('dataSource.overview.kpi.changed')} value={n(stats.created + stats.updated)} sub={t('dataSource.overview.newUpdated', { created: n(stats.created), updated: n(stats.updated) })} />
        <Kpi label={t('dataSource.overview.kpi.lastImport')} value={lastImportTone} sub={stats.lastImport ? when(stats.lastImport.created_at, region) : undefined} />
        <Kpi label={t('dataSource.overview.kpi.lastSync')} value={lastSyncTone} sub={gsheet.lastSync ? `${when(gsheet.lastSync.createdAt, region)}${syncTook ? `, ${syncTook}` : ''}` : undefined} />
        <Kpi label={t('dataSource.overview.kpi.skipped')} value={n(stats.failedRows)} sub={stats.jobs ? t('dataSource.overview.ofJobs', { count: n(stats.withErrors + stats.failedJobs), total: n(stats.jobs) }) : undefined} highlight={stats.failedRows > 0} />
        <Kpi
          label={t('dataSource.overview.kpi.sheet')}
          value={gsheet.state === 'connected' ? t('dataSource.overview.connected') : gsheet.state === 'needs_reconnect' ? t('dataSource.overview.reconnect') : t('dataSource.overview.notConnected')}
          sub={gsheet.spreadsheetId ? t('dataSource.overview.linked') : gsheet.state === 'connected' ? t('dataSource.overview.noSheet') : undefined}
          highlight={gsheet.state === 'needs_reconnect'}
        />
      </WidgetArea>

      <WidgetArea area="data_source.overview.attention" kind="blocks" cols={1}>
      <AttentionList items={items} empty={needsNudge ?? t('dataSource.overview.allGood')} />
      </WidgetArea>

      <WidgetArea area="data_source.overview.shortcuts" kind="blocks" cols={2} className="grid gap-4 md:grid-cols-2">
        <QuickCard title={t('dataSource.overview.upload.title')} text={t('dataSource.overview.upload.text')} cta={t('dataSource.overview.upload.cta')} onClick={() => onGoto('import')} />
        <QuickCard
          title={t('dataSource.overview.sheet.title')}
          text={gsheet.spreadsheetId ? t('dataSource.overview.sheet.linkedText') : gsheet.connected ? t('dataSource.overview.sheet.connectedText') : t('dataSource.overview.sheet.connectText')}
          cta={gsheet.spreadsheetId ? t('dataSource.overview.sheet.openSheet') : t('dataSource.overview.sheet.openTab')}
          href={gsheet.spreadsheetId ? sheetUrl(gsheet.spreadsheetId) : undefined}
          external={!!gsheet.spreadsheetId}
          onClick={() => onGoto('google_sheet')}
        />
      </WidgetArea>
    </div>
  )
}

function QuickCard({ title, text, cta, onClick, href, external }: { title: string; text: string; cta: string; onClick?: () => void; href?: string; external?: boolean }) {
  const { attrs, note, titleIcon } = useOwnCard()
  return (
    <div {...attrs} className="bg-surface-elevated border border-border-default rounded-xl p-4 flex flex-col gap-2">
      <p className="text-sm font-semibold text-foreground">
        {titleIcon}
        {title}
        {note}
      </p>
      <p className="text-sm text-foreground-muted flex-1">{text}</p>
      <div className="flex gap-2">
        {href && external ? (
          <a href={href} target="_blank" rel="noreferrer" className="relative hit-44 text-sm text-accent-500 hover:underline">
            {cta}
          </a>
        ) : href ? (
          <Link href={href} className="relative hit-44 text-sm text-accent-500 hover:underline">
            {cta}
          </Link>
        ) : (
          <button type="button" onClick={onClick} className="relative hit-44 text-sm text-accent-500 hover:underline">
            {cta}
          </button>
        )}
      </div>
    </div>
  )
}
