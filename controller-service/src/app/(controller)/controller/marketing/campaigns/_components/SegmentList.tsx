'use client'

import Link from 'next/link'
import { Filter } from 'lucide-react'
import { EmptyState, ErrorState, Table, TableSkeleton, count, when, type Col } from '@/components/admin/kit'
import type { Segment } from '@controller/lib/ecom-campaigns/types'
import { API, HOME, useLoad, useT } from './shared'

type Row = Segment & { campaigns: number }

export default function SegmentList({ canWrite }: { canWrite: boolean }) {
  const t = useT()
  const { data, error, loading } = useLoad<{ segments: Row[] }>(`${API}/segments`)
  if (loading && !data) return <TableSkeleton rows={6} cols={5} />
  if (error) return <ErrorState body={error} />
  const rows = data?.segments ?? []
  if (!rows.length)
    return (
      <EmptyState
        icon={<Filter className="h-5 w-5" />}
        title={t('campaigns.segments.emptyTitle')}
        body={t('campaigns.segments.emptyBody')}
        action={canWrite ? { label: t('campaigns.segments.new'), href: `${HOME}/segments/new` } : undefined}
      />
    )
  const cols: Col<Row>[] = [
    { key: 'name', label: t('campaigns.segments.name'), render: r => <Link href={`${HOME}/segments/${r.id}`} className="font-medium text-foreground hover:text-accent-600">{r.name}</Link>, sort: r => r.name, wrap: true },
    { key: 'desc', label: t('campaigns.segments.description'), render: r => r.description || '-', wrap: true, hideUnder: 'lg' },
    { key: 'datasets', label: t('campaigns.segments.datasets'), render: r => (r.dataset_ids.length ? count(r.dataset_ids.length) : t('campaigns.segments.allDatasets')), hideUnder: 'sm' },
    { key: 'rules', label: t('campaigns.segments.conditions'), render: r => count(r.rules?.conditions?.length ?? 0), num: true },
    { key: 'campaigns', label: t('campaigns.segments.usedBy'), render: r => count(r.campaigns), num: true, hideUnder: 'md' },
    { key: 'updated', label: t('campaigns.segments.updated'), render: r => when(r.updated_at), sort: r => r.updated_at, hideUnder: 'md' },
  ]
  return <Table rows={rows} cols={cols} rowKey={r => r.id} noun={t('campaigns.segments.noun')} />
}
