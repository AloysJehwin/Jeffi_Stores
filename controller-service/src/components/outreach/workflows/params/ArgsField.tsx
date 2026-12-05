'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Plus, Wand2, X } from 'lucide-react'
import { btnGhost } from '@/components/admin/kit/core'
import { TextInput } from '@/components/admin/kit/form'
import IconButton from '@/components/ui/IconButton'
import type { WorkflowInput } from '@controller/lib/outreach/workflows/inputs'
import ExpressionInput from '../ndv/ExpressionInput'

type Pair = { k: string; v: string }
const toPairs = (v: unknown): Pair[] => (v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v as Record<string, unknown>).map(([k, x]) => ({ k, v: x == null ? '' : String(x) })) : [])

/** Name to value rows; each value is fixed text or an expression, with the input picker. */
export default function ArgsField({ value, onChange, disabled, label, valueHint, paths, fillFromInputs, inputs = [], help }: {
  value: unknown
  onChange: (v: Record<string, string>) => void
  disabled?: boolean
  label: string
  valueHint?: string
  paths?: { label: string; path: string }[]
  /** Offers "Fill from inputs": a `name → {{input.name}}` row for each declared input not yet here. */
  fillFromInputs?: boolean
  inputs?: WorkflowInput[]
  help?: string
}) {
  const t = useTranslations('controller.workflows')
  const [rows, setRows] = useState<Pair[]>(() => toPairs(value))
  const push = (next: Pair[]) => {
    setRows(next)
    onChange(Object.fromEntries(next.filter(r => r.k.trim()).map(r => [r.k.trim(), r.v])))
  }
  const missing = inputs.filter(i => !rows.some(r => r.k.trim() === i.name))
  return (
    <div className="space-y-2">
      {rows.length === 0 && help && <p className="text-[11px]" data-testid="args-empty">{help}</p>}
      {rows.map((r, i) => (
        <div key={i} className="space-y-1.5 rounded-lg border border-border-default p-2">
          <div className="flex items-center gap-2">
            <TextInput aria-label={t('params.rowName', { label, number: i + 1 })} className="min-w-0 flex-1" placeholder={t('params.namePlaceholder')} disabled={disabled} value={r.k} onChange={e => push(rows.map((x, j) => (j === i ? { ...x, k: e.target.value } : x)))} />
            {!disabled && <IconButton icon={X} label={t('params.removeRow')} onClick={() => push(rows.filter((_, j) => j !== i))} />}
          </div>
          <ExpressionInput label={t('params.rowValue', { label, number: i + 1 })} value={r.v} onChange={v => push(rows.map((x, j) => (j === i ? { ...x, v: v == null ? '' : String(v) } : x)))} disabled={disabled} placeholder={valueHint ?? t('params.valueOrTemplate', { template: '{{template}}' })} paths={paths} />
        </div>
      ))}
      {!disabled && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnGhost} onClick={() => push([...rows, { k: '', v: '' }])}>
            <Plus size={14} /> {t('params.addRow')}
          </button>
          {fillFromInputs && missing.length > 0 && (
            <button type="button" className={btnGhost} onClick={() => push([...rows, ...missing.map(i => ({ k: i.name, v: `{{input.${i.name}}}` }))])}>
              <Wand2 size={14} /> {t('params.fillFromInputs')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
