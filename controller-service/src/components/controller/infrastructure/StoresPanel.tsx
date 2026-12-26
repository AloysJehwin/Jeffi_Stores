'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Server, Store } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { Table, type Col } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { EmptyState } from '@/components/admin/kit/states'
import { badgeCls, type Tone } from '@/components/admin/kit/tones'
import type { StoreGroup, StorePlacement } from '@controller/lib/infrastructure/load'
import { FlagshipBadge } from '@controller/components/admin/ecom/cells'
import { cloudLabel, inrWhole, type Translate } from './format'

const STATUS_TONE: Record<string, Tone> = { active: 'green', provisioning: 'blue', suspended: 'amber', awaiting_payment: 'muted' }

// i18n-keys: controller.console.infrastructure.database.*
// i18n-keys: controller.console.infrastructure.storeStatus.*
function statusLabel(t: Translate, status: string): string {
  const key = `infrastructure.storeStatus.${status.replace(/_(\w)/g, (_, c: string) => c.toUpperCase())}`
  return t.has(key) ? t(key) : status.replace(/_/g, ' ')
}

const cols = (t: Translate, connected: boolean): Col<StorePlacement>[] => [
  {
    key: 'store',
    label: t('infrastructure.stores.store'),
    sort: s => s.name.toLowerCase(),
    render: s => (
      <div className="min-w-0">
        <span className="flex min-w-0 items-center gap-1.5">
          <Link href={`/tenants/${s.id}`} className="truncate font-medium text-accent-600 hover:underline max-md:-my-3 max-md:py-3">
            {s.name}
          </Link>
          {s.flagship && <FlagshipBadge />}
        </span>
        <p className="text-[11px] text-foreground-muted">
          {s.slug}
          {s.plan ? ` · ${s.plan}` : ''}
        </p>
      </div>
    ),
  },
  { key: 'status', label: t('infrastructure.stores.status'), sort: s => s.status, render: s => <span className={badgeCls(STATUS_TONE[s.status] ?? 'muted')}>{statusLabel(t, s.status)}</span> },
  { key: 'placement', label: t('infrastructure.stores.servers'), sort: s => s.placement ?? '', render: s => (s.placement === 'pool' ? t('infrastructure.stores.sharedPool') : s.placement === 'dedicated' ? t('infrastructure.stores.ownServers') : s.placement === 'platform' ? t('tenants.cells.platformCore') : '—') },
  {
    key: 'nodes',
    label: t('infrastructure.stores.nodes'),
    wrap: true,
    render: s =>
      !connected ? (
        <span className="text-foreground-muted">—</span>
      ) : s.nodes?.length ? (
        <span className="font-mono text-xs [overflow-wrap:anywhere]">{s.nodes.join(', ')}</span>
      ) : (
        <span className="text-foreground-muted">{t('infrastructure.stores.noPods')}</span>
      ),
  },
  {
    key: 'pods',
    label: t('infrastructure.stores.podsReady'),
    num: true,
    sort: s => s.pods?.ready ?? -1,
    render: s => (s.pods ? <span className={s.pods.total && s.pods.ready < s.pods.total ? 'text-amber-700 dark:text-amber-400' : ''}>{`${s.pods.ready}/${s.pods.total}`}</span> : '—'),
  },
  { key: 'db', label: t('infrastructure.stores.database'), sort: s => s.database ?? '', render: s => (s.database ? t(`infrastructure.database.${s.database}`) : '—') },
  { key: 'bucket', label: t('infrastructure.stores.bucket'), render: s => (s.bucket ? <span className="font-mono text-xs">{s.bucket}</span> : '—') },
  { key: 'mtd', label: t('infrastructure.stores.awsThisMonth'), num: true, sort: s => s.awsMtd ?? -1, render: s => inrWhole(s.awsMtd) },
  {
    key: 'open',
    label: '',
    render: s => (
      <div className="flex justify-end">
        <IconButton icon={Server} label={t('infrastructure.stores.instance')} size="sm" variant="accent" href={`/instances/${s.id}`} />
      </div>
    ),
  },
]

/** Which store runs where (Jeffi Stores included): by cloud, region and cluster. What each store runs in detail is on Instances. */
export default function StoresPanel({ groups, connected }: { groups: StoreGroup[]; connected: boolean }) {
  const t = useTranslations('controller.console')
  if (!groups.length) return <EmptyState icon={<Store className="h-5 w-5" />} title={t('infrastructure.stores.emptyTitle')} body={t('infrastructure.stores.emptyBody')} />
  return (
    <div className="space-y-4">
      <p className="text-sm text-foreground-muted">
        {t.rich('infrastructure.stores.intro', {
          link: chunks => (
            <Link href="/instances" className="text-accent-600 hover:underline">
              {chunks}
            </Link>
          ),
        })}
      </p>
      {groups.map(g => (
        <Card
          key={g.key}
          title={`${cloudLabel(t, g.cloud)}${g.region && g.cloud !== 'local' ? ` · ${g.region}` : ''}`}
          hint={t('infrastructure.stores.groupHint', { cluster: g.cluster === 'local database' ? t('infrastructure.stores.localDatabase') : g.cluster, count: g.stores.length })}
          flush
        >
          <div className="px-2 pb-3 sm:px-3">
            <Table rows={g.stores} cols={cols(t, connected)} rowKey={s => s.id} noun={t('infrastructure.stores.noun')} pageSize={25} />
          </div>
        </Card>
      ))}
    </div>
  )
}
