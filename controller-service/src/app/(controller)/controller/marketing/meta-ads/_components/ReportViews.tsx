'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ExternalLink } from 'lucide-react'
import { Badge, Empty, Kpi, Section, Table, api, type Col, type Tone } from '@/components/admin/kit/core'
import { FormButton, NumberInput } from '@/components/admin/kit/form'
import { TrendChart, type SeriesDef } from '@/components/admin/kit/charts'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useConfirm } from '@/contexts/ConfirmContext'
import { change, count, humanize, money, pct } from '@/lib/google-ads/format'
import type { EcomMetaAdRow, EcomMetaCampaignRow, EcomMetaOverview } from '@controller/lib/marketing/meta-ads/report'
import type { EcomMetaChangeRow } from '@controller/lib/marketing/meta-ads/change-log'
import { API } from './ConnectionPanel'

const STATUS_TONE: Record<string, Tone> = { ACTIVE: 'green', PAUSED: 'amber', ARCHIVED: 'muted', DELETED: 'muted' }
const DAY = 86_400_000

export function OverviewView({ data, currency }: { data: EcomMetaOverview; currency: string }) {
  const t = useTranslations('controller.marketing')
  const k = data.kpis
  const p = data.previousKpis
  const series: SeriesDef[] = [
    { key: 'spend', label: t('metaAds.kpi.spend'), color: 'rgb(239 68 68)', kind: 'line', axis: 'money', on: true },
    { key: 'linkClicks', label: t('metaAds.kpi.linkClicks'), color: 'rgb(59 130 246)', kind: 'bar', axis: 'count', on: true },
    { key: 'impressions', label: t('metaAds.kpi.impressions'), color: 'rgb(168 85 247)', kind: 'line', axis: 'count', on: false },
  ]
  return (
    <div className="space-y-4">
      <WidgetArea area="console.marketing.meta_ads.overview.kpis">
        <Kpi key="spend" label={t('metaAds.kpi.spend')} value={money(k.spend, currency)} delta={change(k.spend, p.spend)} invert />
        <Kpi key="reach" label={t('metaAds.kpi.reach')} value={count(k.reach)} delta={change(k.reach, p.reach)} sub={`${t('metaAds.kpi.impressions')} ${count(k.impressions)}`} />
        <Kpi key="link_clicks" label={t('metaAds.kpi.linkClicks')} value={count(k.linkClicks)} delta={change(k.linkClicks, p.linkClicks)} sub={`${t('metaAds.kpi.ctr')} ${pct(k.ctr)}`} highlight />
        <Kpi key="cpc" label={t('metaAds.kpi.cpc')} value={money(k.cpc, currency, 2)} delta={change(k.cpc, p.cpc)} invert />
        <Kpi key="engagements" label={t('metaAds.kpi.engagements')} value={count(k.engagements)} delta={change(k.engagements, p.engagements)} sub={`${t('metaAds.kpi.cpm')} ${money(k.cpm, currency, 2)}`} />
      </WidgetArea>
      <WidgetArea area="console.marketing.meta_ads.overview.trend" kind="blocks" cols={1}>
        <Section key="trend" title={t('metaAds.overview.trend')}>
          {k.impressions || k.spend ? (
            <TrendChart points={data.trend.map(d => ({ ...d, label: d.date, cpc: d.cpc ?? 0, cpm: d.cpm ?? 0 }))} series={series} ariaLabel={t('metaAds.overview.trendAria')} />
          ) : (
            <Empty msg={t('metaAds.overview.noData')} />
          )}
        </Section>
      </WidgetArea>
    </div>
  )
}

/** Days a campaign with an end time still runs, for the launch confirmation. */
export const daysLeft = (stopTime: string | null, now = Date.now()) => (stopTime ? Math.max(1, Math.ceil((Date.parse(stopTime) - now) / DAY)) : null)

/** Campaign list with pause, launch or resume, budget and archive. Launch and resume confirm daily budget x days first. */
export function CampaignsView({ rows, currency, canWrite, onChanged }: { rows: EcomMetaCampaignRow[]; currency: string; canWrite: boolean; onChanged: (message: string) => void }) {
  const t = useTranslations('controller.marketing')
  const confirm = useConfirm()
  const [editing, setEditing] = useState<string | null>(null)
  const [budget, setBudget] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const act = async (id: string, json: Record<string, unknown>) => {
    setBusy(true)
    setError(null)
    const r = await api<{ validated?: boolean }>(`${API}/campaigns/${id}`, { method: 'PATCH', json })
    setBusy(false)
    if (!r.ok) return setError(r.data.error ?? null)
    setEditing(null)
    onChanged(r.data.validated ? t('metaAds.campaigns.validatedOnly') : t('metaAds.campaigns.done'))
  }
  const launch = async (c: EcomMetaCampaignRow) => {
    if (c.dailyBudget == null) return setError(t('metaAds.campaigns.noBudget'))
    const days = daysLeft(c.stopTime)
    const ok = await confirm({
      title: t(c.spend ? 'metaAds.campaigns.resume' : 'metaAds.campaigns.launch'),
      message: days
        ? t('metaAds.campaigns.confirmDays', { name: c.name, budget: money(c.dailyBudget, currency), days, total: money(c.dailyBudget * days, currency) })
        : t('metaAds.campaigns.confirmOpen', { name: c.name, budget: money(c.dailyBudget, currency) }),
      confirmLabel: t(c.spend ? 'metaAds.campaigns.resume' : 'metaAds.campaigns.launch'),
    })
    if (ok) await act(c.campaignId, { action: c.spend ? 'resume' : 'launch', confirmBudget: c.dailyBudget })
  }
  const archive = async (c: EcomMetaCampaignRow) => {
    const ok = await confirm({ title: t('metaAds.campaigns.archive'), message: t('metaAds.campaigns.confirmArchive', { name: c.name }), confirmLabel: t('metaAds.campaigns.archive'), variant: 'danger' })
    if (ok) await act(c.campaignId, { action: 'archive' })
  }
  const target = editing ? rows.find(r => r.campaignId === editing) : null
  const cols: Col<EcomMetaCampaignRow>[] = [
    { key: 'name', label: t('metaAds.campaigns.cols.name'), render: r => r.name, sort: r => r.name, wrap: true },
    { key: 'status', label: t('metaAds.campaigns.cols.status'), render: r => <Badge tone={STATUS_TONE[r.status] ?? 'muted'}>{humanize(r.status)}</Badge> },
    { key: 'fromPost', label: t('metaAds.campaigns.cols.fromPost'), render: r => <FromPost row={r} />, hideUnder: 'md' },
    { key: 'objective', label: t('metaAds.campaigns.cols.objective'), render: r => humanize((r.objective ?? '').replace('OUTCOME_', '')), hideUnder: 'md' },
    { key: 'budget', label: t('metaAds.campaigns.cols.budget'), render: r => money(r.dailyBudget, currency), sort: r => r.dailyBudget ?? 0, num: true },
    { key: 'spend', label: t('metaAds.campaigns.cols.spend'), render: r => money(r.spend, currency), sort: r => r.spend, num: true },
    { key: 'clicks', label: t('metaAds.campaigns.cols.linkClicks'), render: r => count(r.linkClicks), sort: r => r.linkClicks, num: true, hideUnder: 'sm' },
    { key: 'engagements', label: t('metaAds.campaigns.cols.engagements'), render: r => count(r.engagements), sort: r => r.engagements, num: true, hideUnder: 'md' },
  ]
  if (canWrite) {
    cols.push({
      key: 'actions',
      label: t('metaAds.campaigns.cols.actions'),
      render: r => (
        <span className="flex flex-wrap gap-x-3 gap-y-0">
          {r.status === 'ACTIVE' ? (
            <button type="button" className="text-xs text-accent-700 hover:underline max-md:min-h-11" disabled={busy} onClick={() => act(r.campaignId, { action: 'pause' })}>
              {t('metaAds.campaigns.pause')}
            </button>
          ) : (
            <button type="button" className="text-xs text-accent-700 hover:underline max-md:min-h-11" disabled={busy} onClick={() => launch(r)}>
              {t(r.spend ? 'metaAds.campaigns.resume' : 'metaAds.campaigns.launch')}
            </button>
          )}
          <button
            type="button"
            className="text-xs text-accent-700 hover:underline max-md:min-h-11"
            onClick={() => {
              setBudget(r.dailyBudget == null ? '' : String(r.dailyBudget))
              setEditing(r.campaignId)
            }}
          >
            {t('metaAds.campaigns.budget')}
          </button>
          <button type="button" className="text-xs text-red-600 hover:underline max-md:min-h-11" disabled={busy} onClick={() => archive(r)}>
            {t('metaAds.campaigns.archive')}
          </button>
        </span>
      ),
    })
  }
  return (
    <div className="space-y-3">
      {target && (
        <div className="rounded-lg border border-border-default p-3 space-y-2">
          <p className="text-sm font-medium text-foreground">{target.name}</p>
          {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <NumberInput className="w-32" aria-label={t('metaAds.campaigns.cols.budget')} value={budget} onChange={e => setBudget(e.target.value)} />
            <FormButton type="button" pending={busy} disabled={!(Number(budget) > 0)} onClick={() => act(target.campaignId, { action: 'budget', dailyBudget: Number(budget) })}>
              {t('metaAds.campaigns.saveBudget')}
            </FormButton>
            <FormButton type="button" variant="secondary" onClick={() => setEditing(null)}>
              {t('metaAds.campaigns.cancel')}
            </FormButton>
          </div>
        </div>
      )}
      {!target && error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      <Table rows={rows} rowKey={r => r.campaignId} cols={cols} empty={t('metaAds.campaigns.empty')} />
    </div>
  )
}

/** The social post a campaign promotes, linking to its permalink when there is one. */
function FromPost({ row }: { row: EcomMetaCampaignRow }) {
  const t = useTranslations('controller.marketing')
  const p = row.sourcePost
  if (!p) return <span className="text-foreground-muted">-</span>
  const label = p.caption ? p.caption.slice(0, 40) : t('metaAds.campaigns.openPost')
  return p.permalink ? (
    <a href={p.permalink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-accent-700 hover:underline">
      {label} <ExternalLink className="h-3 w-3" aria-hidden />
    </a>
  ) : (
    <span className="text-xs">{label}</span>
  )
}

export function AdsView({ rows, currency }: { rows: EcomMetaAdRow[]; currency: string }) {
  const t = useTranslations('controller.marketing')
  return (
    <Table
      rows={rows}
      rowKey={r => r.adId}
      empty={t('metaAds.ads.empty')}
      cols={[
        {
          key: 'name',
          label: t('metaAds.ads.cols.ad'),
          render: r => (
            <span className="flex items-center gap-2">
              {r.thumbnail && <img src={r.thumbnail} alt="" className="h-8 w-8 rounded object-cover" />}
              {r.name}
            </span>
          ),
          sort: r => r.name,
          wrap: true,
        },
        { key: 'status', label: t('metaAds.ads.cols.status'), render: r => <Badge tone={STATUS_TONE[r.status] ?? 'muted'}>{humanize(r.status)}</Badge> },
        { key: 'spend', label: t('metaAds.ads.cols.spend'), render: r => money(r.spend, currency), sort: r => r.spend, num: true },
        { key: 'impressions', label: t('metaAds.ads.cols.impressions'), render: r => count(r.impressions), sort: r => r.impressions, num: true, hideUnder: 'sm' },
        { key: 'clicks', label: t('metaAds.ads.cols.linkClicks'), render: r => count(r.linkClicks), sort: r => r.linkClicks, num: true },
        { key: 'ctr', label: t('metaAds.ads.cols.ctr'), render: r => pct(r.ctr), sort: r => r.ctr, num: true, hideUnder: 'md' },
      ]}
    />
  )
}

const CHANGE_TONE: Record<string, Tone> = { applied: 'green', validated: 'blue', rejected: 'amber', failed: 'red' }

export function ChangesView({ rows }: { rows: EcomMetaChangeRow[] }) {
  const t = useTranslations('controller.marketing')
  // i18n-keys: controller.marketing.metaAds.changes.status.*
  const statusText = (s: string) => (t.has(`metaAds.changes.status.${s}`) ? t(`metaAds.changes.status.${s}`) : s)
  return (
    <Table
      rows={rows}
      rowKey={r => r.id}
      empty={t('metaAds.changes.empty')}
      cols={[
        { key: 'when', label: t('metaAds.changes.cols.when'), render: r => new Date(r.createdAt).toLocaleString('en-IN'), sort: r => r.createdAt },
        { key: 'who', label: t('metaAds.changes.cols.who'), render: r => r.actorEmail ?? '-', hideUnder: 'md' },
        { key: 'what', label: t('metaAds.changes.cols.what'), render: r => (r.error ? `${r.summary} (${r.error})` : r.summary), wrap: true },
        { key: 'status', label: t('metaAds.changes.cols.status'), render: r => <Badge tone={CHANGE_TONE[r.status] ?? 'muted'}>{statusText(r.status)}</Badge> },
      ]}
    />
  )
}
