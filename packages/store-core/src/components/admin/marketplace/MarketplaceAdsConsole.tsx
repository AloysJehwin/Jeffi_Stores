'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ExternalLink, FileSpreadsheet, Info, Plus, Upload, X } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import DatePicker from '@/components/ui/DatePicker'
import { TrendChart, type SeriesDef } from '@/components/admin/kit/charts'
import { PageHeader } from '@/components/admin/kit/layout'
import { PrimarySlot } from '@/components/admin/kit/core'
import { EmptyState, ErrorState } from '@/components/admin/kit/states'
import { useActionToast } from '@/components/admin/kit/toast'
import { ChannelAlerts } from '@/components/admin/channels/ChannelPanels'
import { Badge, Banner, Empty, Kpi, RangePresets, Section, TabActionsHost, TabActionsPortal, Tabs, api, btnGhost, btnPrimary, change, count, lastDays, money, pct, when } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import ColumnMapper, { localizedFields } from './ColumnMapper'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import { importHistoryColumns, MarketplaceAdsTabLoading } from './skeletons'
import { ap } from '@/lib/shared/admin-path'
import { AD_FIELDS, type AdsChannel } from '@/lib/marketplace-ads/columns'
import type { MadsTab } from '@/lib/marketplace-ads/console'
import type { PreviewResult } from '@/lib/marketplace-ads/import'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

type Tab = 'overview' | 'campaigns' | 'products' | 'import' | 'alerts'

const TAB_IDS: Tab[] = ['overview', 'campaigns', 'products', 'import', 'alerts']
const DATA_TABS = new Set<Tab>(['overview', 'campaigns', 'products'])

type Translate = ReturnType<typeof useTranslations>

const INFO: Record<AdsChannel, { title: string; path: string; api: string; portal: string; portalUrl: string; unknownFormat?: boolean }> = {
  myntra_ads: { title: 'Myntra Ads', path: '/admin/myntra-ads', api: '/api/admin/myntra-ads', portal: 'Myntra Ads console', portalUrl: 'https://ads.myntra.com' },
  ajio_ads: { title: 'AJIO Ads', path: '/admin/ajio-ads', api: '/api/admin/ajio-ads', portal: 'AJIO Seller Central', portalUrl: 'https://seller.ajio.com', unknownFormat: true },
  flipkart_ads: { title: 'Flipkart Ads', path: '/admin/flipkart-ads', api: '/api/admin/flipkart-ads', portal: 'Flipkart Ads', portalUrl: 'https://advertising.flipkart.com' },
}
// Flipkart Ads has no campaign API for sellers: campaigns are made in Seller Hub (Ads > Campaign Manager).
const FLIPKART_SELLER_HUB = 'https://seller.flipkart.com/index.html#dashboard/ads/campaigns'
const portalName = (t: Translate, channel: AdsChannel) => (channel === 'myntra_ads' ? t('marketplace.adsConsole.myntraPortal') : INFO[channel].portal)

const series = (t: Translate): SeriesDef[] => [
  { key: 'cost', label: t('marketplace.adsConsole.cols.spend'), color: 'rgb(239 68 68)', kind: 'line', axis: 'money', on: true },
  { key: 'sales', label: t('marketplace.adsConsole.cols.adSales'), color: 'rgb(16 185 129)', kind: 'line', axis: 'money', on: true },
  { key: 'clicks', label: t('marketplace.adsConsole.cols.clicks'), color: 'rgb(59 130 246)', kind: 'bar', axis: 'count', on: true },
]

/** Myntra Ads / AJIO Ads. Neither marketplace has an ads API, so the numbers come from report imports. */
export default function MarketplaceAdsConsole({ channel }: { channel: AdsChannel }) {
  const router = useRouter()
  const sp = useSearchParams()
  const t = useTranslations('admin.marketing')
  const info = INFO[channel]
  const tabParam = sp.get('tab') as Tab | null
  const [tab, setTabState] = useState<Tab>(tabParam && TAB_IDS.includes(tabParam) ? tabParam : 'overview')
  const [range, setRange] = useState(() => lastDays(30, 1))
  const [loaded, setLoaded] = useState<{ key: string; data: any } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const canWrite = useCanWrite(channel)
  const key = `${tab}|${range.from}|${range.to}|${reloadKey}`
  const data = loaded?.key === key ? loaded.data : null

  function setTab(next: Tab) {
    setTabState(next)
    const params = new URLSearchParams(sp.toString())
    params.set('tab', next)
    router.push(`${ap(info.path)}?${params.toString()}`, { scroll: false })
  }

  useEffect(() => {
    if (!DATA_TABS.has(tab)) return
    let live = true
    setError(null)
    api(`${info.api}/console?${new URLSearchParams({ tab: tab as MadsTab, ...range })}`).then(r =>
      live && (r.ok ? setLoaded({ key, data: r.data.data }) : setError(r.data.error || t('marketplace.common.loadFailed')))
    )
    return () => {
      live = false
    }
  }, [key, tab, range, info.api, t])

  const portalLink = (
    <a href={info.portalUrl} target="_blank" rel="noopener noreferrer" title={portalName(t, channel)} className={`${btnGhost} ${phoneIcon}`}>
      <ExternalLink className="w-4 h-4" /> {t.rich('marketplace.adsConsole.openPortal', { open: chunks => <span className="hidden sm:inline">{chunks}</span>, portal: portalName(t, channel) })}
    </a>
  )

  return (
    <TabActionsHost>
    <div className="space-y-5 max-md:space-y-4">
      <PageHeader
        title={info.title}
        description={t('marketplace.adsConsole.description')}
        actions={
          channel === 'flipkart_ads' ? (
            <div className="flex flex-wrap items-center gap-2">
              <span data-tour="marketplaceAds.portal" className="inline-flex">{portalLink}</span>
              <PrimarySlot>
                <a data-tour="marketplaceAds.create" href={FLIPKART_SELLER_HUB} target="_blank" rel="noopener noreferrer" title={t('marketplace.adsConsole.flipkartCreate')} className={`${btnPrimary} ${phoneIcon}`}>
                  <ExternalLink className="w-4 h-4 max-md:hidden" />
                  <Plus aria-hidden className="w-4 h-4 md:hidden" /> {t('marketplace.adsConsole.flipkartCreate')}
                </a>
              </PrimarySlot>
            </div>
          ) : (
            <span data-tour="marketplaceAds.portal" className="inline-flex">{portalLink}</span>
          )
        }
      />
      {/* None of these marketplaces has an ads API for sellers: say so on every page. */}
      <div role="note" data-tour="marketplaceAds.note" className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-sm">
        <Info aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <p className="min-w-0">{channel === 'flipkart_ads' ? t('marketplace.adsConsole.flipkartWallet') : t(`marketplace.adsConsole.noApi.${channel}`)}</p>
      </div>
      {/* i18n-keys: admin.marketing.marketplace.adsConsole.tabs.* */}
      <div data-tour="marketplaceAds.tabs">
      <Tabs tabs={TAB_IDS.map(id => ({ id, label: t(`marketplace.adsConsole.tabs.${id}`) }))} value={tab} onChange={setTab} />
      </div>
      {DATA_TABS.has(tab) && (
        <TabActionsPortal>
          <div className="shrink-0">
            <RangePresets value={range} onChange={setRange} endOffset={1} />
          </div>
        </TabActionsPortal>
      )}
      {tab === 'import' ? (
        <ImportTab channel={channel} canWrite={canWrite} onDone={() => setReloadKey(k => k + 1)} />
      ) : tab === 'alerts' ? (
        <ChannelAlerts
          channel={channel}
          params={{ maxAcos: t('marketplace.adsConsole.alertParams.maxAcos'), minSpend: t('marketplace.adsConsole.alertParams.minSpend'), days: t('marketplace.adsConsole.alertParams.days') }}
        />
      ) : error ? (
        <ErrorState body={error} />
      ) : !data ? (
        <MarketplaceAdsTabLoading tab={tab} />
      ) : (
        <Body tab={tab} d={data} info={info} channel={channel} range={range} portalLink={portalLink} onImport={canWrite ? () => setTab('import') : undefined} />
      )}
    </div>
    </TabActionsHost>
  )
}

const kpiCols = (t: Translate) => [
  { key: 'cost', label: t('marketplace.adsConsole.cols.spend'), num: true, render: (r: any) => money(r.cost), sort: (r: any) => r.cost },
  { key: 'sales', label: t('marketplace.adsConsole.cols.sales'), num: true, render: (r: any) => money(r.sales), sort: (r: any) => r.sales },
  { key: 'acos', label: 'ACoS', num: true, render: (r: any) => pct(r.acos), sort: (r: any) => r.acos ?? 999 },
  { key: 'clicks', label: t('marketplace.adsConsole.cols.clicks'), num: true, render: (r: any) => count(r.clicks), sort: (r: any) => r.clicks },
  { key: 'ctr', label: 'CTR', num: true, render: (r: any) => pct(r.ctr, 2), sort: (r: any) => r.ctr ?? 0 },
  { key: 'cpc', label: 'CPC', num: true, render: (r: any) => money(r.cpc, 2), sort: (r: any) => r.cpc ?? 0 },
  { key: 'orders', label: t('marketplace.adsConsole.cols.orders'), num: true, render: (r: any) => count(r.orders), sort: (r: any) => r.orders },
  { key: 'units', label: t('marketplace.adsConsole.cols.units'), num: true, render: (r: any) => count(r.units), sort: (r: any) => r.units },
]

function Body({ tab, d, info, channel, range, portalLink, onImport }: { tab: Tab; d: any; info: (typeof INFO)[AdsChannel]; channel: AdsChannel; range: { from: string; to: string }; portalLink: React.ReactNode; onImport?: () => void }) {
  const t = useTranslations('admin.marketing')
  switch (tab) {
    case 'overview': {
      if (!d.coverage)
        return (
          <EmptyState
            icon={<FileSpreadsheet className="h-5 w-5" />}
            title={t('marketplace.adsConsole.emptyTitle', { portal: portalName(t, channel) })}
            body={t('marketplace.adsConsole.emptyBody')}
            actionNode={
              <div className="flex flex-wrap justify-center gap-2">
                {onImport && (
                  <button type="button" data-tour="marketplaceAds.import" className={btnPrimary} onClick={onImport}>
                    <Upload className="w-4 h-4" /> {t('marketplace.adsConsole.importReport')}
                  </button>
                )}
                {portalLink}
              </div>
            }
          />
        )
      const k = d.kpis
      const p = d.previous
      return (
        <div className="space-y-5 max-md:space-y-4">
          <WidgetArea area={`marketplace.${channel}.ads.kpis`} period={range}>
            <Kpi label={t('marketplace.adsConsole.cols.spend')} value={money(k.cost)} delta={change(k.cost, p.cost)} invert />
            <Kpi label={t('marketplace.adsConsole.cols.adSales')} value={money(k.sales)} delta={change(k.sales, p.sales)} />
            <Kpi label="ACoS" value={pct(k.acos)} sub={t('marketplace.adsConsole.acosSub')} highlight />
            <Kpi label="ROAS" value={k.roas == null ? '-' : `${k.roas.toFixed(2)}x`} />
            <Kpi label="CTR" value={pct(k.ctr, 2)} sub={t('marketplace.adsConsole.clicksOf', { clicks: count(k.clicks), impressions: count(k.impressions) })} />
            <Kpi label="CPC" value={money(k.cpc, 2)} />
            <Kpi label={t('marketplace.adsConsole.cols.orders')} value={count(k.orders)} sub={t('marketplace.adsConsole.unitsSub', { count: count(k.units) })} />
          </WidgetArea>
          <WidgetArea area={`marketplace.${channel}.ads.trend`} period={range} kind="blocks" cols={1}>
          <Section title={t('marketplace.adsConsole.byDay')}>
            {d.daily.length ? (
              <TrendChart points={d.daily.map((x: any) => ({ label: x.date, cost: x.cost, sales: x.sales, clicks: x.clicks }))} series={series(t)} ariaLabel={t('marketplace.adsConsole.chartLabel', { channel: info.title })} />
            ) : (
              <Empty msg={t('marketplace.adsConsole.noRows')} />
            )}
          </Section>
          </WidgetArea>
          <p className="text-xs text-foreground-muted">
            {t('marketplace.adsConsole.coverage', { from: d.coverage.from, to: d.coverage.to })}
            {d.lastImport &&
              ` ${t('marketplace.adsConsole.lastImport', { time: when(d.lastImport.imported_at), file: d.lastImport.file_name ?? t('marketplace.adsConsole.reportFallback'), from: d.lastImport.date_from, to: d.lastImport.date_to })}`}
          </p>
        </div>
      )
    }
    case 'campaigns':
      return (
        <Section title={t('marketplace.adsConsole.tabs.campaigns')} action={<ExportButton exportKey={`${channel.replace('_', '-')}.campaigns`} range={range} />}>
          <Table
            rows={d.rows}
            rowKey={(r: any) => r.campaignKey || '-'}
            empty={t('marketplace.adsConsole.noCampaignRows')}
            cols={[
              { key: 'name', label: t('marketplace.adsConsole.cols.campaign'), render: (r: any) => <span className="block max-w-[16rem] truncate" title={r.name}>{r.name}</span> },
              { key: 'groups', label: t('marketplace.adsConsole.cols.adGroups'), num: true, render: (r: any) => (r.adGroups ? count(r.adGroups) : '-'), sort: (r: any) => r.adGroups },
              ...kpiCols(t),
            ]}
          />
        </Section>
      )
    case 'products':
      return (
        <Section title={t('marketplace.adsConsole.advertised')} action={<ExportButton exportKey={`${channel.replace('_', '-')}.products`} range={range} />}>
          <Table
            rows={d.rows}
            rowKey={(r: any) => r.productKey}
            empty={t('marketplace.adsConsole.noProductRows')}
            cols={[
              {
                key: 'name',
                label: t('marketplace.adsConsole.cols.product'),
                render: (r: any) => (
                  <span className="block max-w-[16rem]">
                    <span className="block truncate" title={r.name ?? r.productKey}>{r.name ?? r.productKey}</span>
                    <span className="block truncate text-xs text-foreground-muted">
                      {r.sku ?? r.styleId}
                      {!r.matched && ` · ${t('marketplace.adsConsole.notMatched')}`}
                    </span>
                  </span>
                ),
              },
              {
                key: 'stock',
                label: t('marketplace.adsConsole.cols.stock'),
                render: (r: any) => (r.stockStatus ? <Badge tone={/out/i.test(r.stockStatus) ? 'red' : /low/i.test(r.stockStatus) ? 'amber' : 'green'}>{r.stockStatus}</Badge> : '-'),
              },
              ...kpiCols(t),
              {
                key: 'profit',
                label: t('marketplace.adsConsole.cols.profit'),
                num: true,
                render: (r: any) =>
                  r.profitAfterAds == null ? (
                    <span className="text-xs text-foreground-muted">{r.matched ? t('marketplace.adsConsole.noCost') : '-'}</span>
                  ) : (
                    <span className={r.profitAfterAds < 0 ? 'text-red-500' : ''}>{money(r.profitAfterAds)}</span>
                  ),
                sort: (r: any) => r.profitAfterAds ?? -1e12,
              },
            ]}
          />
          <p className="mt-3 text-xs text-foreground-muted">{t('marketplace.adsConsole.profitNote')}</p>
        </Section>
      )
    default:
      return null
  }
}

const FIELDS = AD_FIELDS.map(f => ({ key: f.key, label: f.label, required: f.required, hint: f.hint }))

function ImportTab({ channel, canWrite, onDone }: { channel: AdsChannel; canWrite: boolean; onDone: () => void }) {
  const t = useTranslations('admin.marketing')
  const info = INFO[channel]
  const toast = useActionToast()
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<PreviewResult | null>(null)
  const [mapping, setMapping] = useState<Record<string, string | null>>({})
  const [period, setPeriod] = useState({ from: '', to: '' })
  const [allowErrors, setAllowErrors] = useState(false)
  const [busy, setBusy] = useState<'preview' | 'commit' | null>(null)
  const [problems, setProblems] = useState<string[]>([])
  const [history, setHistory] = useState<any[] | null>(null)
  const seq = useRef(0)

  const loadHistory = useCallback(() => {
    api(`${info.api}/console?tab=imports`).then(r => setHistory(r.ok ? r.data.data.rows : []))
  }, [info.api])
  useEffect(() => {
    loadHistory()
  }, [loadHistory])

  const form = (f: File, m: Record<string, string | null> | null, p: { from: string; to: string }) => {
    const fd = new FormData()
    fd.append('file', f)
    if (m) fd.append('mapping', JSON.stringify(m))
    if (p.from && p.to) {
      fd.append('from', p.from)
      fd.append('to', p.to)
    }
    return fd
  }

  async function runPreview(f: File, m: Record<string, string | null> | null, p: { from: string; to: string }) {
    const id = ++seq.current
    setBusy('preview')
    setProblems([])
    const r = await api<{ data: PreviewResult }>(`${info.api}/import?step=preview`, { method: 'POST', body: form(f, m, p) })
    if (id !== seq.current) return
    setBusy(null)
    if (!r.ok) {
      setPreview(null)
      setProblems([r.data.error || t('marketplace.common.readReportFailed')])
      return
    }
    const pv = r.data.data
    setPreview(pv)
    setMapping(Object.fromEntries(FIELDS.map(x => [x.key, pv.mapping[x.key as keyof typeof pv.mapping] ?? null])))
    if (pv.range && !(p.from && p.to)) setPeriod(pv.range)
    setAllowErrors(false)
  }

  function choose(f: File | null) {
    setFile(f)
    setPreview(null)
    setPeriod({ from: '', to: '' })
    if (f) runPreview(f, null, { from: '', to: '' })
  }

  function reset() {
    seq.current++
    setFile(null)
    setPreview(null)
    setProblems([])
    setPeriod({ from: '', to: '' })
    setBusy(null)
    if (inputRef.current) inputRef.current.value = ''
  }

  async function commit() {
    if (!file || !preview) return
    setBusy('commit')
    setProblems([])
    const fd = form(file, mapping, period)
    if (allowErrors) fd.append('allowErrors', 'true')
    const r = await api(`${info.api}/import?step=commit`, { method: 'POST', body: fd })
    setBusy(null)
    if (!r.ok || !r.data.ok) {
      setProblems(r.data.problems?.length ? r.data.problems : [r.data.error || t('marketplace.adsConsole.importFailed')])
      return
    }
    const res = r.data.result
    const done = { rows: count(res.rows), from: res.range.from, to: res.range.to }
    toast.result({
      ok: true,
      text: res.replaced ? t('marketplace.adsConsole.importedReplacing', { ...done, replaced: count(res.replaced) }) : t('marketplace.adsConsole.imported', done),
    })
    reset()
    loadHistory()
    onDone()
  }

  const pv = preview
  const canCommit = !!pv && !pv.problems.length && pv.rowCount > 0 && (!pv.errorCount || allowErrors) && busy === null

  return (
    <div className="space-y-5 max-md:space-y-4">
      {canWrite ? (
        <Section
          title={t('marketplace.adsConsole.importReport')}
          action={
            file && (
              <button type="button" className={btnGhost} onClick={reset} aria-label={t('marketplace.adsConsole.startOver')} title={t('marketplace.adsConsole.startOver')}>
                <X className="w-4 h-4" /> <span className="hidden sm:inline">{t('marketplace.adsConsole.startOver')}</span>
              </button>
            )
          }
        >
          {!file ? (
            <div className="space-y-3">
              <p className="text-sm text-foreground-muted">
                {t('marketplace.adsConsole.howTo', { portal: portalName(t, channel) })}
              </p>
              {info.unknownFormat && <p className="text-xs text-foreground-muted">{t('marketplace.adsConsole.ajioNote')}</p>}
              <label data-tour="marketplaceAds.import" className={`${btnPrimary} cursor-pointer w-fit`}>
                <Upload className="w-4 h-4" /> {t('marketplace.adsConsole.chooseFile')}
                <input ref={inputRef} type="file" accept=".csv,.tsv,.txt,.xlsx,.xls" className="sr-only" onChange={e => choose(e.target.files?.[0] ?? null)} />
              </label>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <FileSpreadsheet className="w-4 h-4 shrink-0 text-foreground-muted" />
                <span className="min-w-0 break-all font-medium">{file.name}</span>
                {pv && <Badge tone="blue">{pv.kind === 'product' ? t('marketplace.adsConsole.productReport') : t('marketplace.adsConsole.campaignReport')}</Badge>}
                {busy === 'preview' && <span className="text-xs text-foreground-muted">{t('marketplace.adsConsole.reading')}</span>}
              </div>
              {pv && (
                <p className="text-xs text-foreground-muted">
                  {t('marketplace.adsConsole.sheetInfo', { sheet: pv.sheet, row: String(pv.headerRow) })}{' '}
                  {pv.mappingSource === 'saved' ? t('marketplace.adsConsole.mappedSaved') : pv.mappingSource === 'suggested' ? t('marketplace.adsConsole.mappedSuggested') : ''}
                </p>
              )}
              {problems.length > 0 && (
                <Banner ok={false}>
                  {problems.map(p => (
                    <p key={p}>{p}</p>
                  ))}
                </Banner>
              )}
              {pv && (
                <>
                  <ColumnMapper
                    fields={localizedFields(t, 'ads', FIELDS)}
                    headers={pv.headers}
                    value={mapping}
                    samples={pv.samples}
                    disabled={busy === 'commit'}
                    onChange={next => {
                      setMapping(next)
                      if (file) runPreview(file, next, pv.hasDate || next.date ? { from: '', to: '' } : period)
                    }}
                  />
                  {pv.problems.length > 0 && (
                    <Banner ok={false}>
                      {pv.problems.map(p => (
                        <p key={p}>{p}</p>
                      ))}
                    </Banner>
                  )}
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-foreground-secondary">
                      {pv.hasDate ? t('marketplace.adsConsole.periodReplace') : t('marketplace.adsConsole.periodPick')}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <DatePicker
                        aria-label={t('marketplace.adsConsole.from')}
                        value={period.from}
                        max={period.to || undefined}
                        onChange={v => {
                          const next = { ...period, from: v }
                          setPeriod(next)
                          if (next.from && next.to) runPreview(file, mapping, next)
                        }}
                      />
                      <span className="text-foreground-muted">{t('marketplace.adsConsole.toWord')}</span>
                      <DatePicker
                        aria-label={t('marketplace.adsConsole.to')}
                        value={period.to}
                        min={period.from || undefined}
                        onChange={v => {
                          const next = { ...period, to: v }
                          setPeriod(next)
                          if (next.from && next.to) runPreview(file, mapping, next)
                        }}
                      />
                    </div>
                  </div>
                  {!pv.problems.length && (
                    <>
                      {/* The imported report's dates, once known. */}
                      <WidgetArea area={`marketplace.${channel}.ads.kpis_2`} period={period.from && period.to ? period : null}>
                        <Kpi label={t('marketplace.adsConsole.cols.rows')} value={count(pv.rowCount)} sub={pv.skipped ? t('marketplace.adsConsole.totalSkipped', { count: count(pv.skipped) }) : undefined} />
                        <Kpi label={t('marketplace.adsConsole.cols.spend')} value={money(pv.totals.cost)} />
                        <Kpi label={t('marketplace.adsConsole.cols.adSales')} value={money(pv.totals.sales)} />
                        <Kpi label="ACoS" value={pct(pv.totals.acos)} />
                        <Kpi
                          label={t('marketplace.adsConsole.replaces')}
                          value={pv.range ? t('marketplace.adsConsole.range', { from: pv.range.from, to: pv.range.to }) : '-'}
                          sub={pv.existingRows ? t('marketplace.adsConsole.rowsThere', { count: count(pv.existingRows) }) : t('marketplace.adsConsole.noneThere')}
                        />
                      </WidgetArea>
                      <Table
                        rows={pv.rows}
                        rowKey={(r: any) => String(r.line)}
                        empty={t('marketplace.adsConsole.noRowsToImport')}
                        titleKey="what"
                        cols={[
                          { key: 'line', label: t('marketplace.adsConsole.cols.row'), num: true, render: (r: any) => r.line },
                          { key: 'date', label: t('marketplace.adsConsole.cols.date'), render: (r: any) => r.date },
                          {
                            key: 'what',
                            label: pv.kind === 'product' ? t('marketplace.adsConsole.cols.product') : t('marketplace.adsConsole.cols.campaign'),
                            render: (r: any) => (
                              <span className="block max-w-[14rem] truncate">
                                {pv.kind === 'product' ? `${r.productKey}${r.productName ? ` · ${r.productName}` : ''}` : `${r.campaignName ?? r.campaignId}${r.adGroup ? ` / ${r.adGroup}` : ''}`}
                              </span>
                            ),
                          },
                          { key: 'impr', label: t('marketplace.adsConsole.cols.impr'), num: true, render: (r: any) => count(r.impressions) },
                          { key: 'clicks', label: t('marketplace.adsConsole.cols.clicks'), num: true, render: (r: any) => count(r.clicks) },
                          { key: 'spend', label: t('marketplace.adsConsole.cols.spend'), num: true, render: (r: any) => money(r.spend, 2) },
                          { key: 'orders', label: t('marketplace.adsConsole.cols.orders'), num: true, render: (r: any) => count(r.orders) },
                          { key: 'units', label: t('marketplace.adsConsole.cols.units'), num: true, render: (r: any) => count(r.units) },
                          { key: 'sales', label: t('marketplace.adsConsole.cols.sales'), num: true, render: (r: any) => money(r.sales, 2) },
                        ]}
                      />
                      {pv.rowCount > pv.rows.length && <p className="text-xs text-foreground-muted">{t('marketplace.adsConsole.showingFirst', { shown: String(pv.rows.length), total: count(pv.rowCount) })}</p>}
                    </>
                  )}
                  {pv.errorCount > 0 && (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 space-y-2">
                      <p className="text-sm font-medium">
                        {t('marketplace.adsConsole.rowProblems', { count: pv.errorCount, shown: count(pv.errorCount) })}
                      </p>
                      <ul className="max-h-48 overflow-y-auto space-y-0.5 text-xs text-foreground-muted">
                        {pv.errors.map(e => (
                          <li key={e.line}>
                            {t('marketplace.adsConsole.rowError', { line: String(e.line), message: e.message })}
                          </li>
                        ))}
                      </ul>
                      <label className="flex items-start gap-2 text-sm">
                        <input type="checkbox" className="mt-1" checked={allowErrors} onChange={e => setAllowErrors(e.target.checked)} />
                        <span>{t('marketplace.adsConsole.leaveOut')}</span>
                      </label>
                    </div>
                  )}
                  <button type="button" className={btnPrimary} disabled={!canCommit} onClick={commit}>
                    {busy === 'commit' ? t('marketplace.adsConsole.importing') : t('marketplace.adsConsole.importRows', { count: pv.rowCount, shown: count(pv.rowCount) })}
                  </button>
                </>
              )}
            </div>
          )}
        </Section>
      ) : (
        <p className="text-sm text-foreground-muted">{t('marketplace.adsConsole.needsAccess', { channel: info.title })}</p>
      )}
      <Section title={t('marketplace.adsConsole.historyTitle')}>
        {!history ? (
          <LoadingTable bare columns={importHistoryColumns(t)} rows={4} />
        ) : (
          <Table
            rows={history}
            rowKey={(r: any) => r.id}
            empty={t('marketplace.adsConsole.nothingImported')}
            cols={[
              { key: 'when', label: t('marketplace.adsConsole.history.imported'), render: (r: any) => when(r.imported_at), sort: (r: any) => r.imported_at, sortType: 'date' },
              { key: 'file', label: t('marketplace.adsConsole.history.file'), render: (r: any) => <span className="block max-w-[14rem] truncate" title={r.file_name ?? ''}>{r.file_name ?? '-'}</span> },
              { key: 'kind', label: t('marketplace.adsConsole.history.kind'), render: (r: any) => (r.kind === 'product' ? t('marketplace.adsConsole.tabs.products') : t('marketplace.adsConsole.tabs.campaigns')) },
              { key: 'period', label: t('marketplace.adsConsole.history.period'), render: (r: any) => t('marketplace.adsConsole.range', { from: r.date_from, to: r.date_to }) },
              { key: 'rows', label: t('marketplace.adsConsole.history.rows'), num: true, render: (r: any) => count(r.row_count), sort: (r: any) => r.row_count },
              { key: 'replaced', label: t('marketplace.adsConsole.history.replaced'), num: true, render: (r: any) => count(r.replaced_count) },
              { key: 'spend', label: t('marketplace.adsConsole.history.spend'), num: true, render: (r: any) => money(r.totals?.cost) },
              { key: 'by', label: t('marketplace.adsConsole.history.by'), render: (r: any) => r.imported_by_email ?? '-' },
            ]}
          />
        )}
      </Section>
    </div>
  )
}
