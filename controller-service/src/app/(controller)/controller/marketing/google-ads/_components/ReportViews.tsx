'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Badge, Empty, Kpi, Section, Table, api, type Col, type Tone } from '@/components/admin/kit/core'
import { FormButton } from '@/components/admin/kit/form'
import { TrendChart, type SeriesDef } from '@/components/admin/kit/charts'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { AiButton, inputCls } from '@/components/admin/google-ads/fields'
import { change, count, humanize, money, pct } from '@/lib/google-ads/format'
import type { LiveKeyword, LiveSearchTerm } from '@/lib/google-ads/live-report'
import type { EcomOverview } from '@controller/lib/marketing/google-ads/report'
import type { EcomChangeRow } from '@controller/lib/marketing/google-ads/change-log'
import { API } from './ConnectionPanel'

export interface CampaignRow {
  campaignId: string
  name: string
  status: string | null
  channelType: string | null
  budget: number | null
  cost: number
  clicks: number
  conversions: number
  signups: number
  costPerSignup: number | null
}

const STATUS_TONE: Record<string, Tone> = { ENABLED: 'green', PAUSED: 'amber', REMOVED: 'muted' }

export function OverviewView({ data }: { data: EcomOverview }) {
  const t = useTranslations('controller.marketing')
  const [insights, setInsights] = useState<{ title: string; detail: string; action: string }[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const k = data.kpis
  const p = data.previousKpis
  const series: SeriesDef[] = [
    { key: 'cost', label: t('googleAds.kpi.spend'), color: 'rgb(239 68 68)', kind: 'line', axis: 'money', on: true },
    { key: 'clicks', label: t('googleAds.kpi.clicks'), color: 'rgb(59 130 246)', kind: 'bar', axis: 'count', on: true },
    { key: 'conversions', label: t('googleAds.kpi.conversions'), color: 'rgb(168 85 247)', kind: 'line', axis: 'count', on: false },
  ]
  const read = async () => {
    setBusy(true)
    setError(null)
    const r = await api<{ insights: { title: string; detail: string; action: string }[] }>(`${API}/ai`, { method: 'POST', json: { task: 'insights' } })
    setBusy(false)
    if (r.ok) setInsights(r.data.insights)
    else setError(r.data.error ?? null)
  }
  return (
    <div className="space-y-4">
      <WidgetArea area="console.marketing.google_ads.overview.kpis">
        <Kpi key="spend" label={t('googleAds.kpi.spend')} value={money(k.cost)} delta={change(k.cost, p.cost)} invert />
        <Kpi key="clicks" label={t('googleAds.kpi.clicks')} value={count(k.clicks)} delta={change(k.clicks, p.clicks)} sub={`${t('googleAds.kpi.ctr')} ${pct(k.ctr)}`} />
        <Kpi key="signups" label={t('googleAds.kpi.signups')} value={count(data.signups)} delta={change(data.signups, data.previousSignups)} highlight />
        <Kpi key="cost_per_signup" label={t('googleAds.kpi.costPerSignup')} value={money(data.costPerSignup)} delta={change(data.costPerSignup, data.previousCostPerSignup)} invert />
        <Kpi key="paid" label={t('googleAds.kpi.paid')} value={count(data.paid)} sub={`${t('googleAds.kpi.avgCpc')} ${money(k.avgCpc, 'INR', 2)}`} />
      </WidgetArea>
      <WidgetArea area="console.marketing.google_ads.overview.charts" kind="blocks" cols={1} outside className="space-y-4">
        <Section key="trend" title={t('googleAds.overview.trend')}>
          {k.impressions || k.clicks ? (
            <TrendChart points={data.trend.map(d => ({ ...d }))} series={series} ariaLabel={t('googleAds.overview.trendAria')} />
          ) : (
            <Empty msg={t('googleAds.overview.noData')} />
          )}
        </Section>
        <Section key="by_action" title={t('googleAds.overview.byAction')}>
          <Table
            rows={data.byAction}
            rowKey={r => r.action}
            empty={t('googleAds.overview.noData')}
            cols={[
              { key: 'action', label: t('googleAds.overview.action'), render: r => r.action },
              { key: 'conv', label: t('googleAds.kpi.conversions'), render: r => count(r.allConversions), sort: r => r.allConversions, num: true },
            ]}
          />
        </Section>
        <Section key="insights" title={t('googleAds.overview.insights')} action={<AiButton busy={busy} onClick={read} label={t('googleAds.overview.insightsButton')} />}>
          {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
          {insights && !insights.length && <Empty msg={t('googleAds.overview.insightsEmpty')} />}
          {insights && insights.length > 0 && (
            <ul className="space-y-2">
              {insights.map(i => (
                <li key={i.title} className="rounded-lg border border-border-default p-3">
                  <p className="text-sm font-medium text-foreground">{i.title}</p>
                  <p className="text-xs text-foreground-secondary mt-1">{i.detail}</p>
                  {i.action && <p className="text-xs text-accent-700 mt-1">{i.action}</p>}
                </li>
              ))}
            </ul>
          )}
        </Section>
      </WidgetArea>
    </div>
  )
}

/** Campaign list with pause, budget and enable. Enable asks again, inline, with the daily budget it will spend. */
export function CampaignsView({ rows, canWrite, onChanged }: { rows: CampaignRow[]; canWrite: boolean; onChanged: (message: string) => void }) {
  const t = useTranslations('controller.marketing')
  const [open, setOpen] = useState<{ id: string; kind: 'enable' | 'budget' } | null>(null)
  const [budget, setBudget] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const act = async (id: string, json: Record<string, unknown>) => {
    setBusy(true)
    setError(null)
    const r = await api<{ validated?: boolean }>(`${API}/campaigns/${id}`, { method: 'POST', json })
    setBusy(false)
    if (!r.ok) return setError(r.data.error ?? null)
    setOpen(null)
    onChanged(r.data.validated ? t('googleAds.campaigns.validatedOnly') : t('googleAds.campaigns.done'))
  }
  const target = open ? rows.find(r => r.campaignId === open.id) : null
  const cols: Col<CampaignRow>[] = [
    { key: 'name', label: t('googleAds.campaigns.cols.name'), render: r => r.name, sort: r => r.name, wrap: true },
    { key: 'status', label: t('googleAds.campaigns.cols.status'), render: r => <Badge tone={STATUS_TONE[r.status ?? ''] ?? 'muted'}>{humanize(r.status)}</Badge> },
    { key: 'type', label: t('googleAds.campaigns.cols.type'), render: r => humanize(r.channelType), hideUnder: 'md' },
    { key: 'budget', label: t('googleAds.campaigns.cols.budget'), render: r => money(r.budget), sort: r => r.budget ?? 0, num: true },
    { key: 'cost', label: t('googleAds.campaigns.cols.cost'), render: r => money(r.cost), sort: r => r.cost, num: true },
    { key: 'clicks', label: t('googleAds.campaigns.cols.clicks'), render: r => count(r.clicks), sort: r => r.clicks, num: true, hideUnder: 'sm' },
    { key: 'signups', label: t('googleAds.campaigns.cols.signups'), render: r => count(r.signups), sort: r => r.signups, num: true },
    { key: 'cps', label: t('googleAds.campaigns.cols.costPerSignup'), render: r => money(r.costPerSignup), sort: r => r.costPerSignup ?? 0, num: true, hideUnder: 'md' },
  ]
  if (canWrite) {
    cols.push({
      key: 'actions',
      label: t('googleAds.campaigns.cols.actions'),
      render: r => (
        <span className="flex flex-wrap gap-x-3 gap-y-0">
          {r.status === 'ENABLED' ? (
            <button type="button" className="text-xs text-accent-700 hover:underline max-md:min-h-11" disabled={busy} onClick={() => act(r.campaignId, { action: 'pause' })}>
              {t('googleAds.campaigns.pause')}
            </button>
          ) : (
            <button type="button" className="text-xs text-accent-700 hover:underline max-md:min-h-11" onClick={() => setOpen({ id: r.campaignId, kind: 'enable' })}>
              {t('googleAds.campaigns.enable')}
            </button>
          )}
          <button
            type="button"
            className="text-xs text-accent-700 hover:underline max-md:min-h-11"
            onClick={() => {
              setBudget(r.budget == null ? '' : String(r.budget))
              setOpen({ id: r.campaignId, kind: 'budget' })
            }}
          >
            {t('googleAds.campaigns.budget')}
          </button>
        </span>
      ),
    })
  }
  return (
    <div className="space-y-3">
      {target && open?.kind === 'enable' && (
        <div role="alertdialog" aria-label={t('googleAds.campaigns.enable')} className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 space-y-2">
          <p className="text-sm text-foreground">{t('googleAds.campaigns.confirmEnable', { name: target.name, budget: money(target.budget) })}</p>
          {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
          <div className="flex gap-2">
            <FormButton type="button" pending={busy} disabled={target.budget == null} onClick={() => act(target.campaignId, { action: 'enable', confirmBudget: target.budget })}>
              {t('googleAds.campaigns.confirm', { budget: money(target.budget) })}
            </FormButton>
            <FormButton type="button" variant="secondary" onClick={() => setOpen(null)}>
              {t('googleAds.campaigns.cancel')}
            </FormButton>
          </div>
        </div>
      )}
      {target && open?.kind === 'budget' && (
        <div className="rounded-lg border border-border-default p-3 space-y-2">
          <p className="text-sm font-medium text-foreground">{target.name}</p>
          {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <input className={`${inputCls} w-32`} inputMode="decimal" aria-label={t('googleAds.campaigns.cols.budget')} value={budget} onChange={e => setBudget(e.target.value)} />
            <FormButton type="button" pending={busy} disabled={!(Number(budget) >= 1)} onClick={() => act(target.campaignId, { action: 'budget', dailyBudget: Number(budget) })}>
              {t('googleAds.campaigns.saveBudget')}
            </FormButton>
            <FormButton type="button" variant="secondary" onClick={() => setOpen(null)}>
              {t('googleAds.campaigns.cancel')}
            </FormButton>
          </div>
        </div>
      )}
      {!open && error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      <Table rows={rows} rowKey={r => r.campaignId} cols={cols} empty={t('googleAds.campaigns.empty')} />
    </div>
  )
}

export function KeywordsView({ data }: { data: { keywords: LiveKeyword[]; searchTerms: LiveSearchTerm[] } }) {
  const t = useTranslations('controller.marketing')
  return (
    <div className="space-y-4">
      <Section title={t('googleAds.keywords.keywords')}>
        <Table
          rows={data.keywords}
          rowKey={r => `${r.adGroupId}:${r.criterionId}`}
          empty={t('googleAds.keywords.empty')}
          cols={[
            { key: 'text', label: t('googleAds.keywords.cols.keyword'), render: r => r.text, sort: r => r.text, wrap: true },
            { key: 'match', label: t('googleAds.keywords.cols.match'), render: r => humanize(r.matchType), hideUnder: 'sm' },
            { key: 'qs', label: t('googleAds.keywords.cols.quality'), render: r => (r.qualityScore == null ? '-' : String(r.qualityScore)), sort: r => r.qualityScore ?? 0, num: true, hideUnder: 'md' },
            { key: 'cost', label: t('googleAds.keywords.cols.cost'), render: r => money(r.cost), sort: r => r.cost, num: true },
            { key: 'clicks', label: t('googleAds.keywords.cols.clicks'), render: r => count(r.clicks), sort: r => r.clicks, num: true },
            { key: 'conv', label: t('googleAds.keywords.cols.conversions'), render: r => count(r.conversions), sort: r => r.conversions, num: true },
          ]}
        />
      </Section>
      <Section title={t('googleAds.keywords.searchTerms')}>
        <Table
          rows={data.searchTerms}
          rowKey={r => `${r.campaignId}:${r.term}:${r.keyword}`}
          empty={t('googleAds.keywords.empty')}
          cols={[
            { key: 'term', label: t('googleAds.keywords.cols.term'), render: r => r.term, sort: r => r.term, wrap: true },
            { key: 'kw', label: t('googleAds.keywords.cols.keywordFor'), render: r => r.keyword ?? '-', hideUnder: 'md' },
            { key: 'cost', label: t('googleAds.keywords.cols.cost'), render: r => money(r.cost), sort: r => r.cost, num: true },
            { key: 'clicks', label: t('googleAds.keywords.cols.clicks'), render: r => count(r.clicks), sort: r => r.clicks, num: true },
            { key: 'conv', label: t('googleAds.keywords.cols.conversions'), render: r => count(r.conversions), sort: r => r.conversions, num: true },
          ]}
        />
      </Section>
    </div>
  )
}

const CHANGE_TONE: Record<string, Tone> = { applied: 'green', validated: 'blue', rejected: 'amber', failed: 'red' }

export function ChangesView({ rows }: { rows: EcomChangeRow[] }) {
  const t = useTranslations('controller.marketing')
  // i18n-keys: controller.marketing.googleAds.changes.status.*
  const statusText = (s: string) => (t.has(`googleAds.changes.status.${s}`) ? t(`googleAds.changes.status.${s}`) : s)
  return (
    <Table
      rows={rows}
      rowKey={r => r.id}
      empty={t('googleAds.changes.empty')}
      cols={[
        { key: 'when', label: t('googleAds.changes.cols.when'), render: r => new Date(r.createdAt).toLocaleString('en-IN'), sort: r => r.createdAt },
        { key: 'who', label: t('googleAds.changes.cols.who'), render: r => r.actorEmail ?? '-', hideUnder: 'md' },
        { key: 'what', label: t('googleAds.changes.cols.what'), render: r => (r.error ? `${r.summary} (${r.error})` : r.summary), wrap: true },
        { key: 'status', label: t('googleAds.changes.cols.status'), render: r => <Badge tone={CHANGE_TONE[r.status] ?? 'muted'}>{statusText(r.status)}</Badge> },
      ]}
    />
  )
}
