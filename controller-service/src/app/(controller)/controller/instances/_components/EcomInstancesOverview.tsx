'use client'

import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { codeLabel } from '@/lib/i18n/code-label'
import { createFormatters, type Formatters } from '@jeffi/i18n'
import { AttentionList } from '@/components/admin/overview/kit'
import { Kpi, KpiGrid, Section, Table, Badge, count, pct, type Col } from '@/components/admin/channels/ui'
import { RankedBars } from '@/components/admin/dashboard/Charts'
import type { EcomInstancesOverview as Data } from '@controller/lib/overviews/ecom-instances'
import { ECOM_INSTANCES_INSIGHTS } from '../../_components/ecom-insights'
import { OverviewShell, Grid2, bytes, useEcomOverview } from '../../_components/overview-shell'
import { InstancesOverviewLoading } from '../../_components/skeletons'
import { attentionItems, whenIn } from '../../_components/console-text'
import type { Translate } from '@controller/components/controller/infrastructure/format'

type Job = Data['open_jobs'][number]
// i18n-keys: controller.console.instances.jobStatus.*
const jobCols = (t: Translate, f: Formatters): Col<Job>[] => [
  {
    key: 'name',
    label: t('instances.columns.store'),
    render: r => (
      <Link
        href={`/tenants/${r.id}?tab=provisioning`}
        className="font-medium text-foreground hover:text-accent-600"
      >
        {r.name}
      </Link>
    ),
  },
  { key: 'step', label: t('instances.columns.step'), render: r => codeLabel(t, 'provisioningSteps', r.step) },
  {
    key: 'status',
    label: t('instances.columns.job'),
    render: r => <Badge tone={r.status === 'failed' ? 'red' : 'amber'}>{t.has(`instances.jobStatus.${r.status}`) ? t(`instances.jobStatus.${r.status}`) : r.status}</Badge>,
  },
  { key: 'attempts', label: t('instances.columns.attempts'), num: true, render: r => count(r.attempts) },
  {
    key: 'error',
    label: t('instances.columns.lastError'),
    render: r => <span className="min-w-[12rem] text-xs text-foreground-muted line-clamp-2 [overflow-wrap:anywhere]" title={r.last_error || undefined}>{r.last_error || '-'}</span>,
  },
  { key: 'updated', label: t('instances.columns.updated'), render: r => whenIn(f, r.updated_at), sort: r => r.updated_at },
]

type Use = Data['storage']['top'][number]
const storageCols = (t: Translate): Col<Use>[] => [
  {
    key: 'name',
    label: t('instances.columns.store'),
    render: r => (
      <Link href={`/instances/${r.id}`} className="font-medium text-foreground hover:text-accent-600">
        {r.name}
      </Link>
    ),
  },
  { key: 'plan', label: t('instances.columns.plan'), render: r => <span className="capitalize">{r.plan || '-'}</span> },
  { key: 'files', label: t('instances.columns.files'), num: true, render: r => count(r.files) },
  { key: 'used', label: t('instances.columns.used'), num: true, render: r => bytes(r.used_bytes), sort: r => r.used_bytes },
  { key: 'quota', label: t('instances.columns.quota'), num: true, render: r => bytes(r.quota_bytes) },
  {
    key: 'share',
    label: t('instances.columns.usedPercent'),
    num: true,
    render: r => <Badge tone={(r.share ?? 0) >= 0.8 ? 'red' : 'muted'}>{pct(r.share)}</Badge>,
    sort: r => r.share ?? 0,
  },
]

export default function EcomInstancesOverview() {
  const t = useTranslations('controller.console')
  const fmt = createFormatters(useLocale())
  const o = useEcomOverview<Data>('/api/admin/ecom/instances/overview')
  return (
    <OverviewShell {...o} skeleton={<InstancesOverviewLoading />} insights={ECOM_INSTANCES_INSIGHTS}>
      {d => (
        <>
          <KpiGrid>
            <Kpi
              label={t('instances.kpi.provisioned')}
              value={`${count(d.snapshot.provisioned)} / ${count(d.snapshot.stores)}`}
              sub={t('instances.sub.ownDatabase')}
              highlight
            />
            <Kpi label={t('instances.kpi.running')} value={count(d.snapshot.running)} sub={t('instances.sub.stopped', { count: count(d.snapshot.stopped) })} />
            <Kpi
              label={t('instances.kpi.pooledDedicated')}
              value={`${count(d.snapshot.pooled)} / ${count(d.snapshot.dedicated)}`}
              sub={t('instances.sub.compute')}
            />
            <Kpi
              label={t('instances.kpi.provisioningRuns')}
              value={count(d.current.started)}
              delta={d.deltas.started}
              sub={t('instances.sub.done', { count: count(d.current.done) })}
            />
            <Kpi
              label={t('instances.kpi.failedRuns')}
              value={count(d.current.failed)}
              delta={d.deltas.failed}
              invert
              sub={d.current.success_rate == null ? undefined : t('instances.sub.success', { rate: pct(d.current.success_rate) })}
            />
            <Kpi
              label={t('instances.kpi.timeToProvision')}
              value={d.current.avg_minutes == null ? '-' : t('instances.minutes', { n: d.current.avg_minutes.toFixed(1) })}
              delta={d.deltas.avg_minutes}
              invert
            />
            <Kpi
              label={t('instances.kpi.openJobs')}
              value={count(d.snapshot.open_jobs)}
              sub={t('instances.sub.stuck', { count: count(d.snapshot.stuck_jobs) })}
            />
            <Kpi
              label={t('instances.kpi.releaseDrift')}
              value={count(d.releases.behind)}
              sub={d.releases.head ? t('instances.sub.behind', { sha: d.releases.head.slice(0, 7) }) : t('instances.sub.noReleases')}
            />
            <Kpi
              label={t('instances.kpi.releaseFailures')}
              value={count(d.current.migration_failures)}
              invert
              sub={t('instances.sub.runs', { count: count(d.releases.runs) })}
            />
            <Kpi
              label={t('instances.kpi.storageUsed')}
              value={bytes(d.storage.used_bytes)}
              sub={t('instances.sub.ofQuota', { share: pct(d.storage.share), quota: bytes(d.storage.quota_bytes) })}
            />
            <Kpi label={t('instances.kpi.nearQuota')} value={count(d.storage.near_quota)} sub={t('instances.sub.nearQuota')} />
            <Kpi label={t('instances.kpi.liveWithoutDb')} value={count(d.snapshot.live_without_db)} sub={t('instances.sub.noRds')} />
          </KpiGrid>

          <AttentionList items={attentionItems(t, d.attention)} title={t('overview.needsAttention')} empty={t('overview.nothingNeedsAttention')} />

          <Section title={t('instances.unfinishedJobs')}>
            <Table rows={d.open_jobs} cols={jobCols(t, fmt)} rowKey={r => r.id} empty={t('instances.allJobsDone')} />
          </Section>

          <Grid2>
            <Section title={t('instances.failingSteps')}>
              <RankedBars
                items={d.step_errors.map(s => ({ name: codeLabel(t, 'provisioningSteps', s.step), value: s.errors }))}
                unit={t('instances.errorsUnit')}
                barClass="bg-red-500"
              />
            </Section>
            <Section title={t('instances.byRegion')}>
              <RankedBars items={d.regions.map(r => ({ name: r.region === 'none' ? t('instances.noRegion') : r.region, value: r.stores }))} unit={t('instances.storesUnit')} />
            </Section>
          </Grid2>

          <Section title={t('instances.storageVsQuota')}>
            <Table rows={d.storage.top} cols={storageCols(t)} rowKey={r => r.id} empty={t('instances.noStorage')} />
          </Section>
        </>
      )}
    </OverviewShell>
  )
}
