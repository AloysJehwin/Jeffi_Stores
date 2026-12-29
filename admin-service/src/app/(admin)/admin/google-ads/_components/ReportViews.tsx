'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { AlertTriangle } from 'lucide-react'
import { TrendChart, DonutSplit, RankedBars, type SeriesDef } from '@/components/admin/kit/charts'
import { Section, Kpi, Badge, Empty as KitEmpty, type Col } from '@/components/admin/kit/core'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { money, count, decimal, pct, ratio, change, humanize } from '@/lib/google-ads/format'
import type { OverviewData, Kpis, ProductRow } from '@/lib/google-ads/report'
import { useAdsManage } from './ManageContext'
import { ExportButton } from '@/components/admin/export/ExportButton'
import AlertsPanel from './AlertsPanel'
import { DATE_TIME, statusText } from './skeletons'
import { MarginBasis, MarginCell, StockBadge } from './RecommendationImpact'
import {
  actionsCol,
  AdGroupRowActions,
  AdRowActions,
  CampaignRowActions,
  ChangeLogPanel,
  KeywordRowActions,
  RecommendationRowActions,
  SearchTermRowActions,
} from './ManageActions'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

// One component per console tab. Data shapes come from lib/google-ads/report.ts loaders.

export { Section, Table }

type Tr = ReturnType<typeof useTranslations>

export function Empty({ msg }: { msg?: string }) {
  const t = useTranslations('admin.marketing')
  return <KitEmpty msg={msg ?? t('googleAds.reports.noData')} />
}

const statusTone = (s: string | null | undefined): 'green' | 'amber' | 'red' | 'muted' =>
  s === 'ENABLED' || s === 'APPROVED' ? 'green' : s === 'PAUSED' || s === 'APPROVED_LIMITED' ? 'amber' : s === 'DISAPPROVED' ? 'red' : 'muted'


/** Standard metric columns for any row carrying Kpis. */
function metricCols<T extends Kpis>(t: Tr, currency: string, opts: { value?: boolean } = {}): Col<T>[] {
  const cols: Col<T>[] = [
    { key: 'cost', label: t('googleAds.columns.cost'), num: true, render: r => money(r.cost, currency), sort: r => r.cost },
    { key: 'impr', label: t('googleAds.columns.impr'), num: true, render: r => count(r.impressions), sort: r => r.impressions },
    { key: 'clicks', label: t('googleAds.columns.clicks'), num: true, render: r => count(r.clicks), sort: r => r.clicks },
    { key: 'ctr', label: t('googleAds.columns.ctr'), num: true, render: r => pct(r.ctr), sort: r => r.ctr ?? 0 },
    { key: 'cpc', label: t('googleAds.columns.avgCpc'), num: true, render: r => money(r.avgCpc, currency, 2), sort: r => r.avgCpc ?? 0 },
    { key: 'conv', label: t('googleAds.columns.conv'), num: true, render: r => decimal(r.conversions), sort: r => r.conversions },
  ]
  if (opts.value !== false) {
    cols.push(
      { key: 'value', label: t('googleAds.columns.convValue'), num: true, render: r => money(r.conversionsValue, currency), sort: r => r.conversionsValue },
      { key: 'roas', label: t('googleAds.columns.roas'), num: true, render: r => ratio(r.roas), sort: r => r.roas ?? 0 }
    )
  }
  return cols
}

const trendSeries = (t: Tr): SeriesDef[] => [
  { key: 'cost', label: t('googleAds.columns.cost'), color: 'rgb(239 68 68)', kind: 'line', axis: 'money', on: true },
  { key: 'conversionsValue', label: t('googleAds.columns.convValue'), color: 'rgb(16 185 129)', kind: 'line', axis: 'money', on: true },
  { key: 'clicks', label: t('googleAds.kpi.clicks'), color: 'rgb(59 130 246)', kind: 'bar', axis: 'count', on: true },
  { key: 'conversions', label: t('googleAds.kpi.conversions'), color: 'rgb(168 85 247)', kind: 'line', axis: 'count', on: false },
  { key: 'impressions', label: t('googleAds.kpi.impressions'), color: 'rgb(234 179 8)', kind: 'line', axis: 'count', on: false },
]

const PALETTE = ['#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#ef4444', '#14b8a6']

export function OverviewView({ d, currency, range }: { d: OverviewData; currency: string; range?: { from: string; to: string } }) {
  const t = useTranslations('admin.marketing')
  const sf = useStoreFormatters()
  const k = d.kpis
  const p = d.previousKpis
  const score = d.account?.optimization_score == null ? null : Number(d.account.optimization_score)
  const points = d.trend.map(pt => ({
    label: pt.label,
    cost: pt.cost,
    conversionsValue: pt.conversionsValue,
    clicks: pt.clicks,
    conversions: pt.conversions,
    impressions: pt.impressions,
  }))
  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="google_ads.reports.kpis" period={range} className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <Kpi label={t('googleAds.kpi.spend')} value={money(k.cost, currency)} delta={change(k.cost, p.cost)} invert />
        <Kpi label={t('googleAds.kpi.impressions')} value={count(k.impressions)} delta={change(k.impressions, p.impressions)} />
        <Kpi label={t('googleAds.kpi.clicks')} value={count(k.clicks)} delta={change(k.clicks, p.clicks)} />
        <Kpi label={t('googleAds.kpi.ctr')} value={pct(k.ctr)} delta={change(k.ctr, p.ctr)} />
        <Kpi label={t('googleAds.kpi.avgCpc')} value={money(k.avgCpc, currency, 2)} delta={change(k.avgCpc, p.avgCpc)} invert />
        <Kpi label={t('googleAds.kpi.conversions')} value={decimal(k.conversions)} delta={change(k.conversions, p.conversions)} />
        <Kpi label={t('googleAds.kpi.convValue')} value={money(k.conversionsValue, currency)} delta={change(k.conversionsValue, p.conversionsValue)} />
        <Kpi label={t('googleAds.kpi.roasGoogle')} value={ratio(k.roas)} delta={change(k.roas, p.roas)} />
        <Kpi label={t('googleAds.kpi.costPerConv')} value={money(k.costPerConversion, currency)} delta={change(k.costPerConversion, p.costPerConversion)} invert />
        <Kpi
          label={t('googleAds.kpi.optimizationScore')}
          value={score == null ? '-' : `${Math.round(score * 100)}%`}
          sub={d.policyIssues ? t('googleAds.reports.policyAds', { count: d.policyIssues }) : t('googleAds.reports.noPolicy')}
        />
      </WidgetArea>

      <WidgetArea area="google_ads.reports.attention" period={range} kind="blocks" cols={1} className="space-y-5 max-md:space-y-4" outside>
      <AlertsPanel />

      <Section title={t('googleAds.sections.ordersFromAds')}>
        {!d.orders.available ? (
          <p className="text-sm text-foreground-muted">{t('googleAds.reports.noClickTracking')}</p>
        ) : (
          <div className="space-y-3">
            <WidgetArea area="google_ads.reports.orders.kpis" period={range} className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <Kpi label={t('googleAds.kpi.orders')} value={count(d.orders.orders)} />
              <Kpi label={t('googleAds.kpi.netRevenue')} value={money(d.returns.netRevenue, currency)} sub={d.orders.refunds ? t('googleAds.reports.afterRefunds', { amount: money(d.orders.refunds, currency) }) : undefined} />
              <Kpi label={t('googleAds.kpi.trueRoas')} value={ratio(d.returns.trueRoas)} highlight sub={t('googleAds.reports.subTrueRoas')} />
              <Kpi label={t('googleAds.kpi.grossProfit')} value={money(d.returns.grossProfit, currency)} sub={t('googleAds.reports.subGrossProfit')} />
              <Kpi label={t('googleAds.kpi.poas')} value={ratio(d.returns.poas)} highlight sub={t('googleAds.reports.subPoas')} />
              <Kpi label={t('googleAds.kpi.profitAfterAds')} value={money(d.returns.profitAfterAds, currency)} />
            </WidgetArea>
            <p className="text-xs text-foreground-muted">{t('googleAds.reports.ordersNote')}</p>
          </div>
        )}
      </Section>
      </WidgetArea>

      <WidgetArea area="google_ads.reports.trend" period={range} kind="blocks" cols={1}>
      <Section title={t('googleAds.sections.trend')}>
        <TrendChart points={points} series={trendSeries(t)} ariaLabel={t('googleAds.reports.trendAria')} />
      </Section>
      </WidgetArea>

      <WidgetArea area="google_ads.reports.charts" period={range} kind="blocks" cols={3} className="grid grid-cols-1 gap-5 max-md:gap-4 md:grid-cols-3">
        <Section title={t('googleAds.sections.byNetwork')}>
          <DonutSplit
            segments={d.byNetwork.map((r, i) => ({ label: humanize(r.network), value: Math.round(r.cost), color: PALETTE[i % PALETTE.length] }))}
            centerLabel={t('googleAds.kpi.spend')}
            centerValue={money(k.cost, currency)}
          />
        </Section>
        <Section title={t('googleAds.sections.byDevice')}>
          <DonutSplit
            segments={d.byDevice.map((r, i) => ({ label: humanize(r.device), value: Math.round(r.cost), color: PALETTE[i % PALETTE.length] }))}
            centerLabel={t('googleAds.kpi.spend')}
            centerValue={money(k.cost, currency)}
          />
        </Section>
        <Section title={t('googleAds.sections.accountHealth')}>
          <ul className="text-sm space-y-2">
            <li className="flex justify-between gap-2">
              <span className="text-foreground-muted">{t('googleAds.kpi.optimizationScore')}</span>
              <span>{score == null ? '-' : `${Math.round(score * 100)}%`}</span>
            </li>
            <li className="flex justify-between gap-2">
              <span className="text-foreground-muted">{t('googleAds.kpi.disapprovedAds')}</span>
              <span className={d.disapproved ? 'text-red-500 font-medium' : ''}>{d.disapproved}</span>
            </li>
            <li className="flex justify-between gap-2">
              <span className="text-foreground-muted">{t('googleAds.kpi.adsWithPolicyIssues')}</span>
              <span>{d.policyIssues}</span>
            </li>
            {d.account?.budget_status && (
              <li className="flex justify-between gap-2">
                <span className="text-foreground-muted">{t('googleAds.reports.accountBudget')}</span>
                <span className="text-end">
                  {humanize(d.account.budget_status)}
                  {d.account.budget_limit_micros
                    ? ` · ${t('googleAds.reports.budgetUsed', { served: money(Number(d.account.budget_served_micros ?? 0) / 1e6, currency), limit: money(Number(d.account.budget_limit_micros) / 1e6, currency) })}`
                    : ''}
                </span>
              </li>
            )}
            {d.account?.billing_status && (
              <li className="flex justify-between gap-2">
                <span className="text-foreground-muted">{t('googleAds.reports.billing')}</span>
                <span className="text-end">
                  {d.account.billing_status === 'NONE' ? (
                    <a href="https://ads.google.com/aw/billing/summary" target="_blank" rel="noreferrer" className="text-accent-600 hover:underline">
                      {t('googleAds.reports.checkInAds')}
                    </a>
                  ) : (
                    <span className={d.account.billing_status === 'APPROVED' ? '' : 'text-amber-600'}>
                      {humanize(d.account.billing_status)}
                      {d.account.billing_account_name ? ` · ${d.account.billing_account_name}` : ''}
                    </span>
                  )}
                </span>
              </li>
            )}
            <li className="flex justify-between gap-2">
              <span className="text-foreground-muted">{t('googleAds.kpi.lastSync')}</span>
              <span className="text-end">
                {d.lastSync ? `${sf.date(d.lastSync.finished_at ?? d.lastSync.started_at, DATE_TIME)} (${statusText(t, d.lastSync.status, 'statusInline')})` : t('googleAds.reports.never')}
              </span>
            </li>
          </ul>
        </Section>
      </WidgetArea>
    </div>
  )
}

export function CampaignsView({ rows, currency, range }: { rows: any[]; currency: string; range?: { from: string; to: string } }) {
  const t = useTranslations('admin.marketing')
  const manage = !!useAdsManage()
  return (
    <Section title={t('googleAds.reports.campaignsCount', { count: rows.length })} action={<ExportButton exportKey="google-ads.campaigns" range={range} />}>
      <Table
        rows={rows}
        rowKey={r => r.campaignId}
        cols={[
          { key: 'name', wrap: true, label: t('googleAds.columns.campaign'), render: r => <span className="font-medium">{r.name}</span>, sort: r => r.name },
          { key: 'status', label: t('googleAds.columns.status'), render: r => <Badge tone={statusTone(r.status)}>{humanize(r.status)}</Badge> },
          { key: 'type', label: t('googleAds.columns.type'), render: r => humanize(r.channelType) },
          { key: 'budget', label: t('googleAds.columns.budget'), num: true, render: r => (r.budget == null ? '-' : r.budgetPeriod === 'DAILY' ? t('googleAds.reports.perDay', { amount: money(r.budget, currency) }) : `${money(r.budget, currency)}/${humanize(r.budgetPeriod)}`), sort: r => r.budget ?? 0 },
          { key: 'bid', label: t('googleAds.columns.bidStrategy'), render: r => humanize(r.biddingStrategy) },
          ...metricCols<any>(t, currency),
          ...actionsCol<any>(manage, r => <CampaignRowActions row={r} />),
        ]}
      />
    </Section>
  )
}

export function AdGroupsView({ d, currency }: { d: { adGroups: any[]; ads: any[] }; currency: string }) {
  const t = useTranslations('admin.marketing')
  const disapproved = d.ads.filter(a => a.approvalStatus === 'DISAPPROVED')
  const manage = !!useAdsManage()
  return (
    <div className="space-y-5 max-md:space-y-4">
      {disapproved.length > 0 && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/5 p-4 text-sm flex gap-2">
          <AlertTriangle className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />
          {t('googleAds.reports.disapprovedBanner', { count: disapproved.length })}
        </div>
      )}
      <Section title={t('googleAds.reports.adGroupsCount', { count: d.adGroups.length })}>
        <Table
          rows={d.adGroups}
          rowKey={r => r.adGroupId}
          cols={[
            { key: 'name', wrap: true, label: t('googleAds.columns.adGroup'), render: r => <span className="font-medium">{r.name}</span>, sort: r => r.name },
            { key: 'campaign', wrap: true, label: t('googleAds.columns.campaign'), render: r => r.campaignName || '-' },
            { key: 'status', label: t('googleAds.columns.status'), render: r => <Badge tone={statusTone(r.status)}>{humanize(r.status)}</Badge> },
            { key: 'bid', label: t('googleAds.columns.maxCpc'), num: true, render: r => money(r.cpcBid, currency, 2) },
            ...metricCols<any>(t, currency),
            ...actionsCol<any>(manage, r => <AdGroupRowActions row={r} />),
          ]}
        />
      </Section>
      <Section title={t('googleAds.reports.adsCount', { count: d.ads.length })}>
        <Table
          rows={d.ads}
          rowKey={r => `${r.adId}`}
          cols={[
            {
              key: 'ad',
              label: t('googleAds.columns.ad'),
              render: r => (
                <div className="max-w-xs">
                  <p className="font-medium truncate" title={r.name || humanize(r.type)}>{r.name || humanize(r.type)}</p>
                  <p className="text-xs text-foreground-muted truncate" title={`${r.adGroupName} · ${r.campaignName}`}>{r.adGroupName} · {r.campaignName}</p>
                </div>
              ),
            },
            { key: 'status', label: t('googleAds.columns.status'), render: r => <Badge tone={statusTone(r.status)}>{humanize(r.status)}</Badge> },
            {
              key: 'policy',
              label: t('googleAds.columns.policy'),
              render: r => (
                <div className="space-y-1">
                  <Badge tone={statusTone(r.approvalStatus)}>{humanize(r.approvalStatus)}</Badge>
                  {r.policyTopics?.length > 0 && (
                    <p className="text-xs text-foreground-muted">{r.policyTopics.map((x: any) => humanize(x.topic)).join(', ')}</p>
                  )}
                </div>
              ),
            },
            ...metricCols<any>(t, currency, { value: false }),
            ...actionsCol<any>(manage, r => <AdRowActions row={r} />),
          ]}
        />
        <p className="text-xs text-foreground-muted mt-2">{t('googleAds.reports.adMetricsNote')}</p>
      </Section>
    </div>
  )
}

export function KeywordsView({ d, currency, range }: { d: { keywords: any[]; searchTerms: any[] }; currency: string; range?: { from: string; to: string } }) {
  const t = useTranslations('admin.marketing')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const terms = onlyMissing ? d.searchTerms.filter(x => !x.inCatalogue) : d.searchTerms
  const missingSpend = d.searchTerms.filter(x => !x.inCatalogue).reduce((s, x) => s + x.cost, 0)
  const manage = !!useAdsManage()
  return (
    <div className="space-y-5 max-md:space-y-4">
      <Section
        title={t('googleAds.reports.searchTermsCount', { count: d.searchTerms.length })}
        action={
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs flex items-center gap-2 text-foreground-muted">
              <input type="checkbox" checked={onlyMissing} onChange={e => setOnlyMissing(e.target.checked)} />
              {t('googleAds.reports.onlyMissing', { amount: money(missingSpend, currency) })}
            </label>
            <ExportButton exportKey="google-ads.search-terms" range={range} filters={onlyMissing ? { catalogue: ['out'] } : undefined} />
          </div>
        }
      >
        <Table
          rows={terms}
          rowKey={r => r.term}
          cols={[
            {
              key: 'term',
              wrap: true,
              label: t('googleAds.columns.searchTerm'),
              render: r => (
                <div>
                  <span className="font-medium">{r.term}</span>{' '}
                  {!r.inCatalogue && <Badge tone="amber">{t('googleAds.reports.notInCatalogue')}</Badge>}
                </div>
              ),
              sort: r => r.term,
            },
            { key: 'kw', wrap: true, label: t('googleAds.columns.matchedKeyword'), render: r => r.keyword || '-' },
            ...metricCols<any>(t, currency),
            ...actionsCol<any>(manage, r => <SearchTermRowActions row={r} />),
          ]}
        />
        <p className="text-xs text-foreground-muted mt-2">{t('googleAds.reports.catalogueNote')}</p>
      </Section>
      <Section title={t('googleAds.reports.keywordsCount', { count: d.keywords.length })}>
        <Table
          rows={d.keywords}
          rowKey={r => r.criterionId + r.adGroupName}
          cols={[
            { key: 'text', wrap: true, label: t('googleAds.columns.keyword'), render: r => <span className="font-medium">{r.negative ? `-${r.text}` : r.text}</span>, sort: r => r.text },
            { key: 'match', label: t('googleAds.columns.match'), render: r => humanize(r.matchType) },
            { key: 'group', wrap: true, label: t('googleAds.columns.adGroup'), render: r => r.adGroupName || '-' },
            { key: 'qs', label: t('googleAds.columns.qs'), num: true, render: r => r.qualityScore ?? '-', sort: r => r.qualityScore ?? 0 },
            ...metricCols<any>(t, currency),
            ...actionsCol<any>(manage, r => <KeywordRowActions row={r} />),
          ]}
        />
        <p className="text-xs text-foreground-muted mt-2">{t('googleAds.reports.keywordMetricsNote')}</p>
      </Section>
    </div>
  )
}

const FLAG_LABEL: Record<ProductRow['flags'][number], [string, 'red' | 'amber' | 'muted']> = {
  out_of_stock: ['outOfStock', 'red'],
  negative_margin: ['negativeMargin', 'red'],
  unprofitable: ['unprofitable', 'amber'],
  unmatched: ['unmatched', 'muted'],
}

export function ProductsView({ d, currency, range }: { d: { items: ProductRow[]; bestsellersWithoutImpressions: any[] }; currency: string; range?: { from: string; to: string } }) {
  const t = useTranslations('admin.marketing')
  const flagged = d.items.filter(i => i.flags.some(f => f !== 'unmatched'))
  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="google_ads.reports.products.kpis" period={range} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Kpi label={t('googleAds.kpi.outOfStockSpend')} value={money(d.items.filter(i => i.flags.includes('out_of_stock')).reduce((s, i) => s + i.cost, 0), currency)} />
        <Kpi label={t('googleAds.kpi.lossSpend')} value={money(d.items.filter(i => i.flags.includes('negative_margin') || i.flags.includes('unprofitable')).reduce((s, i) => s + i.cost, 0), currency)} />
        <Kpi label={t('googleAds.kpi.flaggedItems')} value={count(flagged.length)} />
      </WidgetArea>
      <Section title={t('googleAds.reports.itemsCount', { count: d.items.length })} action={<ExportButton exportKey="google-ads.products" range={range} />}>
        <Table
          rows={d.items}
          rowKey={r => r.itemId}
          cols={[
            {
              key: 'item',
              label: t('googleAds.columns.item'),
              render: r => (
                <div className="max-w-xs">
                  <p className="font-medium truncate" title={r.productName || r.title || r.itemId}>{r.productName || r.title || r.itemId}</p>
                  <p className="truncate text-xs text-foreground-muted" title={r.sku || r.itemId}>{r.sku || r.itemId}</p>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {r.flags.map(f => (
                      <Badge key={f} tone={FLAG_LABEL[f][1]}>
                        {t(`googleAds.reports.flags.${FLAG_LABEL[f][0]}`)}
                      </Badge>
                    ))}
                  </div>
                </div>
              ),
              sort: r => r.productName || r.title || '',
            },
            { key: 'stock', label: t('googleAds.columns.stock'), num: true, render: r => (r.stock == null ? '-' : decimal(r.stock, 0)), sort: r => r.stock ?? 0 },
            { key: 'price', label: t('googleAds.columns.price'), num: true, render: r => money(r.price, currency) },
            { key: 'margin', label: t('googleAds.columns.unitMargin'), num: true, render: r => money(r.unitMargin, currency), sort: r => r.unitMargin ?? 0 },
            ...metricCols<ProductRow>(t, currency),
          ]}
        />
        <p className="text-xs text-foreground-muted mt-2">{t('googleAds.reports.priceNote')}</p>
      </Section>
      <WidgetArea area="google_ads.reports.products.missing" period={range} kind="blocks" cols={1}>
      <Section title={t('googleAds.sections.bestSellersMissing')}>
        {d.bestsellersWithoutImpressions.length === 0 ? (
          <Empty msg={t('googleAds.reports.allGotImpressions')} />
        ) : (
          <RankedBars
            items={d.bestsellersWithoutImpressions.map(b => ({ name: `${b.name} (${b.sku})`, value: b.units, sub: money(b.revenue, currency) }))}
            unit={t('googleAds.reports.sold')}
          />
        )}
      </Section>
      </WidgetArea>
    </div>
  )
}

export function LocationsView({ rows, currency }: { rows: any[]; currency: string }) {
  const t = useTranslations('admin.marketing')
  return (
    <Section title={t('googleAds.reports.locationsCount', { count: rows.length })}>
      <Table rows={rows} rowKey={r => r.location} cols={[{ key: 'loc', label: t('googleAds.columns.location'), render: r => r.location, sort: r => r.location }, ...metricCols<any>(t, currency)]} />
      <p className="text-xs text-foreground-muted mt-2">{t('googleAds.reports.locationsNote')}</p>
    </Section>
  )
}

export function RecommendationsView({ rows, currency }: { rows: any[]; currency: string }) {
  const t = useTranslations('admin.marketing')
  const manage = !!useAdsManage()
  return (
    <Section title={t('googleAds.reports.recommendationsCount', { count: rows.length })}>
      <Table
        rows={rows}
        rowKey={r => r.id}
        empty={t('googleAds.reports.noRecommendations')}
        cols={[
          { key: 'type', label: t('googleAds.columns.recommendation'), render: r => <span className="font-medium">{humanize(r.type)}</span>, sort: r => r.type },
          { key: 'campaign', wrap: true, label: t('googleAds.columns.campaign'), render: r => r.campaignName || t('googleAds.reports.account') },
          { key: 'clicks', label: t('googleAds.columns.extraClicks'), num: true, render: r => (r.extraClicks == null ? '-' : count(r.extraClicks)) },
          { key: 'conv', label: t('googleAds.columns.extraConv'), num: true, render: r => (r.extraConversions == null ? '-' : decimal(r.extraConversions)) },
          { key: 'cost', label: t('googleAds.columns.extraCost'), num: true, render: r => (r.extraCost == null ? '-' : money(r.extraCost, currency)) },
          { key: 'profit', label: t('googleAds.columns.profitEffect'), num: true, render: r => <MarginCell m={r.margin} currency={currency} />, sort: r => r.margin?.profitImpact ?? 0 },
          { key: 'stock', label: t('googleAds.columns.stock'), render: r => <StockBadge m={r.margin} /> },
          ...actionsCol<any>(manage, r => <RecommendationRowActions row={r} />),
        ]}
      />
      <p className="text-xs text-foreground-muted mt-2">
        {manage ? t('googleAds.reports.recManage') : t('googleAds.reports.recReadOnly')}
      </p>
      <MarginBasis rows={rows} />
    </Section>
  )
}

export function ChangesView({ rows }: { rows: any[] }) {
  const t = useTranslations('admin.marketing')
  return (
    <div className="space-y-5 max-md:space-y-4">
      <ChangeLogPanel />
      <Section title={t('googleAds.sections.changeHistory')}>
        <Table
          rows={rows}
          rowKey={r => `${r.change_date_time}${r.resource_type}${r.changed_fields}`}
          empty={t('googleAds.reports.noChanges')}
          cols={[
            { key: 'when', label: t('googleAds.columns.when'), render: r => r.change_date_time || '-' },
            { key: 'what', label: t('googleAds.columns.what'), render: r => `${humanize(r.operation)} ${humanize(r.resource_type).toLowerCase()}` },
            { key: 'campaign', wrap: true, label: t('googleAds.columns.campaign'), render: r => r.campaign_name || '-' },
            { key: 'fields', label: t('googleAds.columns.fields'), render: r => <span className="text-xs text-foreground-muted break-all">{r.changed_fields || '-'}</span> },
            { key: 'who', label: t('googleAds.columns.by'), render: r => r.user_email || humanize(r.client_type) },
          ]}
        />
      </Section>
    </div>
  )
}

export function SyncView({ rows }: { rows: any[] }) {
  const t = useTranslations('admin.marketing')
  const sf = useStoreFormatters()
  return (
    <Section title={t('googleAds.sections.syncHistory')}>
      <Table
        rows={rows}
        rowKey={r => String(r.id)}
        empty={t('googleAds.reports.noSyncs')}
        cols={[
          { key: 'started', label: t('googleAds.columns.started'), render: r => sf.date(r.started_at, DATE_TIME) },
          { key: 'mode', label: t('googleAds.columns.mode'), render: r => (r.mode === 'today' ? t('googleAds.reports.modeToday') : t('googleAds.reports.modeFull')) },
          { key: 'status', label: t('googleAds.columns.status'), render: r => <Badge tone={r.status === 'success' ? 'green' : r.status === 'partial' ? 'amber' : 'red'}>{statusText(t, r.status)}</Badge> },
          { key: 'range', label: t('googleAds.columns.dates'), render: r => (r.date_from ? t('googleAds.reports.dateRange', { from: r.date_from, to: r.date_to }) : '-') },
          {
            key: 'rows',
            label: t('googleAds.columns.rows'),
            render: r => (
              <span className="text-xs text-foreground-muted">
                {Object.entries(r.rows ?? {})
                  .map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`)
                  .join(' · ') || '-'}
              </span>
            ),
          },
          {
            key: 'errors',
            label: t('googleAds.columns.errors'),
            render: r =>
              (r.errors ?? []).length ? (
                <ul className="[overflow-wrap:anywhere] text-xs text-red-600 dark:text-red-400 space-y-1 md:min-w-[14rem] max-w-md whitespace-normal">
                  {(r.errors as any[]).map((e, i) => (
                    <li key={i}>
                      <b>{e.step}</b>: {e.message}
                    </li>
                  ))}
                </ul>
              ) : (
                '-'
              ),
          },
        ]}
      />
    </Section>
  )
}
