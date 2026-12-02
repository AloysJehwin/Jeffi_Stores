'use client'

import { DataTable, StatusBadge, type DataCol, type StatusMap } from '@/components/admin/kit'
import type { FlagshipCert, FlagshipNode, FlagshipVolume, FlagshipWorkload } from '@controller/lib/infrastructure/flagship'
import { bytes, dateIN } from '../cells'

// Jeffi Stores' live infrastructure as tables: workloads, cluster nodes, volumes and TLS certificates.

const TONE_OK = 'text-green-600 dark:text-green-400'
const TONE_WARN = 'text-amber-600 dark:text-amber-400'
const TONE_BAD = 'text-red-600 dark:text-red-400'

export const cores = (v: number | null | undefined) => (v == null ? '—' : v >= 1 ? `${+v.toFixed(2)}` : `${Math.round(v * 1000)}m`)
const mem = (v: number | null | undefined) => (v == null || v === 0 ? '—' : bytes(v))
const sum = (xs: (number | null)[]) => (xs.some(x => x != null) ? xs.reduce<number>((n, x) => n + (x ?? 0), 0) : null)
const pair = (a: string, b: string) => (a === '—' && b === '—' ? '—' : `${a} / ${b}`)
const age = (iso: string | null) => {
  if (!iso) return '—'
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  return d < 1 ? 'today' : d < 60 ? `${d}d` : `${Math.floor(d / 30)}mo`
}

const reqs = (w: FlagshipWorkload) => ({
  cpuReq: sum(w.containers.map(c => c.cpuRequest)),
  cpuLim: sum(w.containers.map(c => c.cpuLimit)),
  memReq: sum(w.containers.map(c => c.memoryRequest)),
  memLim: sum(w.containers.map(c => c.memoryLimit)),
})
const nodesOf = (w: FlagshipWorkload) => [...new Set(w.pods.map(p => p.node).filter(Boolean))].join(', ') || '—'

const Replicas = ({ w }: { w: FlagshipWorkload }) => {
  const cls = w.desired === 0 ? 'text-foreground-muted' : w.ready >= w.desired ? TONE_OK : TONE_WARN
  return <span className={`tabular-nums ${cls}`}>{w.desired === 0 ? 'scaled to 0' : `${w.ready}/${w.desired}`}</span>
}

const WORKLOAD_COLS: DataCol<FlagshipWorkload>[] = [
  {
    key: 'name',
    label: 'Workload',
    sort: w => w.name,
    render: w => (
      <div className="min-w-0">
        <p className="font-mono text-xs text-foreground break-all">{w.name}</p>
        <p className="text-xs text-foreground-muted">{w.kind}</p>
      </div>
    ),
  },
  { key: 'replicas', label: 'Replicas', num: true, sort: w => (w.desired ? w.ready / w.desired : 1), render: w => <Replicas w={w} /> },
  { key: 'image', label: 'Image', hideBelow: 'lg', sort: w => w.imageTag ?? '', render: w => <span className="font-mono text-xs break-all">{w.imageTag ?? '—'}</span> },
  { key: 'cpu', label: 'CPU req / limit', hideBelow: 'md', sort: w => reqs(w).cpuReq ?? 0, render: w => <span className="tabular-nums text-xs">{pair(cores(reqs(w).cpuReq), cores(reqs(w).cpuLim))}</span> },
  { key: 'mem', label: 'Memory req / limit', hideBelow: 'md', sort: w => reqs(w).memReq ?? 0, render: w => <span className="tabular-nums text-xs">{pair(mem(reqs(w).memReq), mem(reqs(w).memLim))}</span> },
  { key: 'use', label: 'Using now', hideBelow: 'lg', sort: w => w.cpuUsed ?? 0, render: w => <span className="tabular-nums text-xs">{pair(cores(w.cpuUsed), mem(w.memoryUsed))}</span> },
  { key: 'restarts', label: 'Restarts', num: true, sort: w => w.restarts, render: w => <span className={w.restarts > 5 ? TONE_WARN : undefined}>{w.restarts}</span> },
  { key: 'node', label: 'Node', hideBelow: 'xl', sort: w => nodesOf(w), render: w => <span className="font-mono text-xs">{nodesOf(w)}</span> },
]

export function WorkloadsTable({ workloads }: { workloads: FlagshipWorkload[] }) {
  return (
    <DataTable
      sortNs="fw"
      rows={workloads}
      cols={WORKLOAD_COLS}
      rowKey={w => `${w.kind}/${w.name}`}
      noun="workloads"
      paged
      empty="No workloads found in the platform namespace."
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
              <span>{w.kind}{w.imageTag ? ` · ${w.imageTag}` : ''}</span>
              <span>CPU {pair(cores(r.cpuReq), cores(r.cpuLim))}</span>
              <span>Mem {pair(mem(r.memReq), mem(r.memLim))}</span>
              <span>{w.restarts} restart{w.restarts === 1 ? '' : 's'}</span>
            </div>
          </div>
        )
      }}
    />
  )
}

const NODE_STATE: StatusMap = { ready: { label: 'Ready', tone: 'green' }, not_ready: { label: 'Not ready', tone: 'red' } }
const CLOUD: Record<string, string> = { aws: 'AWS', azure: 'Azure', unknown: 'Unknown' }
const used = (u: number | null, cap: number, f: (n: number) => string) => (u == null ? f(cap) : `${f(u)} of ${f(cap)}`)

const NODE_COLS: DataCol<FlagshipNode>[] = [
  { key: 'name', label: 'Node', sort: n => n.name, render: n => <span className="font-mono text-xs break-all">{n.name}</span> },
  { key: 'cloud', label: 'Cloud', sort: n => n.cloud, render: n => CLOUD[n.cloud] ?? n.cloud },
  { key: 'role', label: 'Role', sort: n => n.role, render: n => <span className="capitalize">{n.role}</span> },
  { key: 'size', label: 'VM size', hideBelow: 'md', sort: n => n.vmSize ?? '', render: n => <span className="font-mono text-xs">{n.vmSize ?? '—'}</span> },
  { key: 'arch', label: 'Arch', hideBelow: 'lg', sort: n => n.arch ?? '', render: n => <span className="text-xs">{n.arch ?? '—'}</span> },
  { key: 'cpu', label: 'CPU', sort: n => n.cpu.capacity, render: n => <span className="tabular-nums text-xs">{used(n.cpu.used, n.cpu.capacity, cores)}</span> },
  { key: 'mem', label: 'Memory', sort: n => n.memory.capacity, render: n => <span className="tabular-nums text-xs">{used(n.memory.used, n.memory.capacity, mem)}</span> },
  { key: 'disk', label: 'Disk', hideBelow: 'md', num: true, sort: n => n.disk ?? 0, render: n => <span className="tabular-nums text-xs">{mem(n.disk)}</span> },
  { key: 'pods', label: 'Pods', hideBelow: 'lg', num: true, sort: n => n.pods, render: n => n.pods },
  { key: 'state', label: 'State', sort: n => (n.ready ? 0 : 1), render: n => <StatusBadge status={n.ready ? 'ready' : 'not_ready'} map={NODE_STATE} /> },
  { key: 'kubelet', label: 'Kubelet', hideBelow: 'xl', sort: n => n.kubelet ?? '', render: n => <span className="font-mono text-xs">{n.kubelet ?? '—'}</span> },
  { key: 'age', label: 'Age', hideBelow: 'xl', sortType: 'date', sort: n => (n.createdAt ? new Date(n.createdAt).getTime() : 0), render: n => <span className="text-foreground-muted">{age(n.createdAt)}</span> },
]

export function NodesTable({ nodes }: { nodes: FlagshipNode[] }) {
  return (
    <DataTable
      sortNs="fn"
      rows={nodes}
      cols={NODE_COLS}
      rowKey={n => n.name}
      noun="nodes"
      paged
      empty="No nodes found."
      bare
      mobileCard={n => (
        <div className="rounded-xl border border-border-default bg-surface-elevated p-3 space-y-1 min-w-0">
          <div className="flex items-start justify-between gap-2 min-w-0">
            <span className="min-w-0 font-mono text-xs text-foreground break-all">{n.name}</span>
            <StatusBadge status={n.ready ? 'ready' : 'not_ready'} map={NODE_STATE} />
          </div>
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-foreground-muted">
            <span>{CLOUD[n.cloud] ?? n.cloud} · {n.role}{n.vmSize ? ` · ${n.vmSize}` : ''}</span>
            <span>CPU {used(n.cpu.used, n.cpu.capacity, cores)}</span>
            <span>Mem {used(n.memory.used, n.memory.capacity, mem)}</span>
            <span>Disk {mem(n.disk)}</span>
          </div>
        </div>
      )}
    />
  )
}

const VOLUME_COLS: DataCol<FlagshipVolume>[] = [
  { key: 'name', label: 'Volume', sort: v => v.name, render: v => <span className="font-mono text-xs break-all">{v.name}</span> },
  { key: 'kind', label: 'Type', sort: v => v.kind, render: v => (v.kind === 'pvc' ? 'Claim (PVC)' : 'Node disk (hostPath)') },
  { key: 'workload', label: 'Used by', hideBelow: 'md', sort: v => v.workload ?? '', render: v => <span className="font-mono text-xs break-all">{v.workload ?? '—'}</span> },
  { key: 'size', label: 'Size', num: true, sort: v => v.size ?? 0, render: v => <span className="tabular-nums">{v.size ? bytes(v.size) : '—'}</span> },
  {
    key: 'where',
    label: 'Class / path',
    hideBelow: 'md',
    sort: v => v.storageClass ?? v.path ?? '',
    render: v => <span className="font-mono text-xs break-all">{v.kind === 'pvc' ? (v.storageClass ?? '—') : v.path}</span>,
  },
  { key: 'node', label: 'Node', hideBelow: 'lg', sort: v => v.node ?? '', render: v => <span className="font-mono text-xs">{v.node ?? '—'}</span> },
  { key: 'phase', label: 'State', sort: v => v.phase ?? '', render: v => (v.phase ? <span className={v.phase === 'Bound' ? TONE_OK : TONE_WARN}>{v.phase}</span> : <span className="text-foreground-muted">mounted</span>) },
]

export function VolumesTable({ volumes }: { volumes: FlagshipVolume[] }) {
  return <DataTable sortNs="fv" rows={volumes} cols={VOLUME_COLS} rowKey={v => `${v.kind}/${v.name}/${v.workload}`} noun="volumes" paged empty="No volumes." bare />
}

const daysLeft = (iso: string | null) => (iso ? Math.floor((new Date(iso).getTime() - Date.now()) / 86_400_000) : null)

function Expiry({ at }: { at: string | null }) {
  const d = daysLeft(at)
  if (d == null) return <span className="text-foreground-muted">—</span>
  const cls = d < 0 ? TONE_BAD : d < 14 ? TONE_WARN : 'text-foreground'
  return (
    <span className={cls}>
      {dateIN(at)}
      <span className="text-xs ml-1.5">{d < 0 ? `expired ${-d}d ago` : `${d}d left`}</span>
    </span>
  )
}

const CERT_COLS: DataCol<FlagshipCert>[] = [
  {
    key: 'name',
    label: 'Certificate',
    sort: c => c.name,
    render: c => (
      <div className="min-w-0">
        <p className="font-mono text-xs break-all">{c.name}</p>
        <p className="text-xs text-foreground-muted">{c.namespace}</p>
      </div>
    ),
  },
  { key: 'hosts', label: 'Covers', hideBelow: 'md', sort: c => c.dnsNames[0] ?? '', render: c => <span className="text-xs break-all">{c.dnsNames.join(', ') || '—'}</span> },
  { key: 'state', label: 'State', sort: c => (c.ready ? 0 : 1), render: c => <span className={c.ready ? TONE_OK : TONE_BAD}>{c.ready ? 'Ready' : 'Not ready'}</span> },
  { key: 'expires', label: 'Expires', sortType: 'date', sort: c => (c.notAfter ? new Date(c.notAfter).getTime() : 0), render: c => <span className="text-xs"><Expiry at={c.notAfter} /></span> },
  { key: 'renews', label: 'Renews', hideBelow: 'lg', sortType: 'date', sort: c => (c.renewalTime ? new Date(c.renewalTime).getTime() : 0), render: c => <span className="text-xs text-foreground-muted">{dateIN(c.renewalTime)}</span> },
]

export function CertificatesTable({ certs }: { certs: FlagshipCert[] }) {
  return <DataTable sortNs="fc" rows={certs} cols={CERT_COLS} rowKey={c => `${c.namespace}/${c.name}`} noun="certificates" paged empty="No cert-manager certificates found." bare />
}
