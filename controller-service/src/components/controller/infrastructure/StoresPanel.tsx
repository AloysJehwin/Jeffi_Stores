'use client'

import Link from 'next/link'
import { Server, Store } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { Table, type Col } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { EmptyState } from '@/components/admin/kit/states'
import { badgeCls, type Tone } from '@/components/admin/kit/tones'
import type { StoreGroup, StorePlacement } from '@controller/lib/infrastructure/load'
import { CLOUD_LABEL, inrWhole } from './format'

const STATUS_TONE: Record<string, Tone> = { active: 'green', provisioning: 'blue', suspended: 'amber', awaiting_payment: 'muted' }
const DB_LABEL = { node: 'On its server', dedicated: 'Own RDS', shared: 'Shared host' } as const

const cols = (connected: boolean): Col<StorePlacement>[] => [
  {
    key: 'store',
    label: 'Store',
    sort: s => s.name.toLowerCase(),
    render: s => (
      <div className="min-w-0">
        <Link href={`/tenants/${s.id}`} className="font-medium text-accent-600 hover:underline">
          {s.name}
        </Link>
        <p className="text-[11px] text-foreground-muted">
          {s.slug}
          {s.plan ? ` · ${s.plan}` : ''}
        </p>
      </div>
    ),
  },
  { key: 'status', label: 'Status', sort: s => s.status, render: s => <span className={badgeCls(STATUS_TONE[s.status] ?? 'muted')}>{s.status.replace(/_/g, ' ')}</span> },
  { key: 'placement', label: 'Servers', sort: s => s.placement ?? '', render: s => (s.placement === 'pool' ? 'Shared pool' : s.placement === 'dedicated' ? 'Own servers' : '—') },
  {
    key: 'nodes',
    label: 'Nodes',
    render: s =>
      !connected ? (
        <span className="text-foreground-muted">—</span>
      ) : s.nodes?.length ? (
        <span className="font-mono text-xs">{s.nodes.join(', ')}</span>
      ) : (
        <span className="text-foreground-muted">No pods</span>
      ),
  },
  {
    key: 'pods',
    label: 'Pods ready',
    num: true,
    sort: s => s.pods?.ready ?? -1,
    render: s => (s.pods ? <span className={s.pods.total && s.pods.ready < s.pods.total ? 'text-amber-700 dark:text-amber-400' : ''}>{`${s.pods.ready}/${s.pods.total}`}</span> : '—'),
  },
  { key: 'db', label: 'Database', sort: s => s.database ?? '', render: s => (s.database ? DB_LABEL[s.database] : '—') },
  { key: 'bucket', label: 'Bucket', render: s => (s.bucket ? <span className="font-mono text-xs">{s.bucket}</span> : '—') },
  { key: 'mtd', label: 'AWS this month', num: true, sort: s => s.awsMtd ?? -1, render: s => inrWhole(s.awsMtd) },
  {
    key: 'open',
    label: '',
    render: s => (
      <div className="flex justify-end">
        <IconButton icon={Server} label="Instance" size="sm" variant="accent" href={`/instances/${s.id}`} />
      </div>
    ),
  },
]

/** Which store runs where: tenant_infra by cloud, region and cluster. What each store runs in detail is on Instances. */
export default function StoresPanel({ groups, connected }: { groups: StoreGroup[]; connected: boolean }) {
  if (!groups.length) return <EmptyState icon={<Store className="h-5 w-5" />} title="No stores have infrastructure yet" body="A store appears here once provisioning writes its tenant_infra row." />
  return (
    <div className="space-y-4">
      <p className="text-sm text-foreground-muted">
        Servers, pods and costs per store are on{' '}
        <Link href="/instances" className="text-accent-600 hover:underline">
          Instances
        </Link>
        .
      </p>
      {groups.map(g => (
        <Card
          key={g.key}
          title={`${CLOUD_LABEL[g.cloud] ?? g.cloud}${g.region && g.cloud !== 'local' ? ` · ${g.region}` : ''}`}
          hint={`Cluster ${g.cluster} · ${g.stores.length} store${g.stores.length === 1 ? '' : 's'}`}
          flush
        >
          <div className="px-2 pb-3 sm:px-3">
            <Table rows={g.stores} cols={cols(connected)} rowKey={s => s.id} noun="stores" pageSize={25} />
          </div>
        </Card>
      ))}
    </div>
  )
}
