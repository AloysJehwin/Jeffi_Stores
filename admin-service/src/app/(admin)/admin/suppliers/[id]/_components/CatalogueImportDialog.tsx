'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { Dialog } from '@/components/admin/kit/dialog'
import { Badge } from '@/components/admin/kit/core'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { FileButton, FormButton } from '@/components/admin/kit/form'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { Tone } from '@/components/admin/kit/tones'
import type { PlannedLine } from '@/lib/purchasing/catalogue-import'
import Ltr from '@/components/ui/Ltr'

type Preview = { planned: PlannedLine[]; counts: { new: number; update: number; same: number; error: number } }

const TONE: Record<PlannedLine['status'], Tone> = { new: 'green', update: 'blue', same: 'muted', error: 'red' }
// i18n-keys: admin.commerce.suppliers.catalogue.fields.*
const FIELD: Record<string, string> = {
  unit_cost: 'suppliers.catalogue.fields.unitCost',
  list_price: 'productSuppliers.listPrice',
  discount_pct: 'productSuppliers.discount',
  gst_inclusive: 'suppliers.catalogue.fields.gst',
  purchase_unit: 'suppliers.catalogue.fields.purchaseUnit',
  purchase_unit_factor: 'suppliers.catalogue.fields.factor',
  moq: 'suppliers.catalogue.fields.moq',
  lead_time_days: 'suppliers.catalogue.fields.leadDays',
  is_preferred: 'suppliers.catalogue.fields.preferred',
  notes: 'suppliers.catalogue.fields.notes',
  supplier_sku: 'suppliers.catalogue.fields.supplierSku',
}
const MATCH_ERRORS = new Set(['noMatch', 'ambiguous', 'duplicate', 'noCost'])

/** A supplier's price list as CSV: matched by their code or our SKU, previewed line by line, then imported. */
export default function CatalogueImportDialog({
  supplierId,
  open,
  onClose,
  onDone,
}: {
  supplierId: string
  open: boolean
  onClose: () => void
  onDone: () => void
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const fmt = useStoreFormatters()
  const india = useStoreIsIndia()
  const toast = useActionToast()
  // The preview POSTs too, so reading a file needs inventory:write like the import route.
  const canWrite = useCanWrite('inventory')
  const [csv, setCsv] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState<'preview' | 'apply' | null>(null)

  useEffect(() => {
    if (open) return
    setCsv('')
    setPreview(null)
    setProblem(null)
  }, [open])

  async function send(text: string, apply: boolean) {
    const res = await fetch(`/api/admin/suppliers/${supplierId}/catalogue/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ csv: text, apply }),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(j.error || t('suppliers.catalogue.import.failed'))
    return j
  }

  async function pickFile(file: File | undefined) {
    setPreview(null)
    setProblem(null)
    if (!file) return
    setBusy('preview')
    try {
      const text = await file.text()
      setCsv(text)
      setPreview(await send(text, false))
    } catch (e: any) {
      setProblem(e?.message || t('suppliers.catalogue.import.failed'))
    } finally {
      setBusy(null)
    }
  }

  async function apply() {
    setBusy('apply')
    try {
      const j = await send(csv, true)
      toast.success(t('suppliers.catalogue.import.done', { added: j.added ?? 0, updated: j.updated ?? 0 }))
      onDone()
      onClose()
    } catch (e: any) {
      toast.error(e?.message || t('suppliers.catalogue.import.failed'))
    } finally {
      setBusy(null)
    }
  }

  const reason = (p: PlannedLine) =>
    !p.error
      ? null
      : MATCH_ERRORS.has(p.error)
        ? t(`suppliers.catalogue.import.errors.${p.error as 'noMatch' | 'ambiguous' | 'duplicate' | 'noCost'}`)
        : t('suppliers.catalogue.import.badField', { field: FIELD[p.error] ? t(FIELD[p.error]) : p.error })
  const cols: DataCol<PlannedLine>[] = [
    { key: 'line', label: t('suppliers.catalogue.import.colLine'), num: true, sort: p => p.line, render: p => <span className="tabular-nums text-foreground-muted">{p.line}</span> },
    {
      key: 'item',
      label: t('suppliers.catalogue.import.colItem'),
      wrap: true,
      sort: p => p.product_name || p.sku || p.supplier_sku || '',
      render: p => (
        <div className="min-w-0">
          <div className="font-medium text-foreground">{p.product_name || p.supplier_sku || p.sku || '-'}</div>
          {p.leaf_name && <div className="text-xs text-foreground-secondary">{p.leaf_name}</div>}
          <div className="text-xs text-foreground-muted">
            {p.sku && <span className="font-mono"><Ltr>{p.sku}</Ltr></span>}
            {p.supplier_sku && <span className={p.sku ? 'ms-2' : ''}>{t('suppliers.catalogue.supplierCodeShort', { code: p.supplier_sku })}</span>}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      label: t('suppliers.catalogue.import.colStatus'),
      sort: p => p.status,
      // i18n-keys: admin.commerce.suppliers.catalogue.import.status.*
      render: p => <Badge tone={TONE[p.status]}>{t(`suppliers.catalogue.import.status.${p.status}`)}</Badge>,
    },
    {
      key: 'detail',
      label: t('suppliers.catalogue.import.colDetail'),
      wrap: true,
      render: p => {
        if (p.error) return <span className="text-xs text-red-600 dark:text-red-400">{reason(p)}</span>
        const price =
          p.unit_cost == null
            ? ''
            : p.old_unit_cost != null && p.old_unit_cost !== p.unit_cost
              ? t('suppliers.catalogue.import.priceChange', { from: fmt.money(p.old_unit_cost, { fractionDigits: 2 }), to: fmt.money(p.unit_cost, { fractionDigits: 2 }) })
              : fmt.money(p.unit_cost, { fractionDigits: 2 })
        const changed = p.status === 'update' ? p.changes.filter(k => k !== 'unit_cost').map(k => (FIELD[k] ? t(FIELD[k]) : k)) : []
        return (
          <span className="text-xs text-foreground-secondary">
            {[price, changed.length ? t('suppliers.catalogue.import.alsoChanged', { fields: changed.join(', ') }) : ''].filter(Boolean).join(' · ')}
          </span>
        )
      },
    },
  ]

  const changes = preview ? preview.counts.new + preview.counts.update : 0
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      title={t('suppliers.catalogue.import.title')}
      description={t('suppliers.catalogue.import.hint')}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>
            {tc('actions.cancel')}
          </FormButton>
          <FormButton type="button" onClick={apply} disabled={!canWrite || !changes || busy !== null} pending={busy === 'apply'}>
            {t('suppliers.catalogue.import.apply', { count: changes })}
          </FormButton>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <FileButton
            aria-label={t('suppliers.catalogue.import.file')}
            label={t('suppliers.catalogue.import.choose')}
            accept=".csv,text/csv"
            showName
            disabled={!canWrite || busy !== null}
            onFile={pickFile}
          />
          <a href={`/api/admin/suppliers/${supplierId}/catalogue?format=csv`} className="text-xs font-semibold text-accent-500 hover:underline">
            {t('suppliers.catalogue.import.template')}
          </a>
        </div>
        <p className="text-xs text-foreground-muted">{india ? t('suppliers.catalogue.import.columns') : t('suppliers.catalogue.import.abroad.columns')}</p>
        {problem && <p className="text-sm text-red-600 dark:text-red-400">{problem}</p>}
        {busy === 'preview' && <p className="text-sm text-foreground-muted">{t('suppliers.catalogue.import.reading')}</p>}
        {preview && (
          <>
            <div className="flex flex-wrap gap-2">
              {(['new', 'update', 'same', 'error'] as const).map(k => (
                <Badge key={k} tone={TONE[k]}>{t(`suppliers.catalogue.import.counts.${k}`, { count: preview.counts[k] })}</Badge>
              ))}
            </div>
            <DataTable bare paged sortNs="imp" rows={preview.planned} cols={cols} rowKey={p => String(p.line)} empty={t('suppliers.catalogue.import.noLines')} />
          </>
        )}
      </div>
    </Dialog>
  )
}
