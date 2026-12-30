'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { Search } from 'lucide-react'
import { formatDate, formatNumber, formatPercent } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { Badge, ErrorState, FormButton, Kpi, SegmentedControl, Sk, api, useActionToast } from '@/components/admin/kit'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { BrandCoverage, UndecidedPrefix } from '@/lib/gtin-sync/coverage'
import type { BrandCounts, RunRow } from '@/lib/gtin-sync/types'
import PrefixDecisions from './PrefixDecisions'
import SheetImport from './SheetImport'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

interface Payload {
  brands: BrandCoverage[]
  run: RunRow | null
  prefixes: UndecidedPrefix[]
}

// i18n-keys: admin.commerce.barcodes.run.status.* admin.commerce.barcodes.source.*
const ACTIVE = ['queued', 'running']
const TONE = { queued: 'blue', running: 'blue', paused: 'amber', done: 'green', failed: 'red' } as const
const SOURCES = [
  ['amazon', 'bg-sky-500'],
  ['brand_sheet', 'bg-violet-500'],
  ['scan', 'bg-teal-500'],
  ['manual', 'bg-amber-500'],
  ['unknown', 'bg-gray-400'],
] as const
const OUTCOMES = [
  ['safe', 'bg-green-500', 'green'],
  ['review', 'bg-amber-500', 'amber'],
  ['notFound', 'bg-gray-400', 'muted'],
  ['errors', 'bg-red-500', 'red'],
] as const

interface Seg {
  key: string
  label: string
  value: number
  cls: string
}

/** A bar split into proportional segments (min 2% so a small one stays visible) plus a legend with counts. */
function SegBar({ segs, total, legend = true }: { segs: Seg[]; total: number; legend?: boolean }) {
  const shown = segs.filter(s => s.value > 0)
  return (
    <div className="space-y-2">
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-secondary" role="img" aria-label={shown.map(s => `${s.label} ${formatNumber(s.value)}`).join(', ')}>
        {total > 0 && shown.map(s => <span key={s.key} className={`h-full ${s.cls}`} style={{ width: `${Math.max(2, (s.value / total) * 100)}%` }} />)}
      </div>
      {legend && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground-secondary">
          {segs.map(s => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${s.cls}`} />
              {s.label}
              <span className="font-semibold tabular-nums text-foreground">{formatNumber(s.value)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Loading() {
  return (
    <div className="space-y-5 max-md:space-y-4" aria-busy>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map(i => (
          <Sk key={i} className="h-20 rounded-xl" />
        ))}
      </div>
      <Sk className="h-3 w-full rounded-full" />
      <Sk className="h-32 w-full rounded-xl" />
      <Sk className="h-48 w-full rounded-xl" />
    </div>
  )
}

/** Barcodes for the whole catalogue, results first: coverage, the last Amazon sync, per-brand match, prefix decisions and the brand EAN sheet. */
export default function CatalogBarcodesPanel() {
  const t = useTranslations('admin.commerce')
  const locale = useLocale()
  const region = useStoreConfig().region
  const canWrite = useCanWrite('products:write')
  const toast = useActionToast()
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState(false)
  const [brandId, setBrandId] = useState('')
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState<'overview' | 'prefixes' | 'sheet'>('overview')
  const [q, setQ] = useState('')
  const base = '/api/admin/products/barcodes'

  const load = useCallback(async (quiet = false) => {
    const r = await api<Payload>(base)
    if (r.ok) {
      setData(r.data)
      setError(false)
    } else if (!quiet) setError(true)
  }, [])
  useEffect(() => {
    load()
  }, [load])
  useLiveRefresh(() => void load(true).catch(() => {}))
  const active = !!data?.run && ACTIVE.includes(data.run.status)
  useEffect(() => {
    if (!active) return
    const h = setInterval(load, 5000)
    return () => clearInterval(h)
  }, [active, load])

  const brandOptions = useMemo(
    () => [{ value: '', label: t('barcodes.run.allBrands') }, ...(data?.brands ?? []).filter(b => b.brandId).map(b => ({ value: b.brandId!, label: b.brand ?? '' }))],
    [data, t]
  )
  const totals = useMemo(() => {
    const z = { units: 0, withGtin: 0, withAsin: 0, bySource: { amazon: 0, brand_sheet: 0, scan: 0, manual: 0, unknown: 0 } }
    for (const b of data?.brands ?? []) {
      z.units += b.units
      z.withGtin += b.withGtin
      z.withAsin += b.withAsin
      for (const [k] of SOURCES) z.bySource[k] += b.bySource[k]
    }
    return z
  }, [data])
  const brands = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return [...(data?.brands ?? [])].sort((a, b) => b.units - a.units).filter(b => !needle || (b.brand ?? t('barcodes.coverage.noBrand')).toLowerCase().includes(needle))
  }, [data, q, t])

  async function start(mode: 'dry_run' | 'apply') {
    setBusy(true)
    const r = await api<any>(base, { method: 'POST', json: { mode, brandId: brandId || undefined } })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error || t('barcodes.failed'))
    toast.success(t('barcodes.run.started'))
    await load()
  }
  async function toggle(run: RunRow) {
    const r = await api<any>(base, { method: 'PATCH', json: { runId: run.id, action: run.status === 'paused' ? 'resume' : 'pause' } })
    if (!r.ok) return toast.error(r.data.error || t('barcodes.failed'))
    await load()
  }
  async function decide(p: UndecidedPrefix, status: 'trusted' | 'rejected') {
    const r = await api<any>(`${base}/prefixes`, { method: 'PUT', json: { brandId: p.brandId, prefix: p.prefix, status } })
    if (!r.ok) return toast.error(r.data.error || t('barcodes.failed'))
    toast.success(t(status === 'trusted' ? 'barcodes.prefix.trusted' : 'barcodes.prefix.rejected'))
    await load()
  }

  if (error && !data) return <ErrorState bare title={t('barcodes.failed')} actionNode={<FormButton type="button" variant="secondary" onClick={() => load()}>{t('barcodes.retry')}</FormButton>} />
  if (!data) return <Loading />

  const run = data.run
  const n = (v: number) => formatNumber(v)
  const pctOf = (v: number, of: number) => (of > 0 ? formatPercent(v / of, 0) : '-')
  const missing = totals.units - totals.withGtin
  const sum = (k: 'safe' | 'review' | 'notFound' | 'errors') => Object.values(run?.counts ?? {}).reduce((a, c) => a + c[k], 0)
  const matchedTotal = run ? OUTCOMES.reduce((a, [k]) => a + sum(k), 0) : 0
  const runCounts = (b: BrandCoverage): BrandCounts | undefined => (b.brandId && run ? run.counts[b.brandId] : undefined)
  const canRun = canWrite
  const tabs = [
    { value: 'overview' as const, label: t('barcodes.tab.overview') },
    { value: 'prefixes' as const, label: (
      <span className="inline-flex items-center gap-1.5">
        {t('barcodes.tab.prefixes')}
        {data.prefixes.length > 0 && <Badge tone="amber">{n(data.prefixes.length)}</Badge>}
      </span>
    ) },
    ...(canWrite ? [{ value: 'sheet' as const, label: t('barcodes.tab.sheet') }] : []),
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <SegmentedControl options={tabs} value={tab} onChange={setTab} ariaLabel={t('barcodes.title')} />

      {tab === 'overview' && (
        <>
          <WidgetArea area="products.barcodes.kpis" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label={t('barcodes.kpi.units')} value={n(totals.units)} />
            <Kpi label={t('barcodes.kpi.withGtin')} value={n(totals.withGtin)} sub={pctOf(totals.withGtin, totals.units)} />
            <Kpi label={t('barcodes.kpi.withAsin')} value={n(totals.withAsin)} sub={pctOf(totals.withAsin, totals.units)} />
            <Kpi label={t('barcodes.kpi.missing')} value={n(missing)} sub={pctOf(missing, totals.units)} highlight={missing > 0} />
          </WidgetArea>

          <section className="space-y-2 rounded-xl border border-border-default p-4">
            <h3 className="text-sm font-semibold text-foreground">{t('barcodes.coverage.bySource')}</h3>
            <SegBar total={totals.units} segs={[...SOURCES.map(([k, cls]) => ({ key: k, label: t(`barcodes.source.${k}`), value: totals.bySource[k], cls })), { key: 'missing', label: t('barcodes.kpi.missing'), value: missing, cls: 'bg-surface-secondary border border-border-default' }]} />
          </section>

          <section className="space-y-3 rounded-xl border border-border-default p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">{t('barcodes.run.title')}</h3>
              {run && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-foreground-muted">
                  <Badge tone={TONE[run.status]}>{t(`barcodes.run.status.${run.status}`)}</Badge>
                  <Badge tone={run.mode === 'dry_run' ? 'muted' : 'blue'}>{t(run.mode === 'dry_run' ? 'barcodes.run.modeDry' : 'barcodes.run.modeApply')}</Badge>
                  <span>{formatDate(run.finishedAt ?? run.createdAt, locale, { dateStyle: 'medium', timeStyle: 'short' }, region?.timeZone, region?.country)}</span>
                </div>
              )}
            </div>
            {run ? (
              <>
                <div className="space-y-1">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-surface-secondary">
                    <div className="h-full bg-accent-500" style={{ width: `${run.total ? Math.min(100, (run.processed / run.total) * 100) : 0}%` }} />
                  </div>
                  <p className="text-xs text-foreground-muted tabular-nums">{t('barcodes.run.progress', { done: n(run.processed), total: n(run.total) })}</p>
                </div>
                <SegBar total={matchedTotal} segs={OUTCOMES.map(([k, cls]) => ({ key: k, label: t(`barcodes.report.${k}`), value: sum(k), cls }))} />
                {run.error && <p className="text-xs text-red-600">{run.error}</p>}
              </>
            ) : (
              <p className="text-sm text-foreground-muted">{t('barcodes.run.none')}</p>
            )}
            {canRun && (
              <div className="flex flex-wrap items-end gap-2 border-t border-border-default pt-3">
                <div className="w-full sm:w-64">
                  <AdminSelect label={t('barcodes.run.brand')} value={brandId} options={brandOptions} onChange={setBrandId} />
                </div>
                <FormButton type="button" variant="secondary" disabled={busy || active} onClick={() => start('dry_run')}>
                  {t('barcodes.run.dry')}
                </FormButton>
                <FormButton type="button" disabled={busy || active} onClick={() => start('apply')}>
                  {t('barcodes.run.apply')}
                </FormButton>
                {run && (run.status === 'running' || run.status === 'queued' || run.status === 'paused') && (
                  <FormButton type="button" variant="secondary" onClick={() => toggle(run)}>
                    {run.status === 'paused' ? t('barcodes.run.resume') : t('barcodes.run.pause')}
                  </FormButton>
                )}
              </div>
            )}
          </section>

          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">{t('barcodes.brands.title')}</h3>
              {data.brands.length > 10 && (
                <label className="relative block w-full sm:w-56">
                  <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-foreground-muted" />
                  <input value={q} onChange={e => setQ(e.target.value)} aria-label={t('barcodes.brands.search')} placeholder={t('barcodes.brands.search')} className="control-md w-full rounded-lg border border-border-default bg-surface-elevated ps-8 pe-2 text-sm" />
                </label>
              )}
            </div>
            <ul className="divide-y divide-border-default rounded-xl border border-border-default">
              {brands.map(b => {
                const c = runCounts(b)
                return (
                  <li key={b.brandId ?? 'none'} className="grid grid-cols-1 gap-2 px-3 py-2.5 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.5fr)_auto] sm:items-center sm:gap-4">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{b.brand ?? t('barcodes.coverage.noBrand')}</p>
                      <p className="text-xs tabular-nums text-foreground-muted">{t('barcodes.brands.units', { n: n(b.units), asin: n(b.withAsin) })}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-secondary" role="img" aria-label={`${t('barcodes.coverage.withGtin')} ${n(b.withGtin)} / ${n(b.units)}`}>
                        <div className="h-full bg-green-500" style={{ width: `${b.units ? (b.withGtin / b.units) * 100 : 0}%` }} />
                      </div>
                      <span className="w-20 shrink-0 text-end text-xs tabular-nums text-foreground-secondary">
                        {n(b.withGtin)} <span className="text-foreground-muted">({pctOf(b.withGtin, b.units)})</span>
                      </span>
                    </div>
                    <div className="flex min-h-5 flex-wrap gap-1 sm:justify-end">
                      {c &&
                        OUTCOMES.filter(([k]) => c[k] > 0).map(([k, , tone]) => (
                          <Badge key={k} tone={tone}>
                            {n(c[k])} {t(`barcodes.report.${k}`)}
                          </Badge>
                        ))}
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        </>
      )}

      {tab === 'prefixes' && (data.prefixes.length ? <PrefixDecisions prefixes={data.prefixes} canWrite={canWrite} onDecide={decide} /> : <p className="text-sm text-foreground-muted">{t('barcodes.prefix.none')}</p>)}
      {tab === 'sheet' && canWrite && <SheetImport onApplied={load} />}
    </div>
  )
}
