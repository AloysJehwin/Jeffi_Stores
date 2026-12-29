'use client'

import Link from 'next/link'
import { Megaphone } from 'lucide-react'
import { CardTable, EmptyState, ErrorState, StatusBadge, TableSkeleton, count, when, type Col } from '@/components/admin/kit'
import type { CampaignRow } from '@controller/lib/ecom-campaigns/campaigns'
import type { Brought } from '@controller/lib/ecom-campaigns/outcomes'
import AutomaticList from './AutomaticList'
import { BroughtCell, BroughtFigures, total } from './Brought'
import { API, HOME, campaignStatusMap, rate, useLoad, useT } from './shared'

interface Loaded {
  campaigns: CampaignRow[]
  brought: Brought | null
}

export default function CampaignList({ canWrite }: { canWrite: boolean }) {
  const list = useLoad<Loaded>(API)
  return (
    <div className="space-y-4">
      {list.data?.campaigns.some(c => c.sent > 0) && <BroughtFigures brought={list.data.brought} coupon={list.data.campaigns.some(c => c.steps.some(s => s.coupon))} />}
      <AutomaticList />
      <Campaigns canWrite={canWrite} {...list} />
    </div>
  )
}

function Campaigns({ canWrite, data, error, loading }: { canWrite: boolean; data: Loaded | null; error: string | null; loading: boolean }) {
  const t = useT()
  if (loading && !data) return <TableSkeleton rows={6} cols={6} />
  if (error) return <ErrorState body={error} />
  // The scenarios have their own tab.
  const rows = (data?.campaigns ?? []).filter(c => !c.scenario)
  if (!rows.length)
    return (
      <EmptyState
        icon={<Megaphone className="h-5 w-5" />}
        title={t('campaigns.list.emptyTitle')}
        body={t('campaigns.list.emptyBody')}
        action={canWrite ? { label: t('campaigns.list.new'), href: `${HOME}/new` } : undefined}
      />
    )
  const map = campaignStatusMap(t)
  const cols: Col<CampaignRow>[] = [
    { key: 'name', label: t('campaigns.list.name'), render: r => <Link href={`${HOME}/${r.id}`} className="font-medium text-foreground hover:text-accent-600">{r.name}</Link>, sort: r => r.name, wrap: true },
    { key: 'kind', label: t('campaigns.list.kind'), render: r => t(`campaigns.kinds.${r.kind}`), hideUnder: 'md' },
    { key: 'status', label: t('campaigns.list.status'), render: r => <StatusBadge status={r.status} map={map} title={r.last_error} /> },
    { key: 'segment', label: t('campaigns.list.segment'), render: r => r.segment_name ?? '-', hideUnder: 'lg' },
    { key: 'sent', label: t('campaigns.list.sent'), render: r => count(r.sent), sort: r => r.sent, num: true },
    { key: 'opened', label: t('campaigns.list.openRate'), render: r => rate(r.opened, r.sent), num: true, hideUnder: 'sm' },
    { key: 'clicked', label: t('campaigns.list.clickRate'), render: r => rate(r.clicked, r.sent), num: true, hideUnder: 'sm' },
    { key: 'signed_up', label: t('campaigns.brought.signed_up'), render: r => <BroughtCell s={r.brought?.signed_up} t={t} />, sort: r => total(r.brought?.signed_up) ?? 0, num: true, hideUnder: 'md' },
    { key: 'paid', label: t('campaigns.brought.paid'), render: r => <BroughtCell s={r.brought?.paid} t={t} />, sort: r => total(r.brought?.paid) ?? 0, num: true, hideUnder: 'md' },
    { key: 'start', label: t('campaigns.list.start'), render: r => when(r.start_at), sort: r => r.start_at ?? '', hideUnder: 'md' },
  ]
  return <CardTable rows={rows} cols={cols} rowKey={r => r.id} noun={t('campaigns.list.noun')} />
}
