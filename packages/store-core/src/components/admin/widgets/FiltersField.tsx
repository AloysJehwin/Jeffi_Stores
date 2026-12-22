'use client'

import { Plus, X } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { TextInput } from '@/components/admin/kit/form'
import type { CatalogDimMeta, FilterOp, FilterSpec } from '@/lib/dashboards/types'
import { MAX_FILTERS } from '@/lib/dashboards/types'
import { useWidgetText } from './stores'

// Filter rows: dimension, operator, value. Known values pick from a list; the rest are typed.

const OPS: Record<CatalogDimMeta['kind'], FilterOp[]> = {
  enum: ['is', 'is_not'],
  bool: ['is'],
  text: ['is', 'is_not', 'contains'],
  number: ['is', 'gt', 'gte', 'lt', 'lte'],
  date: ['gte', 'lte'],
}

export function FiltersField({ dims, value, onChange }: { dims: CatalogDimMeta[]; value: FilterSpec[]; onChange: (f: FilterSpec[]) => void }) {
  const text = useWidgetText()
  const set = (i: number, f: FilterSpec) => onChange(value.map((x, j) => (j === i ? f : x)))
  const dimOptions = dims.map((d) => ({ value: d.id, label: text.dim(d.label) }))
  return (
    <div className="space-y-2">
      {value.map((f, i) => {
        const d = dims.find((x) => x.id === f.dim)
        const ops = d ? OPS[d.kind] : (['is'] as FilterOp[])
        const values = d?.kind === 'bool' ? ['true', 'false'] : d?.values
        return (
          <div key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,1.2fr)_auto] items-start">
            <AdminSelect sm ariaLabel={text.t('filterField')} value={f.dim} options={dimOptions} onChange={(dim) => set(i, { dim, op: 'is', values: [] })} />
            <button type="button" aria-label={text.t('removeFilter')} title={text.t('removeFilter')} onClick={() => onChange(value.filter((_, j) => j !== i))} className="sm:order-last h-control w-8 inline-flex items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-secondary">
              <X className="w-4 h-4" />
            </button>
            <AdminSelect sm ariaLabel={text.t('filterOp')} value={f.op} options={ops.map((op) => ({ value: op, label: text.t(`ops.${op}`) }))} onChange={(op) => set(i, { ...f, op: op as FilterOp })} />
            {d?.kind === 'date' ? (
              <DatePicker size="sm" aria-label={text.t('filterValue')} value={f.values[0] ?? ''} onChange={(v) => set(i, { ...f, values: [v] })} />
            ) : values ? (
              <AdminSelect
                sm
                ariaLabel={text.t('filterValue')}
                value={f.values[0] ?? ''}
                placeholder={text.t('choose')}
                options={values.map((v) => ({ value: v, label: d ? text.value(d.label, v) : v }))}
                onChange={(v) => set(i, { ...f, values: [v] })}
              />
            ) : (
              <TextInput
                aria-label={text.t('filterValue')}
                value={f.values.join(', ')}
                placeholder={f.op === 'is' || f.op === 'is_not' ? text.t('valuesHint') : ''}
                inputMode={d?.kind === 'number' ? 'decimal' : undefined}
                onChange={(e) => {
                  const raw = e.target.value
                  const vs = f.op === 'is' || f.op === 'is_not' ? raw.split(',').map((x) => x.trim()) : [raw]
                  set(i, { ...f, values: vs.filter((x, j) => x !== '' || j === vs.length - 1) })
                }}
              />
            )}
          </div>
        )
      })}
      {value.length < MAX_FILTERS && dims.length > 0 && (
        <button type="button" onClick={() => onChange([...value, { dim: dims[0].id, op: 'is', values: [] }])} className="inline-flex items-center gap-1.5 text-sm text-accent-500 hover:text-accent-600">
          <Plus className="w-4 h-4" />
          {text.t('addFilter')}
        </button>
      )}
    </div>
  )
}
