'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { FormButton, api, useActionToast } from '@/components/admin/kit'
import type { SheetPreview } from '@/lib/gtin-sync/sheet'

interface Upload {
  headers: string[]
  suggested: { part?: string; sku?: string; ean?: string }
  rows: Record<string, unknown>[]
}

const NONE = ''

/** The brand EAN sheet: upload, pick the part-number (or SKU) and EAN columns, preview the matches, apply. */
export default function SheetImport({ onApplied }: { onApplied: () => void }) {
  const t = useTranslations('admin.commerce')
  const toast = useActionToast()
  const [up, setUp] = useState<Upload | null>(null)
  const [cols, setCols] = useState({ part: NONE, sku: NONE, ean: NONE })
  const [preview, setPreview] = useState<SheetPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const base = '/api/admin/products/barcodes/import'

  async function upload(file: File) {
    setBusy(true)
    const form = new FormData()
    form.set('file', file)
    const r = await api<Upload>(base, { method: 'POST', body: form })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error || t('barcodes.failed'))
    setUp(r.data)
    setPreview(null)
    setCols({ part: r.data.suggested.part ?? NONE, sku: r.data.suggested.sku ?? NONE, ean: r.data.suggested.ean ?? NONE })
  }

  const rows = () => (up?.rows ?? []).map(r => ({ part: cols.part ? r[cols.part] : null, sku: cols.sku ? r[cols.sku] : null, ean: cols.ean ? r[cols.ean] : null }))

  async function run(action: 'preview' | 'apply') {
    setBusy(true)
    const r = await api<any>(base, { method: 'POST', json: { action, rows: rows() } })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error || t('barcodes.failed'))
    if (action === 'preview') return setPreview(r.data.preview)
    toast.success(t('barcodes.sheet.applied', { applied: formatNumber(r.data.applied), skipped: formatNumber(r.data.skipped) }))
    setUp(null)
    setPreview(null)
    onApplied()
  }

  const opts = (blank: boolean) => [...(blank ? [{ value: NONE, label: t('barcodes.sheet.none') }] : []), ...(up?.headers ?? []).map(h => ({ value: h, label: h }))]
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-foreground">{t('barcodes.sheet.title')}</h3>
      <p className="text-xs text-foreground-muted">{t('barcodes.sheet.hint')}</p>
      <input type="file" accept=".xlsx,.xls,.csv" aria-label={t('barcodes.sheet.file')} disabled={busy} onChange={e => e.target.files?.[0] && upload(e.target.files[0])} className="text-sm" />
      {up && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <AdminSelect label={t('barcodes.sheet.part')} value={cols.part} options={opts(true)} onChange={v => setCols(c => ({ ...c, part: v }))} />
            <AdminSelect label={t('barcodes.sheet.sku')} value={cols.sku} options={opts(true)} onChange={v => setCols(c => ({ ...c, sku: v }))} />
            <AdminSelect label={t('barcodes.sheet.ean')} value={cols.ean} options={opts(false)} onChange={v => setCols(c => ({ ...c, ean: v }))} />
          </div>
          <FormButton type="button" variant="secondary" disabled={busy || !cols.ean || (!cols.part && !cols.sku)} onClick={() => run('preview')}>
            {t('barcodes.sheet.preview')}
          </FormButton>
        </>
      )}
      {preview && (
        <div className="space-y-2 text-sm">
          <p>
            {t('barcodes.sheet.counts', {
              total: formatNumber(preview.total),
              matched: formatNumber(preview.matched.length),
              invalid: formatNumber(preview.invalid.length),
              duplicates: formatNumber(preview.duplicates.length),
              taken: formatNumber(preview.taken.length),
              ambiguous: formatNumber(preview.ambiguous.length),
              notFound: formatNumber(preview.notFound.length),
            })}
          </p>
          <ul className="space-y-0.5 text-xs text-foreground-muted">
            {preview.matched.slice(0, 10).map(m => (
              <li key={m.row}>{[m.unit.productName, m.unit.label, m.unit.sku, m.ean].filter(Boolean).join(' · ')}</li>
            ))}
          </ul>
          <FormButton type="button" disabled={busy || !preview.matched.length} onClick={() => run('apply')}>
            {t('barcodes.sheet.apply', { n: formatNumber(preview.matched.length) })}
          </FormButton>
        </div>
      )}
    </div>
  )
}
