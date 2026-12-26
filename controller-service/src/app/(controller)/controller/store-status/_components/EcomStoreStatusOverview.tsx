'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters, type Formatters } from '@jeffi/i18n'
import { Activity } from 'lucide-react'
import { AttentionList } from '@/components/admin/overview/kit'
import {
  Kpi,
  Section,
  Table,
  Badge,
  btnGhost,
  count,
  type Col,
  type Tone,
} from '@/components/admin/channels/ui'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { EcomStoreStatusOverview as Data } from '@controller/lib/overviews/ecom-store-status'
import { ECOM_STORE_STATUS_INSIGHTS } from '../../_components/ecom-insights'
import { OverviewShell, dateIn, label, useEcomOverview } from '../../_components/overview-shell'
import { StoreStatusOverviewLoading } from '../../_components/skeletons'
import { attentionItems, whenIn } from '../../_components/console-text'
import type { Translate } from '@controller/components/controller/infrastructure/format'
import { FlagshipBadge } from '@controller/components/admin/ecom/cells'
import Ltr from '@/components/ui/Ltr'

const HEALTH_TONE: Record<string, Tone> = {
  up: 'green',
  degraded: 'amber',
  down: 'red',
  suspended: 'red',
  setting_up: 'blue',
}
const PROBE_TONE: Record<string, Tone> = { up: 'green', slow: 'amber', down: 'red' }
const HEALTH_KEY: Record<string, string> = { up: 'up', degraded: 'degraded', down: 'down', suspended: 'suspended', setting_up: 'settingUp' }
// i18n-keys: controller.console.storeStatus.health.*
// i18n-keys: controller.console.storeStatus.kind.*
// i18n-keys: controller.console.storeStatus.probe.*
// i18n-keys: controller.console.storeStatus.domains.*
const healthText = (t: Translate, h: string) => (HEALTH_KEY[h] ? t(`storeStatus.health.${HEALTH_KEY[h]}`) : label(h))

type Incident = Data['incidents'][number]
const incidentCols = (t: Translate, f: Formatters): Col<Incident>[] => [
  { key: 'at', label: t('storeStatus.columns.when'), render: r => whenIn(f, r.at), sort: r => r.at },
  {
    key: 'name',
    label: t('storeStatus.columns.store'),
    render: r => (
      <Link
        href={`/store-status/${r.id}`}
        className="font-medium text-foreground hover:text-accent-600 max-md:relative max-md:hit-44"
      >
        {r.name}
      </Link>
    ),
  },
  {
    key: 'kind',
    label: t('storeStatus.columns.what'),
    render: r => <Badge tone={r.kind === 'suspended' ? 'red' : 'amber'}>{t.has(`storeStatus.kind.${r.kind}`) ? t(`storeStatus.kind.${r.kind}`) : r.kind}</Badge>,
  },
  {
    key: 'detail',
    label: t('storeStatus.columns.detail'),
    render: r => {
      const text = [r.detail && label(r.detail), r.message].filter(Boolean).join(': ')
      return (
        <span className="min-w-[12rem] text-xs text-foreground-muted line-clamp-2 [overflow-wrap:anywhere]" title={text || undefined}>
          {text || '-'}
        </span>
      )
    },
  },
]

type Store = Data['not_up'][number]
const storeCols = (t: Translate): Col<Store>[] => [
  {
    key: 'name',
    label: t('storeStatus.columns.store'),
    render: r => (
      <span className="inline-flex items-center gap-1.5">
        <Link
          href={`/store-status/${r.id}`}
          className="font-medium text-foreground hover:text-accent-600 max-md:relative max-md:hit-44"
        >
          {r.name}
        </Link>
        {r.flagship && <FlagshipBadge />}
      </span>
    ),
  },
  { key: 'host', label: t('storeStatus.columns.host'), render: r => <span className="text-xs text-foreground-muted"><Ltr>{r.slug}</Ltr></span> },
  { key: 'plan', label: t('storeStatus.columns.plan'), render: r => <span className="capitalize">{r.plan || '-'}</span> },
  { key: 'health', label: t('storeStatus.columns.state'), render: r => <Badge tone={HEALTH_TONE[r.health]}>{healthText(t, r.health)}</Badge> },
]

type Probe = NonNullable<Data['probe']>['results'][number]
const probeCols = (t: Translate): Col<Probe>[] => [
  {
    key: 'name',
    label: t('storeStatus.columns.store'),
    render: r => (
      <span className="inline-flex items-center gap-1.5">
        <Link
          href={`/store-status/${r.id}`}
          className="font-medium text-foreground hover:text-accent-600 max-md:relative max-md:hit-44"
        >
          {r.name}
        </Link>
        {r.flagship && <FlagshipBadge />}
      </span>
    ),
  },
  { key: 'state', label: t('storeStatus.columns.state'), render: r => <Badge tone={PROBE_TONE[r.state]}>{t.has(`storeStatus.probe.${r.state}`) ? t(`storeStatus.probe.${r.state}`) : r.state}</Badge> },
  { key: 'status', label: t('storeStatus.columns.http'), num: true, render: r => (r.status ? String(r.status) : t('storeStatus.noAnswer')) },
  { key: 'ms', label: t('storeStatus.columns.time'), num: true, render: r => t('storeStatus.ms', { ms: count(r.ms) }), sort: r => r.ms },
]

export default function EcomStoreStatusOverview() {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const fmt = createFormatters(locale)
  const [probe, setProbe] = useState(false)
  const o = useEcomOverview<Data>('/api/admin/ecom/store-status/overview', probe ? '&probe=1' : '')
  return (
    <OverviewShell {...o} skeleton={<StoreStatusOverviewLoading />} insights={ECOM_STORE_STATUS_INSIGHTS}>
      {d => (
        <>
          <WidgetArea area="console.store_status.overview.kpis">
            <Kpi key="up" label={t('storeStatus.health.up')} value={count(d.health.up)} sub={t('storeStatus.liveStores', { count: count(d.live) })} highlight />
            <Kpi key="degraded" label={t('storeStatus.health.degraded')} value={count(d.health.degraded)} sub={t('storeStatus.degradedSub')} />
            <Kpi key="down" label={t('storeStatus.health.down')} value={count(d.health.down)} sub={t('storeStatus.downSub')} />
            <Kpi key="suspended" label={t('storeStatus.health.suspended')} value={count(d.health.suspended)} />
            <Kpi key="setting_up" label={t('storeStatus.health.settingUp')} value={count(d.health.setting_up)} />
            <Kpi
              key="incidents"
              label={t('storeStatus.incidents')}
              value={count(d.current.incidents)}
              delta={d.deltas.incidents}
              invert
              sub={t('storeStatus.incidentsSub', { releases: count(d.current.release_failures), provisioning: count(d.current.provisioning_errors) })}
            />
          </WidgetArea>

          <WidgetArea area="console.store_status.overview.live" kind="blocks" cols={1} outside className="space-y-4">
          <AttentionList key="attention" items={attentionItems(t, d.attention)} title={t('overview.needsAttention')} empty={t('overview.nothingNeedsAttention')} />

          <Section
            key="live_check"
            title={t('storeStatus.liveCheck')}
            action={
              <button
                type="button"
                className={btnGhost}
                onClick={() => (probe ? o.reload() : setProbe(true))}
                disabled={o.loading}
              >
                <Activity className="w-4 h-4" />
                {d.probe ? t('storeStatus.checkAgain') : t('storeStatus.checkNow')}
              </button>
            }
          >
            {d.probe ? (
              <>
                <p className="text-sm text-foreground-muted mb-3">
                  {t('storeStatus.probeSummary', { up: count(d.probe.up), slow: count(d.probe.slow), down: count(d.probe.down), when: whenIn(fmt, d.probe.checked_at) })}
                </p>
                <Table rows={d.probe.results} cols={probeCols(t)} rowKey={r => r.id} empty={t('storeStatus.noLiveStores')} />
              </>
            ) : (
              <p className="text-sm text-foreground-muted">
                {t('storeStatus.uptimeNote')}
              </p>
            )}
          </Section>
          </WidgetArea>

          <WidgetArea area="console.store_status.overview.split" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Section key="not_up" title={t('storeStatus.notUp')}>
              <Table rows={d.not_up} cols={storeCols(t)} rowKey={r => r.id} empty={t('storeStatus.allUp')} />
            </Section>
            <Section key="domains_certs" title={t('storeStatus.domainsAndCerts')}>
              <ul className="text-sm space-y-2">
                {(['verified', 'pending', 'verifying', 'failed'] as const).map(s => (
                  <li key={s} className="flex justify-between gap-3">
                    <span className="text-foreground-secondary">{t(`storeStatus.domains.${s}`)}</span>
                    <span className="tabular-nums text-foreground">{count(d.domains[s] ?? 0)}</span>
                  </li>
                ))}
                <li className="flex justify-between gap-3 border-t border-border-default pt-2">
                  <span className="text-foreground-secondary">{t('storeStatus.adminCerts')}</span>
                  <span className="tabular-nums text-foreground">{count(d.certs.admin_certs)}</span>
                </li>
                <li className="flex justify-between gap-3">
                  <span className="text-foreground-secondary">{t('storeStatus.adminCertsExpiring')}</span>
                  <span className="tabular-nums text-foreground">{count(d.certs.admin_certs_expiring_30d)}</span>
                </li>
                <li className="flex justify-between gap-3">
                  <span className="text-foreground-secondary">{t('storeStatus.casExpiring')}</span>
                  <span className="tabular-nums text-foreground">{count(d.certs.ca_expiring_30d)}</span>
                </li>
                <li className="flex justify-between gap-3">
                  <span className="text-foreground-secondary">{t('storeStatus.nextCaExpiry')}</span>
                  <span className="tabular-nums text-foreground">{dateIn(d.certs.next_ca_expiry, locale)}</span>
                </li>
              </ul>
            </Section>
          </WidgetArea>

          <WidgetArea area="console.store_status.overview.incidents" kind="blocks" cols={1}>
          <Section key="incidents" title={t('storeStatus.incidentsInPeriod')}>
            <Table
              rows={d.incidents}
              cols={incidentCols(t, fmt)}
              rowKey={r => `${r.kind}-${r.id}-${r.at}`}
              empty={t('storeStatus.noIncidents')}
            />
          </Section>
          </WidgetArea>
        </>
      )}
    </OverviewShell>
  )
}
