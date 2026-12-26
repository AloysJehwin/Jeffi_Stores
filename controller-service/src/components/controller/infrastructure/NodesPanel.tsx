'use client'

import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { Unplug } from 'lucide-react'
import { Table, type Col } from '@/components/admin/kit/core'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { Card, Field, Fields } from '@/components/admin/kit/layout'
import { EmptyState } from '@/components/admin/kit/states'
import { badgeCls } from '@/components/admin/kit/tones'
import Link from 'next/link'
import type { ClusterState, NodeRow } from '@controller/lib/infrastructure/cluster'
import type { InfraSummary } from '@controller/lib/infrastructure/load'
import { FlagshipBadge } from '@controller/components/admin/ecom/cells'
import UsageBar from './UsageBar'
import { ago, cloudLabel, cores, gib, type Translate } from './format'

// i18n-keys: controller.console.infrastructure.role.*
const ROLE_KEY: Record<string, string> = {
  core: 'core',
  edge: 'edge',
  'pool-basic': 'poolBasic',
  dedicated: 'dedicated',
  'control-plane': 'controlPlane',
  worker: 'worker',
}

/** Why the cluster can't be read, and how to connect it. */
export function ClusterNotConnected({ reason, kubeconfig }: { reason: string; kubeconfig: string | null }) {
  const t = useTranslations('controller.console')
  const code = (chunks: React.ReactNode) => <code dir="ltr" className="font-mono text-xs">{chunks}</code>
  return (
    <EmptyState
      icon={<Unplug className="h-5 w-5" />}
      title={t('infrastructure.nodes.notConnectedTitle')}
      body={
        <span className="block space-y-1">
          <span className="block">{reason}</span>
          <span className="block">
            {kubeconfig ? t.rich('infrastructure.nodes.howToConnectWithPath', { path: kubeconfig, code }) : t.rich('infrastructure.nodes.howToConnect', { code })}
          </span>
        </span>
      }
    />
  )
}

type Flagship = InfraSummary['flagship']

const nodeCols = (t: Translate, flagship: Flagship): Col<NodeRow>[] => [
  {
    key: 'name',
    label: t('infrastructure.nodes.node'),
    sort: n => n.name,
    render: n => (
      <div className="min-w-0">
        <p className="font-medium text-foreground">{n.name}</p>
        <p className="text-[11px] text-foreground-muted">{[n.instanceType, n.zone ?? n.region].filter(Boolean).join(' · ') || '—'}</p>
      </div>
    ),
  },
  { key: 'cloud', label: t('infrastructure.nodes.cloud'), sort: n => n.cloud, render: n => cloudLabel(t, n.cloud) },
  {
    key: 'role',
    label: t('infrastructure.nodes.role'),
    sort: n => n.role,
    render: n => (
      <div>
        <p>{ROLE_KEY[n.role] ? t(`infrastructure.role.${ROLE_KEY[n.role]}`) : n.role}</p>
        {n.tenant && <p className="text-[11px] text-foreground-muted">{n.tenant}</p>}
        {n.flagship && flagship && (
          <p className="mt-0.5 flex items-center gap-1.5 text-[11px]">
            <Link href={`/instances/${flagship.id}`} className="text-accent-600 hover:underline max-md:relative max-md:hit-44">
              {flagship.name}
            </Link>
            <FlagshipBadge />
          </p>
        )}
      </div>
    ),
  },
  {
    key: 'ready',
    label: t('infrastructure.nodes.ready'),
    sort: n => (n.ready ? 1 : 0),
    render: n => (
      <span className={badgeCls(!n.ready ? 'red' : n.unschedulable ? 'amber' : 'green')}>
        {!n.ready ? t('infrastructure.nodes.notReady') : n.unschedulable ? t('infrastructure.nodes.cordoned') : t('infrastructure.nodes.ready')}
      </span>
    ),
  },
  {
    key: 'cpu',
    label: t('infrastructure.nodes.cpu'),
    sort: n => (n.cpu.used ?? n.cpu.requested) / (n.cpu.allocatable || 1),
    render: n => (
      <UsageBar
        part={n.cpu.used ?? n.cpu.requested}
        whole={n.cpu.allocatable}
        label={t(n.cpu.used == null ? 'infrastructure.nodes.coresRequested' : 'infrastructure.nodes.cores', { used: cores(n.cpu.used ?? n.cpu.requested), total: cores(n.cpu.allocatable) })}
        title={
          n.cpu.used != null
            ? t('infrastructure.nodes.capacityTitleInUse', { capacity: cores(n.cpu.capacity), requested: cores(n.cpu.requested), used: cores(n.cpu.used) })
            : t('infrastructure.nodes.capacityTitle', { capacity: cores(n.cpu.capacity), requested: cores(n.cpu.requested) })
        }
      />
    ),
  },
  {
    key: 'memory',
    label: t('infrastructure.nodes.memory'),
    sort: n => (n.memory.used ?? n.memory.requested) / (n.memory.allocatable || 1),
    render: n => (
      <UsageBar
        part={n.memory.used ?? n.memory.requested}
        whole={n.memory.allocatable}
        label={t(n.memory.used == null ? 'infrastructure.nodes.memoryRequested' : 'infrastructure.nodes.memoryUsed', { used: gib(n.memory.used ?? n.memory.requested), total: gib(n.memory.allocatable) })}
        title={
          n.memory.used != null
            ? t('infrastructure.nodes.capacityTitleInUse', { capacity: gib(n.memory.capacity), requested: gib(n.memory.requested), used: gib(n.memory.used) })
            : t('infrastructure.nodes.capacityTitle', { capacity: gib(n.memory.capacity), requested: gib(n.memory.requested) })
        }
      />
    ),
  },
  { key: 'pods', label: t('infrastructure.nodes.pods'), num: true, sort: n => n.pods.running, render: n => `${n.pods.running} / ${n.pods.capacity || '—'}` },
  { key: 'age', label: t('infrastructure.nodes.joined'), sort: n => n.createdAt ?? '', render: n => <span className="text-foreground-muted">{ago(t, n.createdAt)}</span> },
]

/** The cluster's nodes across both clouds; the ones running Jeffi Stores say so. */
export default function NodesPanel({ cluster, flagship = null }: { cluster: ClusterState; flagship?: Flagship }) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  if (!cluster.connected) return <ClusterNotConnected reason={cluster.reason} kubeconfig={cluster.kubeconfig} />
  const ready = cluster.nodes.filter(n => n.ready).length
  return (
    <div className="space-y-4">
      <WidgetArea area="console.infrastructure.cluster" kind="blocks" cols={1}>
      <Card key="cluster" title={t('infrastructure.nodes.clusterName', { name: cluster.name })} hint={cluster.metrics ? undefined : t('infrastructure.nodes.noMetrics')}>
        <Fields cols={3}>
          <Field label={t('infrastructure.nodes.apiServer')} value={cluster.server} mono />
          <Field label={t('infrastructure.nodes.version')} value={cluster.version ?? '—'} />
          <Field label={t('infrastructure.nodes.readThrough')} value={cluster.mode === 'in-cluster' ? t('infrastructure.nodes.serviceAccount') : 'INFRA_KUBECONFIG'} />
          <Field label={t('infrastructure.nodes.nodesReady')} value={t('infrastructure.nodes.readyOf', { ready, total: cluster.nodes.length })} />
          <Field label={t('infrastructure.nodes.clouds')} value={[...new Set(cluster.nodes.map(n => cloudLabel(t, n.cloud)))].join(', ') || '—'} />
          <Field label={t('infrastructure.nodes.readAt')} value={f.date(cluster.at, { hour: 'numeric', minute: 'numeric', second: 'numeric' })} />
        </Fields>
      </Card>
      </WidgetArea>
      <Card title={t('infrastructure.nodes.title')} flush>
        <div className="px-2 pb-3 sm:px-3">
          <Table rows={cluster.nodes} cols={nodeCols(t, flagship)} rowKey={n => n.name} empty={t('infrastructure.nodes.empty')} noun={t('infrastructure.nodes.noun')} pageSize={25} />
        </div>
      </Card>
    </div>
  )
}
