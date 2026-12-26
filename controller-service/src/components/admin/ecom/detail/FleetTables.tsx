'use client'

import { useLocale, useTranslations } from 'next-intl'
import type { Translate } from '@controller/components/controller/infrastructure/format'
import { CopyValue, DataTable, StatusBadge, type DataCol, type StatusMap } from '@/components/admin/kit'
import type { TenantServer } from '@controller/lib/ecom/fleet'
import type { TenantWorkloadStatus } from '@/lib/k8s/tenant-compute'
import { camel, dateTimeIN } from '../cells'

const SERVER_STATE: StatusMap = {
  running: { label: 'Running', tone: 'green' },
  pending: { label: 'Starting', tone: 'amber' },
  stopping: { label: 'Stopping', tone: 'amber' },
  stopped: { label: 'Stopped', tone: 'muted' },
  'shutting-down': { label: 'Shutting down', tone: 'red' },
  terminated: { label: 'Terminated', tone: 'muted' },
}

// i18n-keys: controller.console.tenantDetail.fleet.serverState.*
const serverStates = (t: Translate): StatusMap =>
  Object.fromEntries(Object.entries(SERVER_STATE).map(([k, v]) => [k, { ...v, label: t(`tenantDetail.fleet.serverState.${camel(k)}`) }]))

const Id = ({ id }: { id: string }) => (
  <span className="inline-flex min-w-0 items-center gap-1.5">
    <span className="font-mono text-xs text-foreground break-all">{id}</span>
    <CopyValue value={id} />
  </span>
)

const serverCols = (t: Translate, locale: string): DataCol<TenantServer>[] => [
  { key: 'id', label: t('tenantDetail.fleet.instance'), sort: s => s.id, render: s => <Id id={s.id} /> },
  { key: 'name', label: t('tenantDetail.fleet.name'), hideBelow: 'xl', sort: s => s.name, render: s => <span className="text-foreground-muted">{s.name || '—'}</span> },
  { key: 'type', label: t('tenantDetail.fleet.type'), sort: s => s.type, render: s => <span className="font-mono text-xs">{s.type}</span> },
  { key: 'state', label: t('tenantDetail.fleet.state'), sort: s => s.state, render: s => <StatusBadge status={s.state} map={serverStates(t)} /> },
  { key: 'az', label: t('tenantDetail.fleet.zone'), sort: s => s.az, render: s => s.az },
  { key: 'launched', label: t('tenantDetail.fleet.launched'), sortType: 'date', sort: s => (s.launchedAt ? new Date(s.launchedAt).getTime() : 0), render: s => <span className="text-foreground-muted">{dateTimeIN(s.launchedAt, locale)}</span> },
]

/** The store's own EC2 servers, from the live fleet. */
export function ServersTable({ servers }: { servers: TenantServer[] }) {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  return (
    <DataTable
      sortNs="srv"
      rows={servers}
      cols={serverCols(t, locale)}
      rowKey={s => s.id}
      noun={t('tenantDetail.fleet.serversNoun')}
      paged
      empty={t('tenantDetail.fleet.noServers')}
      bare
      mobileCard={s => (
        <div data-list-card="" className="rounded-xl border border-border-default bg-surface-elevated p-3 space-y-1.5 min-w-0">
          <div className="flex items-start justify-between gap-2 min-w-0">
            <Id id={s.id} />
            <StatusBadge status={s.state} map={serverStates(t)} />
          </div>
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-foreground-muted">
            <span className="font-mono">{s.type}</span>
            <span>{s.az}</span>
            <span>{t('tenantDetail.fleet.launchedOn', { date: dateTimeIN(s.launchedAt, locale) })}</span>
          </div>
        </div>
      )}
    />
  )
}

type Pod = TenantWorkloadStatus['pods'][number]

const PodState = ({ p }: { p: Pod }) => {
  const t = useTranslations('controller.console')
  return <span className={p.ready ? 'text-green-600 dark:text-green-400' : 'text-amber-600 dark:text-amber-400'}>{p.ready ? t('tenantDetail.fleet.ready') : p.phase}</span>
}

const podCols = (t: Translate, locale: string): DataCol<Pod>[] => [
  { key: 'name', label: t('tenantDetail.fleet.pod'), sort: p => p.name, render: p => <span className="font-mono text-xs break-all">{p.name}</span> },
  { key: 'status', label: t('tenantDetail.fleet.status'), sort: p => (p.ready ? 'Ready' : p.phase), render: p => <PodState p={p} /> },
  { key: 'restarts', label: t('tenantDetail.fleet.restarts'), num: true, sort: p => p.restarts, render: p => p.restarts },
  { key: 'node', label: t('tenantDetail.fleet.node'), hideBelow: 'lg', sort: p => p.node ?? '', render: p => <span className="font-mono text-xs">{p.node ?? '—'}</span> },
  { key: 'started', label: t('tenantDetail.fleet.started'), sortType: 'date', sort: p => (p.startedAt ? new Date(p.startedAt).getTime() : 0), render: p => <span className="text-foreground-muted">{dateTimeIN(p.startedAt, locale)}</span> },
]

/** The store's pods, read live from the API server. */
export function PodsTable({ pods }: { pods: Pod[] }) {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  return (
    <DataTable
      sortNs="pod"
      rows={pods}
      cols={podCols(t, locale)}
      rowKey={p => p.name}
      noun={t('tenantDetail.fleet.podsNoun')}
      paged
      empty={t('tenantDetail.fleet.noPods')}
      bare
      mobileCard={p => (
        <div data-list-card="" className="rounded-xl border border-border-default bg-surface-elevated p-3 space-y-1 min-w-0">
          <div className="flex items-start justify-between gap-2 min-w-0">
            <span className="min-w-0 font-mono text-xs text-foreground break-all">{p.name}</span>
            <span className="shrink-0 text-xs">
              <PodState p={p} />
            </span>
          </div>
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-foreground-muted">
            <span>{t('tenantDetail.fleet.restartCount', { count: p.restarts })}</span>
            {p.node && <span className="font-mono break-all">{p.node}</span>}
            <span>{dateTimeIN(p.startedAt, locale)}</span>
          </div>
        </div>
      )}
    />
  )
}
