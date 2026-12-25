'use client'

import { useLocale, useTranslations } from 'next-intl'
import type { Translate } from '@controller/components/controller/infrastructure/format'
import { DataTable, StatusBadge, type DataCol, type StatusMap } from '@/components/admin/kit'
import type { FlagshipCert, FlagshipNode, FlagshipVolume, FlagshipWorkload } from '@controller/lib/infrastructure/flagship'
import { bytes, camel, cores, dateIN } from '../cells'

// Jeffi Stores' live infrastructure as tables: workloads, cluster nodes, volumes and TLS certificates.

const TONE_OK = 'text-green-600 dark:text-green-400'
const TONE_WARN = 'text-amber-600 dark:text-amber-400'
const TONE_BAD = 'text-red-600 dark:text-red-400'

const mem = (v: number | null | undefined) => (v == null || v === 0 ? '—' : bytes(v))
const sum = (xs: (number | null)[]) => (xs.some(x => x != null) ? xs.reduce<number>((n, x) => n + (x ?? 0), 0) : null)
const pair = (a: string, b: string) => (a === '—' && b === '—' ? '—' : `${a} / ${b}`)
const age = (t: Translate, iso: string | null) => {
  if (!iso) return '—'
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  return d < 1 ? t('tenantDetail.flagshipTables.today') : d < 60 ? t('tenantDetail.flagshipTables.ageDays', { count: d }) : t('tenantDetail.flagshipTables.ageMonths', { count: Math.floor(d / 30) })
}

const reqs = (w: FlagshipWorkload) => ({
  cpuReq: sum(w.containers.map(c => c.cpuRequest)),
  cpuLim: sum(w.containers.map(c => c.cpuLimit)),
  memReq: sum(w.containers.map(c => c.memoryRequest)),
  memLim: sum(w.containers.map(c => c.memoryLimit)),
})
const nodesOf = (w: FlagshipWorkload) => [...new Set(w.pods.map(p => p.node).filter(Boolean))].join(', ') || '—'

const Replicas = ({ w }: { w: FlagshipWorkload }) => {
  const t = useTranslations('controller.console')
  const cls = w.desired === 0 ? 'text-foreground-muted' : w.ready >= w.desired ? TONE_OK : TONE_WARN
  return <span className={`tabular-nums ${cls}`}>{w.desired === 0 ? t('tenantDetail.flagshipTables.scaledToZero') : `${w.ready}/${w.desired}`}</span>
}

const workloadCols = (t: Translate): DataCol<FlagshipWorkload>[] => [
  {
    key: 'name',
    label: t('tenantDetail.flagshipTables.workload'),
    sort: w => w.name,
    render: w => (
      <div className="min-w-0">
        <p className="font-mono text-xs text-foreground break-all">{w.name}</p>
        <p className="text-xs text-foreground-muted">{w.kind}</p>
      </div>
    ),
  },
  { key: 'replicas', label: t('tenantDetail.flagshipTables.replicas'), num: true, sort: w => (w.desired ? w.ready / w.desired : 1), render: w => <Replicas w={w} /> },
  { key: 'image', label: t('tenantDetail.flagshipTables.image'), hideBelow: 'lg', sort: w => w.imageTag ?? '', render: w => <span className="font-mono text-xs break-all">{w.imageTag ?? '—'}</span> },
  { key: 'cpu', label: t('tenantDetail.flagshipTables.cpuReqLimit'), hideBelow: 'md', sort: w => reqs(w).cpuReq ?? 0, render: w => <span className="tabular-nums text-xs">{pair(cores(reqs(w).cpuReq), cores(reqs(w).cpuLim))}</span> },
  { key: 'mem', label: t('tenantDetail.flagshipTables.memReqLimit'), hideBelow: 'md', sort: w => reqs(w).memReq ?? 0, render: w => <span className="tabular-nums text-xs">{pair(mem(reqs(w).memReq), mem(reqs(w).memLim))}</span> },
  { key: 'use', label: t('tenantDetail.flagshipTables.usingNow'), hideBelow: 'lg', sort: w => w.cpuUsed ?? 0, render: w => <span className="tabular-nums text-xs">{pair(cores(w.cpuUsed), mem(w.memoryUsed))}</span> },
  { key: 'restarts', label: t('tenantDetail.flagshipTables.restarts'), num: true, sort: w => w.restarts, render: w => <span className={w.restarts > 5 ? TONE_WARN : undefined}>{w.restarts}</span> },
  { key: 'node', label: t('tenantDetail.flagshipTables.node'), hideBelow: 'xl', sort: w => nodesOf(w), render: w => <span className="font-mono text-xs">{nodesOf(w)}</span> },
]

export function WorkloadsTable({ workloads }: { workloads: FlagshipWorkload[] }) {
  const t = useTranslations('controller.console')
  return (
    <DataTable
      sortNs="fw"
      rows={workloads}
      cols={workloadCols(t)}
      rowKey={w => `${w.kind}/${w.name}`}
      noun={t('tenantDetail.flagshipTables.workloadsNoun')}
      paged
      empty={t('tenantDetail.flagshipTables.noWorkloads')}
      bare
      mobileCard={w => {
        const r = reqs(w)
        return (
          <div className="rounded-xl border border-border-default bg-surface-elevated p-3 space-y-1 min-w-0">
            <div className="flex items-start justify-between gap-2 min-w-0">
              <span className="min-w-0 font-mono text-xs text-foreground break-all">{w.name}</span>
              <span className="shrink-0 text-xs"><Replicas w={w} /></span>
            </div>
            <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-foreground-muted">
              <span className="min-w-0 break-all">{w.kind}{w.imageTag ? ` · ${w.imageTag}` : ''}</span>
              <span>{t('tenantDetail.flagshipTables.cpuValue', { value: pair(cores(r.cpuReq), cores(r.cpuLim)) })}</span>
              <span>{t('tenantDetail.flagshipTables.memValue', { value: pair(mem(r.memReq), mem(r.memLim)) })}</span>
              <span>{t('tenantDetail.flagshipTables.restartCount', { count: w.restarts })}</span>
            </div>
          </div>
        )
      }}
    />
  )
}

const nodeState = (t: Translate): StatusMap => ({ ready: { label: t('tenantDetail.flagshipTables.ready'), tone: 'green' }, not_ready: { label: t('tenantDetail.flagshipTables.notReady'), tone: 'red' } })
const CLOUD: Record<string, string> = { aws: 'AWS', azure: 'Azure' }
const cloudName = (t: Translate, c: string) => (c === 'unknown' ? t('tenantDetail.flagshipTables.unknownCloud') : CLOUD[c] ?? c)
// i18n-keys: controller.console.tenantDetail.nodeRole.*
const roleName = (t: Translate, role: string) => (t.has(`tenantDetail.nodeRole.${camel(role)}`) ? t(`tenantDetail.nodeRole.${camel(role)}`) : role)
const used = (t: Translate, u: number | null, cap: number, f: (n: number) => string) => (u == null ? f(cap) : t('tenantDetail.flagshipTables.usedOf', { used: f(u), total: f(cap) }))

const nodeCols = (t: Translate): DataCol<FlagshipNode>[] => [
  { key: 'name', label: t('tenantDetail.flagshipTables.node'), sort: n => n.name, render: n => <span className="font-mono text-xs break-all">{n.name}</span> },
  { key: 'cloud', label: t('tenantDetail.flagshipTables.cloud'), sort: n => n.cloud, render: n => cloudName(t, n.cloud) },
  { key: 'role', label: t('tenantDetail.flagshipTables.role'), sort: n => n.role, render: n => <span className="capitalize">{roleName(t, n.role)}</span> },
  { key: 'size', label: t('tenantDetail.flagshipTables.vmSize'), hideBelow: 'md', sort: n => n.vmSize ?? '', render: n => <span className="font-mono text-xs">{n.vmSize ?? '—'}</span> },
  { key: 'arch', label: t('tenantDetail.flagshipTables.arch'), hideBelow: 'lg', sort: n => n.arch ?? '', render: n => <span className="text-xs">{n.arch ?? '—'}</span> },
  { key: 'cpu', label: t('tenantDetail.flagshipTables.cpu'), sort: n => n.cpu.capacity, render: n => <span className="tabular-nums text-xs">{used(t, n.cpu.used, n.cpu.capacity, cores)}</span> },
  { key: 'mem', label: t('tenantDetail.flagshipTables.memory'), sort: n => n.memory.capacity, render: n => <span className="tabular-nums text-xs">{used(t, n.memory.used, n.memory.capacity, mem)}</span> },
  { key: 'disk', label: t('tenantDetail.flagshipTables.disk'), hideBelow: 'md', num: true, sort: n => n.disk ?? 0, render: n => <span className="tabular-nums text-xs">{mem(n.disk)}</span> },
  { key: 'pods', label: t('tenantDetail.flagshipTables.pods'), hideBelow: 'lg', num: true, sort: n => n.pods, render: n => n.pods },
  { key: 'state', label: t('tenantDetail.flagshipTables.state'), sort: n => (n.ready ? 0 : 1), render: n => <StatusBadge status={n.ready ? 'ready' : 'not_ready'} map={nodeState(t)} /> },
  { key: 'kubelet', label: t('tenantDetail.flagshipTables.kubelet'), hideBelow: 'xl', sort: n => n.kubelet ?? '', render: n => <span className="font-mono text-xs">{n.kubelet ?? '—'}</span> },
  { key: 'age', label: t('tenantDetail.flagshipTables.age'), hideBelow: 'xl', sortType: 'date', sort: n => (n.createdAt ? new Date(n.createdAt).getTime() : 0), render: n => <span className="text-foreground-muted">{age(t, n.createdAt)}</span> },
]

export function NodesTable({ nodes }: { nodes: FlagshipNode[] }) {
  const t = useTranslations('controller.console')
  return (
    <DataTable
      sortNs="fn"
      rows={nodes}
      cols={nodeCols(t)}
      rowKey={n => n.name}
      noun={t('tenantDetail.flagshipTables.nodesNoun')}
      paged
      empty={t('tenantDetail.flagshipTables.noNodes')}
      bare
      mobileCard={n => (
        <div data-list-card="" className="rounded-xl border border-border-default bg-surface-elevated p-3 space-y-1 min-w-0">
          <div className="flex items-start justify-between gap-2 min-w-0">
            <span className="min-w-0 font-mono text-xs text-foreground break-all">{n.name}</span>
            <StatusBadge status={n.ready ? 'ready' : 'not_ready'} map={nodeState(t)} />
          </div>
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-foreground-muted">
            <span>{cloudName(t, n.cloud)} · {roleName(t, n.role)}{n.vmSize ? ` · ${n.vmSize}` : ''}</span>
            <span>{t('tenantDetail.flagshipTables.cpuValue', { value: used(t, n.cpu.used, n.cpu.capacity, cores) })}</span>
            <span>{t('tenantDetail.flagshipTables.memValue', { value: used(t, n.memory.used, n.memory.capacity, mem) })}</span>
            <span>{t('tenantDetail.flagshipTables.diskValue', { value: mem(n.disk) })}</span>
          </div>
        </div>
      )}
    />
  )
}

const volumeCols = (t: Translate): DataCol<FlagshipVolume>[] => [
  { key: 'name', label: t('tenantDetail.flagshipTables.volume'), sort: v => v.name, render: v => <span className="font-mono text-xs break-all">{v.name}</span> },
  { key: 'kind', label: t('tenantDetail.flagshipTables.type'), sort: v => v.kind, render: v => (v.kind === 'pvc' ? t('tenantDetail.flagshipTables.claim') : t('tenantDetail.flagshipTables.hostPath')) },
  { key: 'workload', label: t('tenantDetail.flagshipTables.usedBy'), hideBelow: 'md', sort: v => v.workload ?? '', render: v => <span className="font-mono text-xs break-all">{v.workload ?? '—'}</span> },
  { key: 'size', label: t('tenantDetail.flagshipTables.size'), num: true, sort: v => v.size ?? 0, render: v => <span className="tabular-nums">{v.size ? bytes(v.size) : '—'}</span> },
  {
    key: 'where',
    label: t('tenantDetail.flagshipTables.classPath'),
    hideBelow: 'md',
    sort: v => v.storageClass ?? v.path ?? '',
    render: v => <span className="font-mono text-xs break-all">{v.kind === 'pvc' ? (v.storageClass ?? '—') : v.path}</span>,
  },
  { key: 'node', label: t('tenantDetail.flagshipTables.node'), hideBelow: 'lg', sort: v => v.node ?? '', render: v => <span className="font-mono text-xs">{v.node ?? '—'}</span> },
  { key: 'phase', label: t('tenantDetail.flagshipTables.state'), sort: v => v.phase ?? '', render: v => (v.phase ? <span className={v.phase === 'Bound' ? TONE_OK : TONE_WARN}>{v.phase}</span> : <span className="text-foreground-muted">{t('tenantDetail.flagshipTables.mounted')}</span>) },
]

export function VolumesTable({ volumes }: { volumes: FlagshipVolume[] }) {
  const t = useTranslations('controller.console')
  return <DataTable sortNs="fv" rows={volumes} cols={volumeCols(t)} rowKey={v => `${v.kind}/${v.name}/${v.workload}`} noun={t('tenantDetail.flagshipTables.volumesNoun')} paged empty={t('tenantDetail.flagshipTables.noVolumes')} bare />
}

const daysLeft = (iso: string | null) => (iso ? Math.floor((new Date(iso).getTime() - Date.now()) / 86_400_000) : null)

function Expiry({ at }: { at: string | null }) {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const d = daysLeft(at)
  if (d == null) return <span className="text-foreground-muted">—</span>
  const cls = d < 0 ? TONE_BAD : d < 14 ? TONE_WARN : 'text-foreground'
  return (
    <span className={cls}>
      {dateIN(at, locale)}
      <span className="text-xs ms-1.5">{d < 0 ? t('tenantDetail.flagshipTables.expiredAgo', { days: -d }) : t('tenantDetail.flagshipTables.daysLeft', { days: d })}</span>
    </span>
  )
}

const certCols = (t: Translate, locale: string): DataCol<FlagshipCert>[] => [
  {
    key: 'name',
    label: t('tenantDetail.flagshipTables.certificate'),
    sort: c => c.name,
    render: c => (
      <div className="min-w-0">
        <p className="font-mono text-xs break-all">{c.name}</p>
        <p className="text-xs text-foreground-muted">{c.namespace}</p>
      </div>
    ),
  },
  { key: 'hosts', label: t('tenantDetail.flagshipTables.covers'), hideBelow: 'md', sort: c => c.dnsNames[0] ?? '', render: c => <span className="text-xs break-all">{c.dnsNames.join(', ') || '—'}</span> },
  { key: 'state', label: t('tenantDetail.flagshipTables.state'), sort: c => (c.ready ? 0 : 1), render: c => <span className={c.ready ? TONE_OK : TONE_BAD}>{c.ready ? t('tenantDetail.flagshipTables.ready') : t('tenantDetail.flagshipTables.notReady')}</span> },
  { key: 'expires', label: t('tenantDetail.flagshipTables.expires'), sortType: 'date', sort: c => (c.notAfter ? new Date(c.notAfter).getTime() : 0), render: c => <span className="text-xs"><Expiry at={c.notAfter} /></span> },
  { key: 'renews', label: t('tenantDetail.flagshipTables.renews'), hideBelow: 'lg', sortType: 'date', sort: c => (c.renewalTime ? new Date(c.renewalTime).getTime() : 0), render: c => <span className="text-xs text-foreground-muted">{dateIN(c.renewalTime, locale)}</span> },
]

export function CertificatesTable({ certs }: { certs: FlagshipCert[] }) {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  return <DataTable sortNs="fc" rows={certs} cols={certCols(t, locale)} rowKey={c => `${c.namespace}/${c.name}`} noun={t('tenantDetail.flagshipTables.certificatesNoun')} paged empty={t('tenantDetail.flagshipTables.noCertificates')} bare />
}
