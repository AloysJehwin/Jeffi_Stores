'use client'

import { useId, useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import AdminSelect from '@/components/admin/AdminSelect'
import { FormField, NumberInput, TextInput } from '@/components/admin/kit/form'
import SupplierPriceFields, { type SupplierPriceInput } from '@/components/admin/purchasing/SupplierPriceFields'
import { exGstCost } from '@/lib/purchasing/prefill'
import { Trash2, Plus, Star } from 'lucide-react'

export interface SupplierRow extends SupplierPriceInput {
  supplier_id: string
  is_preferred: boolean
  moq?: string
  lead_time_days?: string
  notes?: string
  currency?: string
}

interface Props {
  suppliers: { id: string; name: string }[] // master supplier list
  value: SupplierRow[]
  onChange: (rows: SupplierRow[]) => void
  note?: string
  /** The product's GST rate, and what a piece of this product or option sells for without tax. */
  gstRate?: number | null
  sellingPrice?: string | number | null
}

export function emptySupplierRow(currency: string = DEFAULT_CURRENCY): SupplierRow {
  return {
    supplier_id: '',
    unit_cost: '',
    list_price: '',
    discount_pct: '',
    is_preferred: false,
    moq: '',
    lead_time_days: '',
    notes: '',
    currency,
  }
}

export default function ProductSupplierList({ suppliers, value, onChange, note, gstRate, sellingPrice }: Props) {
  const t = useTranslations('admin.commerce')
  const currency = useStoreConfig().region?.currency ?? DEFAULT_CURRENCY
  const id = useId()
  const rows = value

  // Index of the cheapest row with a valid price → highlighted as "best price".
  const bestIdx = useMemo(() => {
    let idx = -1
    let min = Infinity
    rows.forEach((r, i) => {
      const c = exGstCost(parseFloat(r.unit_cost), r.gst_inclusive, gstRate)
      if (r.unit_cost === '') return
      if (Number.isFinite(c) && c >= 0 && c < min) {
        min = c
        idx = i
      }
    })
    return idx
  }, [rows, gstRate])

  const update = (i: number, patch: Partial<SupplierRow>) => {
    const next = rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r))
    onChange(next)
  }

  const setPreferred = (i: number) => {
    onChange(rows.map((r, idx) => ({ ...r, is_preferred: idx === i })))
  }

  const remove = (i: number) => onChange(rows.filter((_, idx) => idx !== i))
  const add = () => onChange([...rows, emptySupplierRow(currency)])

  // Suppliers already chosen (to disable duplicates in each row's dropdown).
  const chosen = new Set(rows.map(r => r.supplier_id).filter(Boolean))

  return (
    <div>
      <label className="block text-sm font-medium text-foreground-secondary mb-2">{t('productSuppliers.label')}</label>

      {rows.length === 0 ? (
        <p className="text-xs text-foreground-muted mb-2">
          {t('productSuppliers.empty')}
        </p>
      ) : (
        <div className="space-y-2 mb-2">
          {rows.map((row, i) => {
            const isBest = i === bestIdx && parseFloat(row.unit_cost) >= 0 && row.unit_cost !== ''
            return (
              <div
                key={i}
                className={`rounded-lg border p-3 ${isBest ? 'border-accent-400 bg-accent-50 dark:bg-accent-900/20' : 'border-border-secondary bg-surface'}`}
              >
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <AdminSelect
                      sm
                      value={row.supplier_id}
                      placeholder={t('productSuppliers.selectSupplier')}
                      onChange={v => update(i, { supplier_id: v })}
                      options={[
                        { value: '', label: t('productSuppliers.selectSupplier') },
                        ...suppliers.map(s => ({
                          value: s.id,
                          // keep the current row's own supplier selectable; hide others already chosen
                          label: chosen.has(s.id) && s.id !== row.supplier_id ? t('productSuppliers.added', { name: s.name }) : s.name,
                        })),
                      ]}
                    />
                  </div>
                  {isBest && (
                    <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-accent-700 dark:text-accent-300">
                      {t('productSuppliers.bestPrice')}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setPreferred(i)}
                    title={row.is_preferred ? t('productSuppliers.preferred') : t('productSuppliers.setPreferred')}
                    aria-label={row.is_preferred ? t('productSuppliers.preferred') : t('productSuppliers.setPreferred')}
                    className={`inline-flex h-control w-8 shrink-0 items-center justify-center rounded border transition-colors ${row.is_preferred ? 'border-amber-400 text-amber-500 bg-amber-50 dark:bg-amber-900/20' : 'border-border-secondary text-foreground-muted hover:text-amber-500'}`}
                  >
                    <Star className="w-4 h-4" fill={row.is_preferred ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(i)}
                    title={t('productSuppliers.removeSupplier')}
                    aria-label={t('productSuppliers.removeSupplier')}
                    className="inline-flex h-control w-8 shrink-0 items-center justify-center rounded border border-border-secondary text-foreground-muted hover:text-red-500 hover:border-red-300"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                {/* Two or three to a line by the width there is, never more: a longer label then stays on one line. */}
                <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(max(11.5rem,calc(33.333%_-_0.75rem)),1fr))] items-start gap-3">
                  <SupplierPriceFields value={row} onChange={next => update(i, next)} gstRate={gstRate} sellingPrice={Number(sellingPrice) || null} costHint={t('suppliers.catalogue.unitCostHint')} />
                  <FormField label={t('productSuppliers.moq')} htmlFor={`${id}-${i}-moq`}>
                    <NumberInput id={`${id}-${i}-moq`} step="0.01" min="0" value={row.moq || ''} onChange={e => update(i, { moq: e.target.value })} />
                  </FormField>
                  <FormField label={t('productSuppliers.leadDays')} htmlFor={`${id}-${i}-lead`}>
                    <NumberInput id={`${id}-${i}-lead`} step="1" min="0" value={row.lead_time_days || ''} onChange={e => update(i, { lead_time_days: e.target.value })} />
                  </FormField>
                  <FormField label={t('productSuppliers.notes')} htmlFor={`${id}-${i}-notes`}>
                    <TextInput id={`${id}-${i}-notes`} value={row.notes || ''} onChange={e => update(i, { notes: e.target.value })} />
                  </FormField>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <button
        type="button"
        onClick={add}
        className="inline-flex items-center gap-1.5 text-sm text-accent-600 hover:text-accent-700 font-medium"
      >
        <Plus className="w-4 h-4" /> {t('productSuppliers.addSupplier')}
      </button>
      <p className="text-xs text-foreground-muted mt-1">
        {note ?? t('productSuppliers.defaultNote')}
      </p>
    </div>
  )
}
