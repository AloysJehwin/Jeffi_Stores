'use client'

import { Unplug } from 'lucide-react'
import { Table, type Col } from '@/components/admin/kit/core'
import { Card, Field, Fields } from '@/components/admin/kit/layout'
import { EmptyState } from '@/components/admin/kit/states'
import { badgeCls } from '@/components/admin/kit/tones'
import type { ClusterState, NodeRow } from '@controller/lib/infrastructure/cluster'
import UsageBar from './UsageBar'
import { CLOUD_LABEL, ago, cores, gib } from './format'

const ROLE_LABEL: Record<string, string> = {
  core: 'Core',
  edge: 'Tenant edge',
  'pool-basic': 'Shared pool',
  dedicated: 'Store server',
  'control-plane': 'Control plane',
  worker: 'Worker',
}

/** Why the cluster can't be read, and how to connect it. */
export function ClusterNotConnected({ reason, kubeconfig }: { reason: string; kubeconfig: string | null }) {
  return (
    <EmptyState
      icon={<Unplug className="h-5 w-5" />}
      title="Cluster not connected"
      body={
        <span className="block space-y-1">
          <span className="block">{reason}</span>
          <span className="block">
            In the cluster the controller reads it with its ServiceAccount. Elsewhere, set <code className="font-mono text-xs">INFRA_KUBECONFIG</code> to a
            kubeconfig file for the Jeffi cluster{kubeconfig ? ` (now ${kubeconfig})` : ''}; the default kubectl context is never used.
          </span>
        </span>
      }
    />
  )
}

const cols: Col<NodeRow>[] = [
  {
    key: 'name',
    label: 'Node',
    sort: n => n.name,
    render: n => (
      <div className="min-w-0">
        <p className="font-medium text-foreground">{n.name}</p>
        <p className="text-[11px] text-foreground-muted">{[n.instanceType, n.zone ?? n.region].filter(Boolean).join(' · ') || '—'}</p>
      </div>
    ),
  },
  { key: 'cloud', label: 'Cloud', sort: n => n.cloud, render: n => CLOUD_LABEL[n.cloud] ?? n.cloud },
  {
    key: 'role',
    label: 'Role',
    sort: n => n.role,
    render: n => (
      <div>
        <p>{ROLE_LABEL[n.role] ?? n.role}</p>
        {n.tenant && <p className="text-[11px] text-foreground-muted">{n.tenant}</p>}
      </div>
    ),
  },
  {
    key: 'ready',
    label: 'Ready',
    sort: n => (n.ready ? 1 : 0),
    render: n => (
      <span className={badgeCls(!n.ready ? 'red' : n.unschedulable ? 'amber' : 'green')}>{!n.ready ? 'Not ready' : n.unschedulable ? 'Cordoned' : 'Ready'}</span>
    ),
  },
  {
    key: 'cpu',
    label: 'CPU',
    sort: n => (n.cpu.used ?? n.cpu.requested) / (n.cpu.allocatable || 1),
    render: n => (
      <UsageBar
        part={n.cpu.used ?? n.cpu.requested}
        whole={n.cpu.allocatable}
        label={`${cores(n.cpu.used ?? n.cpu.requested)} / ${cores(n.cpu.allocatable)} cores${n.cpu.used == null ? ' requested' : ''}`}
        title={`Capacity ${cores(n.cpu.capacity)} · requested ${cores(n.cpu.requested)}${n.cpu.used != null ? ` · in use ${cores(n.cpu.used)}` : ''}`}
      />
    ),
  },
  {
    key: 'memory',
    label: 'Memory',
    sort: n => (n.memory.used ?? n.memory.requested) / (n.memory.allocatable || 1),
    render: n => (
      <UsageBar
        part={n.memory.used ?? n.memory.requested}
        whole={n.memory.allocatable}
        label={`${gib(n.memory.used ?? n.memory.requested)} / ${gib(n.memory.allocatable)}${n.memory.used == null ? ' requested' : ''}`}
        title={`Capacity ${gib(n.memory.capacity)} · requested ${gib(n.memory.requested)}${n.memory.used != null ? ` · in use ${gib(n.memory.used)}` : ''}`}
      />
    ),
  },
  { key: 'pods', label: 'Pods', num: true, sort: n => n.pods.running, render: n => `${n.pods.running} / ${n.pods.capacity || '—'}` },
  { key: 'age', label: 'Joined', sort: n => n.createdAt ?? '', render: n => <span className="text-foreground-muted">{ago(n.createdAt)}</span> },
]

/** The cluster's nodes across both clouds. */
export default function NodesPanel({ cluster }: { cluster: ClusterState }) {
  if (!cluster.connected) return <ClusterNotConnected reason={cluster.reason} kubeconfig={cluster.kubeconfig} />
  const ready = cluster.nodes.filter(n => n.ready).length
  return (
    <div className="space-y-4">
      <Card title={`Cluster ${cluster.name}`} hint={cluster.metrics ? undefined : 'metrics-server did not answer: CPU and memory show what pods request, not what they use.'}>
        <Fields cols={3}>
          <Field label="API server" value={cluster.server} mono />
          <Field label="Version" value={cluster.version ?? '—'} />
          <Field label="Read through" value={cluster.mode === 'in-cluster' ? 'ServiceAccount (in cluster)' : 'INFRA_KUBECONFIG'} />
          <Field label="Nodes ready" value={`${ready} of ${cluster.nodes.length}`} />
          <Field label="Clouds" value={[...new Set(cluster.nodes.map(n => CLOUD_LABEL[n.cloud] ?? n.cloud))].join(', ') || '—'} />
          <Field label="Read" value={new Date(cluster.at).toLocaleTimeString('en-IN')} />
        </Fields>
      </Card>
      <Card title="Nodes" flush>
        <div className="px-2 pb-3 sm:px-3">
          <Table rows={cluster.nodes} cols={cols} rowKey={n => n.name} empty="The cluster has no nodes." noun="nodes" pageSize={25} />
        </div>
      </Card>
    </div>
  )
}
