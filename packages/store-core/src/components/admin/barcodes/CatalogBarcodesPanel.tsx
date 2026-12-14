'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { Badge, FormButton, api, useActionToast } from '@/components/admin/kit'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { BrandCoverage, UndecidedPrefix } from '@/lib/gtin-sync/coverage'
import type { RunRow } from '@/lib/gtin-sync/types'
import PrefixDecisions from './PrefixDecisions'
import SheetImport from './SheetImport'

interface Payload {
  brands: BrandCoverage[]
  run: RunRow | null
  prefixes: UndecidedPrefix[]
}

// i18n-keys: admin.commerce.barcodes.run.status.* admin.commerce.barcodes.source.*
const ACTIVE = ['queued', 'running']
const TONE = { queued: 'blue', running: 'blue', paused: 'amber', done: 'green', failed: 'red' } as const

/** Barcodes for the whole catalogue: coverage per brand, the sync run, prefix decisions and the brand EAN sheet. */
export default function CatalogBarcodesPanel() {
  const t = useTranslations('admin.commerce')
  const canWrite = useCanWrite('products:write')
  const toast = useActionToast()
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState(false)
  const [brandId, setBrandId] = useState('')
  const [busy, setBusy] = useState(false)
  const base = '/api/admin/products/barcodes'

  const load = useCallback(async () => {
    const r = await api<Payload>(base)
    if (r.ok) setData(r.data)
    else setError(true)
  }, [])
  useEffect(() => {
    load()
  }, [load])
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

  if (error) return <p className="text-sm text-foreground-muted">{t('barcodes.failed')}</p>
  if (!data) return <p className="text-sm text-foreground-muted">{t('barcodes.loading')}</p>
  const run = data.run
  const n = (v: number) => formatNumber(v)
  return (
    <div className="space-y-5 rounded-xl border border-border-default bg-surface-elevated p-4">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-foreground-muted">
              <th className="py-1.5 pr-3 font-medium">{t('barcodes.coverage.brand')}</th>
              <th className="py-1.5 pr-3 text-right font-medium">{t('barcodes.coverage.units')}</th>
              <th className="py-1.5 pr-3 text-right font-medium">{t('barcodes.coverage.withGtin')}</th>
              <th className="py-1.5 pr-3 text-right font-medium">{t('barcodes.coverage.withAsin')}</th>
              <th className="py-1.5 font-medium">{t('barcodes.coverage.bySource')}</th>
            </tr>
          </thead>
          <tbody>
            {data.brands.map(b => (
              <tr key={b.brandId ?? 'none'} className="border-t border-border-default">
                <td className="py-1.5 pr-3">{b.brand ?? t('barcodes.coverage.noBrand')}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{n(b.units)}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{n(b.withGtin)}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{n(b.withAsin)}</td>
                <td className="py-1.5 text-xs text-foreground-muted">
                  {(['amazon', 'brand_sheet', 'scan', 'manual', 'unknown'] as const)
                    .filter(k => b.bySource[k])
                    .map(k => `${t(`barcodes.source.${k}`)} ${n(b.bySource[k])}`)
                    .join(' · ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-2">
        {canWrite && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-64">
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
        {run && (
          <div className="space-y-2 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <Badge tone={TONE[run.status]}>{t(`barcodes.run.status.${run.status}`)}</Badge>
              <span>{t(run.mode === 'dry_run' ? 'barcodes.run.modeDry' : 'barcodes.run.modeApply')}</span>
              <span className="text-foreground-muted">{t('barcodes.run.progress', { done: n(run.processed), total: n(run.total) })}</span>
            </p>
            {run.error && <p className="text-xs text-red-600">{run.error}</p>}
            {Object.keys(run.counts).length > 0 && (
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-foreground-muted">
                    <th className="py-1 pr-3 font-medium">{t('barcodes.coverage.brand')}</th>
                    <th className="py-1 pr-3 text-right font-medium">{t('barcodes.report.units')}</th>
                    <th className="py-1 pr-3 text-right font-medium">{t('barcodes.report.safe')}</th>
                    <th className="py-1 pr-3 text-right font-medium">{t('barcodes.report.review')}</th>
                    <th className="py-1 pr-3 text-right font-medium">{t('barcodes.report.notFound')}</th>
                    <th className="py-1 text-right font-medium">{t('barcodes.report.errors')}</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(run.counts).map(([k, c]) => (
                    <tr key={k} className="border-t border-border-default">
                      <td className="py-1 pr-3">{c.brand ?? t('barcodes.coverage.noBrand')}</td>
                      <td className="py-1 pr-3 text-right tabular-nums">{n(c.units)}</td>
                      <td className="py-1 pr-3 text-right tabular-nums">{n(c.safe)}</td>
                      <td className="py-1 pr-3 text-right tabular-nums">{n(c.review)}</td>
                      <td className="py-1 pr-3 text-right tabular-nums">{n(c.notFound)}</td>
                      <td className="py-1 text-right tabular-nums">{n(c.errors)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      <PrefixDecisions prefixes={data.prefixes} canWrite={canWrite} onDecide={decide} />
      {canWrite && <SheetImport onApplied={load} />}
    </div>
  )
}
