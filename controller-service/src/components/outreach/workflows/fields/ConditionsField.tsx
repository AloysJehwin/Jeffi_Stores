'use client'

import { Plus, X } from 'lucide-react'
import { btnGhost } from '@/components/admin/kit/core'
import { TextInput } from '@/components/admin/kit/form'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import { CONDITION_OPS } from '@controller/lib/outreach/workflows/node-manifest/lists'

export interface ConditionRow {
  field: string
  op: string
  value: string
}

const NO_VALUE = new Set(['exists', 'not_exists', 'empty', 'not_empty'])

/** The saved value as rows; anything that is not a list of objects starts empty. */
export function toConditionRows(value: unknown): ConditionRow[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
    .map(r => ({ field: String(r.field ?? ''), op: CONDITION_OPS.some(o => o.value === r.op) ? String(r.op) : 'equals', value: r.value == null ? '' : String(r.value) }))
}

/** Rows of "field, operator, value" for a list node. The field is a path into each item; a value may use {{templates}}. */
export default function ConditionsField({ label, value, onChange, disabled }: { label: string; value: unknown; onChange: (v: ConditionRow[]) => void; disabled?: boolean }) {
  const rows = toConditionRows(value)
  const set = (next: ConditionRow[]) => onChange(next)
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="space-y-1.5 rounded-lg border border-border-default p-2">
          <div className="grid grid-cols-2 gap-2">
            <TextInput aria-label={`${label} field ${i + 1}`} className="min-w-0" placeholder="field, like total" disabled={disabled} value={r.field} onChange={e => set(rows.map((x, j) => (j === i ? { ...x, field: e.target.value } : x)))} />
            <AdminSelect ariaLabel={`${label} operator ${i + 1}`} className="w-full min-w-0" disabled={disabled} value={r.op} onChange={v => set(rows.map((x, j) => (j === i ? { ...x, op: v } : x)))} options={CONDITION_OPS.map(o => ({ value: o.value, label: o.label }))} />
          </div>
          <div className="flex items-center gap-2">
            {!NO_VALUE.has(r.op) ? (
              <TextInput aria-label={`${label} value ${i + 1}`} className="min-w-0 flex-1" placeholder="value or {{template}}" disabled={disabled} value={r.value} onChange={e => set(rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
            ) : (
              <span className="flex-1" />
            )}
            {!disabled && <IconButton icon={X} label="Remove condition" onClick={() => set(rows.filter((_, j) => j !== i))} />}
          </div>
        </div>
      ))}
      {!disabled && (
        <button type="button" className={btnGhost} onClick={() => set([...rows, { field: '', op: 'equals', value: '' }])}>
          <Plus size={14} /> Add condition
        </button>
      )}
    </div>
  )
}
