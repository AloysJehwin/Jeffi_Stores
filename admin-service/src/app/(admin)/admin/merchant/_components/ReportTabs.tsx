'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ExternalLink, Wrench } from 'lucide-react'
import { TrendChart, type SeriesDef } from '@/components/admin/dashboard/Charts'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import PreviewApply from '@/components/admin/channels/PreviewApply'
import AdminMultiSelect from '@/components/admin/AdminMultiSelect'
import { Badge, Empty, Kpi, Section, api, change, pct } from '@/components/admin/channels/ui'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { Sk } from '@/components/admin/kit/skeleton'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

type T = ReturnType<typeof useTranslations>

const series = (t: T): SeriesDef[] => [
  { key: 'organic', label: t('merchant.overview.freeListingClicks'), color: 'rgb(16 185 129)', kind: 'bar', axis: 'count', on: true },
  { key: 'ads', label: t('merchant.overview.shoppingAdClicks'), color: 'rgb(59 130 246)', kind: 'bar', axis: 'count', on: true },
  { key: 'impressions', label: t('merchant.overview.impressions'), color: 'rgb(234 179 8)', kind: 'line', axis: 'count', on: false },
]

const ctr = (c: number, i: number) => (i ? c / i : null)

export function OverviewView({ d, range }: { d: any; range?: { from: string; to: string } }) {
  const { money, count, when } = useStoreKpiFormats()
  const t = useTranslations('admin.marketing')
  // i18n-keys: admin.marketing.merchant.pushStatus.*
  const pushStatus = (s: string) => (t.has(`merchant.pushStatus.${s}`) ? t(`merchant.pushStatus.${s}`) : s)
  if (!d) return null
  const totals = d.totals
  const p = d.previous
  const s = d.summary
  const bs = d.bestsellers ?? {}
  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="merchant.reports.kpis" period={range}>
        <Kpi label={t('merchant.overview.clicks')} value={count(totals.clicks)} delta={change(totals.clicks, p.clicks)} />
        <Kpi label={t('merchant.overview.impressions')} value={count(totals.impressions)} delta={change(totals.impressions, p.impressions)} />
        <Kpi label={t('merchant.overview.ctr')} value={pct(ctr(totals.clicks, totals.impressions), 2)} />
        <Kpi label={t('merchant.overview.freeListingClicks')} value={count(d.organic.clicks)} sub={t('merchant.overview.fromShoppingAds', { count: count(d.ads.clicks) })} highlight />
        <Kpi label={t('merchant.overview.conversions')} value={count(totals.conversions)} delta={change(totals.conversions, p.conversions)} sub={money(totals.value)} />
        <Kpi
          label={t('merchant.overview.productsApproved')}
          value={s ? `${count(s.approved)} / ${count(s.total)}` : '-'}
          sub={s ? t('merchant.overview.disapprovedPending', { disapproved: count(s.disapproved), pending: count(s.pending) }) : t('merchant.overview.refreshStatus')}
        />
      </WidgetArea>
      <WidgetArea area="merchant.reports.trend" period={range} kind="blocks" cols={1}>
      <Section title={t('merchant.overview.clicksByDay')}>
        {d.daily.length ? <TrendChart points={d.daily.map((x: any) => ({ label: x.date, organic: x.organic, ads: x.ads, impressions: x.impressions }))} series={series(t)} ariaLabel={t('merchant.overview.chartLabel')} /> : <Empty msg={t('merchant.overview.noPerformance')} />}
      </Section>
      </WidgetArea>
      <div className="grid grid-cols-1 gap-5 max-md:gap-4 md:grid-cols-3">
        <Section title={t('merchant.tabs.account')}>
          <p className="text-sm">
            {d.accountIssues ? <Badge tone="red">{t('merchant.overview.accountIssues', { count: String(d.accountIssues) })}</Badge> : <Badge tone="green">{t('merchant.overview.noAccountIssues')}</Badge>}
          </p>
          <p className="text-xs text-foreground-muted mt-2">{t('merchant.overview.statusRefreshed', { date: when(s?.last_refreshed_at) })}</p>
        </Section>
        <Section title={t('merchant.overview.lastPush')}>
          {d.lastPush ? (
            <>
              <Badge tone={d.lastPush.status === 'success' ? 'green' : d.lastPush.status === 'running' ? 'amber' : 'red'}>{pushStatus(d.lastPush.status)}</Badge>
              <p className="text-xs text-foreground-muted mt-2">
                {t('merchant.overview.pushed', { count: count(d.lastPush.synced), date: when(d.lastPush.finished_at ?? d.lastPush.started_at) })}
              </p>
            </>
          ) : (
            <Empty msg={t('merchant.overview.noPush')} />
          )}
        </Section>
        <Section title={t('merchant.bestSellers.title')}>
          <ul className="text-sm space-y-1">
            <li>{t('merchant.overview.inStock', { count: count(bs.in_stock ?? 0) })}</li>
            <li className={bs.not_listed ? 'text-amber-600' : ''}>{t('merchant.overview.notListed', { count: count(bs.not_listed ?? 0) })}</li>
            <li>{t('merchant.overview.outOfStock', { count: count(bs.out_of_stock ?? 0) })}</li>
            <li className="text-foreground-muted">{t('merchant.overview.notCarried', { count: count(bs.not_carried ?? 0) })}</li>
          </ul>
        </Section>
      </div>
    </div>
  )
}

export function PerformanceView({ d, range }: { d: any; range?: { from: string; to: string } }) {
  const { money, count } = useStoreKpiFormats()
  const t = useTranslations('admin.marketing')
  return (
    <Section title={t('merchant.performance.title')} action={<ExportButton exportKey="merchant.performance" range={range} />}>
      <Table
        rows={d?.rows ?? []}
        rowKey={(r: any) => r.offerId}
        empty={t('merchant.performance.empty')}
        cols={[
          { key: 'title', wrap: true, label: t('merchant.cols.product'), render: (r: any) => r.title ?? r.offerId },
          { key: 'organic', label: t('merchant.cols.freeClicks'), num: true, render: (r: any) => count(r.organicClicks), sort: (r: any) => r.organicClicks },
          { key: 'ads', label: t('merchant.cols.adClicks'), num: true, render: (r: any) => count(r.adsClicks), sort: (r: any) => r.adsClicks },
          { key: 'impr', label: t('merchant.cols.impr'), num: true, render: (r: any) => count(r.impressions), sort: (r: any) => r.impressions },
          { key: 'ctr', label: t('merchant.cols.ctr'), num: true, render: (r: any) => pct(ctr(r.clicks, r.impressions), 2), sort: (r: any) => ctr(r.clicks, r.impressions) ?? 0 },
          { key: 'conv', label: t('merchant.cols.conv'), num: true, render: (r: any) => count(r.conversions), sort: (r: any) => r.conversions },
          { key: 'value', label: t('merchant.cols.value'), num: true, render: (r: any) => money(r.value), sort: (r: any) => r.value },
        ]}
      />
    </Section>
  )
}

function IssueDetail({ offerId }: { offerId: string }) {
  const [state, setState] = useState<{ issues?: any[]; error?: string } | null>(null)
  const t = useTranslations('admin.marketing')
  if (!state)
    return (
      <button
        type="button"
        className="self-start text-start text-xs text-accent-500 underline"
        onClick={async () => {
          setState({})
          const r = await api(`/api/admin/merchant/console/issues/${encodeURIComponent(offerId)}`)
          setState(r.ok ? { issues: r.data.issues } : { error: r.data.error || t('merchant.issues.loadFailed') })
        }}
      >
        {offerId}
      </button>
    )
  if (state.error) return <span className="[overflow-wrap:anywhere] text-xs text-red-500">{state.error}</span>
  if (!state.issues) return <Sk className="h-3.5 w-48" />
  if (!state.issues.length) return <span className="text-xs text-foreground-muted">{t('merchant.issues.noIssuesNow', { offerId })}</span>
  return (
    <div className="rounded border border-border-default p-2 space-y-2 text-xs">
      <p className="font-medium">{offerId}</p>
      {state.issues.map((i, n) => (
        <div key={n}>
          <p className="font-medium">{i.title}</p>
          {i.impact && <p className="text-foreground-muted">{i.impact}</p>}
          <div className="flex flex-wrap gap-2 mt-1">
            {i.actions
              .filter((a: any) => a.uri)
              .map((a: any) => (
                <a key={a.label} href={a.uri} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent-500 underline">
                  {a.label} <ExternalLink className="w-3 h-3" />
                </a>
              ))}
          </div>
        </div>
      ))}
    </div>
  )
}

export function IssuesView({ d }: { d: any }) {
  const { count } = useStoreKpiFormats()
  const t = useTranslations('admin.marketing')
  const groups = d?.groups ?? []
  return (
    <Section title={t('merchant.issues.title')} action={<ExportButton exportKey="merchant.issues" />}>
      {!groups.length ? (
        <Empty msg={t('merchant.issues.empty')} />
      ) : (
        <div className="space-y-3">
          {groups.map((g: any) => (
            <details key={g.code} className="rounded-lg border border-border-default p-3">
              <summary className="cursor-pointer flex items-center gap-2 flex-wrap">
                <Badge tone={g.servability === 'disapproved' ? 'red' : 'amber'}>{g.servability || t('merchant.issues.issue')}</Badge>
                <span className="font-medium text-sm">{g.description || g.code}</span>
                <span className="text-xs text-foreground-muted">{t('merchant.issues.products', { count: count(g.products) })}</span>
              </summary>
              {g.detail && <p className="[overflow-wrap:anywhere] text-xs text-foreground-muted mt-2">{g.detail}</p>}
              {g.documentation && (
                <a href={g.documentation} target="_blank" rel="noreferrer" className="text-xs text-accent-500 underline inline-flex items-center gap-1 mt-1">
                  {t('merchant.issues.googleHelp')} <ExternalLink className="w-3 h-3" />
                </a>
              )}
              <p className="text-xs text-foreground-muted mt-2">{t('merchant.issues.clickProduct')}</p>
              <div className="flex flex-col gap-1 mt-1">
                {g.offers.map((o: string) => (
                  <IssueDetail key={o} offerId={o} />
                ))}
              </div>
            </details>
          ))}
        </div>
      )}
    </Section>
  )
}

export function CompetitivenessView({ d }: { d: any }) {
  const { price, count } = useStoreKpiFormats()
  const t = useTranslations('admin.marketing')
  const rows = d?.rows ?? []
  return (
    <Section title={t('merchant.competitiveness.title')}>
      {!rows.length ? (
        <Empty msg={t('merchant.competitiveness.empty')} />
      ) : (
        <Table
          rows={rows}
          rowKey={(r: any) => r.offerId}
          cols={[
            { key: 'title', wrap: true, label: t('merchant.cols.product'), render: (r: any) => r.title ?? r.offerId },
            { key: 'price', label: t('merchant.cols.yourPrice'), num: true, render: (r: any) => price(r.price), sort: (r: any) => r.price ?? 0 },
            { key: 'bench', label: t('merchant.cols.benchmark'), num: true, render: (r: any) => price(r.benchmark), sort: (r: any) => r.benchmark ?? 0 },
            {
              key: 'gap',
              label: t('merchant.cols.gap'),
              num: true,
              render: (r: any) => (r.gap == null ? '-' : <Badge tone={r.gap > 0.05 ? 'red' : r.gap < -0.05 ? 'green' : 'muted'}>{pct(r.gap)}</Badge>),
              sort: (r: any) => r.gap ?? 0,
            },
            { key: 'clicks', label: t('merchant.cols.clicks30d'), num: true, render: (r: any) => count(r.clicks), sort: (r: any) => r.clicks },
          ]}
        />
      )}
    </Section>
  )
}

export function InsightsView({ d, onChanged }: { d: any; onChanged: () => void }) {
  const { price } = useStoreKpiFormats()
  const t = useTranslations('admin.marketing')
  const canWrite = useCanWrite('merchant_sync')
  const [pending, setPending] = useState<Record<string, unknown> | null>(null)
  const rows = d?.rows ?? []
  const cols = useMemo(
    () => [
      { key: 'title', wrap: true, label: t('merchant.cols.product'), render: (r: any) => r.title ?? r.offerId },
      { key: 'price', label: t('merchant.cols.price'), num: true, render: (r: any) => price(r.price), sort: (r: any) => r.price ?? 0 },
      { key: 'sug', label: t('merchant.cols.suggested'), num: true, render: (r: any) => price(r.suggested), sort: (r: any) => r.suggested ?? 0 },
      { key: 'clk', label: t('merchant.cols.clicks'), num: true, render: (r: any) => pct(r.clicksChange), sort: (r: any) => r.clicksChange ?? 0 },
      { key: 'conv', label: t('merchant.cols.conversions'), num: true, render: (r: any) => pct(r.conversionsChange), sort: (r: any) => r.conversionsChange ?? 0 },
      {
        key: 'margin',
        label: t('merchant.cols.marginUnit'),
        num: true,
        render: (r: any) =>
          r.marginSuggested == null ? '-' : (
            <span className={r.marginSuggested < 0 ? 'text-red-500' : ''}>
              {price(r.marginNow)} → {price(r.marginSuggested)}
            </span>
          ),
        sort: (r: any) => r.marginSuggested ?? 0,
      },
      { key: 'eff', label: t('merchant.cols.confidence'), render: (r: any) => <Badge tone={r.effectiveness === 'HIGH' ? 'green' : r.effectiveness === 'MEDIUM' ? 'amber' : 'muted'}>{r.effectiveness ?? '-'}</Badge> },
      ...(canWrite
        ? [
            {
              key: 'act',
              label: '',
              render: (r: any) =>
                r.suggested && r.productId ? (
                  <button type="button" className="inline-flex items-center gap-1 text-xs text-accent-500 underline" onClick={() => setPending({ action: 'product.price', offerId: r.offerId, price: r.suggested })}>
                    <Wrench className="w-3 h-3" /> {t('merchant.insights.useSuggested')}
                  </button>
                ) : null,
            },
          ]
        : []),
    ],
    [canWrite, price, t]
  )
  return (
    <Section title={t('merchant.tabs.insights')}>
      <p className="text-xs text-foreground-muted mb-3">
        {t('merchant.insights.note')}
      </p>
      {!rows.length ? <Empty msg={t('merchant.insights.empty')} /> : <Table rows={rows} rowKey={(r: any) => r.offerId} cols={cols} />}
      {pending && (
        <PreviewApply
          writeScope="merchant_sync:write"
          endpoint="/api/admin/merchant/console/actions"
          payload={pending}
          applyLabel={t('merchant.insights.changePrice')}
          onClose={() => setPending(null)}
          onDone={onChanged}
        />
      )}
    </Section>
  )
}

const BS_TONE: Record<string, 'green' | 'amber' | 'red' | 'muted'> = { in_stock: 'green', out_of_stock: 'red', not_listed: 'amber', not_carried: 'muted' }
const BS_KEY: Record<string, string> = { in_stock: 'inStock', out_of_stock: 'outOfStock', not_listed: 'notListed', not_carried: 'notCarried' }

export function BestSellersView({ d }: { d: any }) {
  const t = useTranslations('admin.marketing')
  // i18n-keys: admin.marketing.merchant.bestSellers.status.*
  const statusLabel = (s: string) => (BS_KEY[s] ? t(`merchant.bestSellers.status.${BS_KEY[s]}`) : s)
  const [filter, setFilter] = useState<string[]>([])
  const rows = (d?.rows ?? []).filter((r: any) => !filter.length || filter.includes(r.status))
  return (
    <Section
      title={d?.reportDate ? t('merchant.bestSellers.titleWeek', { date: String(d.reportDate).slice(0, 10) }) : t('merchant.bestSellers.title')}
      action={
        <AdminMultiSelect
          sm
          values={filter}
          onChange={setFilter}
          ariaLabel={t('merchant.bestSellers.filter')}
          emptyLabel={t('merchant.bestSellers.all')}
          options={Object.keys(BS_KEY).map(k => ({ value: k, label: statusLabel(k) }))}
        />
      }
    >
      {!d?.rows?.length ? (
        <Empty msg={t('merchant.bestSellers.empty')} />
      ) : (
        <Table
          rows={rows}
          rowKey={(r: any) => r.key}
          titleKey="title"
          cols={[
            { key: 'rank', label: '#', num: true, render: (r: any) => r.rank, sort: (r: any) => r.rank },
            { key: 'move', label: t('merchant.cols.prev'), num: true, render: (r: any) => r.previousRank ?? t('merchant.bestSellers.new') },
            { key: 'title', wrap: true, label: t('merchant.cols.product'), render: (r: any) => r.title },
            { key: 'brand', label: t('merchant.cols.brand'), render: (r: any) => r.brand ?? '-' },
            { key: 'cat', label: t('merchant.cols.category'), render: (r: any) => <span className="text-xs">{r.category}</span> },
            { key: 'demand', label: t('merchant.cols.demand'), render: (r: any) => r.demand ?? '-' },
            { key: 'status', label: t('merchant.cols.you'), render: (r: any) => <Badge tone={BS_TONE[r.status]}>{statusLabel(r.status)}</Badge> },
          ]}
        />
      )}
    </Section>
  )
}
