'use client'

import { Plus, X } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { btnGhost } from '@/components/admin/kit/core'
import { NumberInput, TextInput } from '@/components/admin/kit/form'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import ExpressionInput from '../ndv/ExpressionInput'
import { hasField, readDrop, tokenFor } from '../items/drag'
import { IT } from '../items/text'
import { isRecord } from './field-values'

interface Assignment {
  id: string
  name: string
  value: unknown
  type: string
}

const TYPES = ['string', 'number', 'boolean', 'array', 'object'].map(v => ({ value: v, label: v.charAt(0).toUpperCase() + v.slice(1) }))
const newId = () => Math.random().toString(36).slice(2, 10)

const read = (v: unknown): Assignment[] => {
  const list = isRecord(v) && Array.isArray(v.assignments) ? v.assignments : []
  return list.filter(isRecord).map(a => ({ id: typeof a.id === 'string' ? a.id : newId(), name: String(a.name ?? ''), value: a.value ?? '', type: typeof a.type === 'string' ? a.type : 'string' }))
}

/** Edit Fields' "Fields to Set": { assignments: [{ id, name, value, type }] }, a value being fixed or an expression. A field dropped from the input panel adds a row. */
export default function AssignmentsField({ label, value, onChange, disabled, paths }: {
  label: string
  value: unknown
  onChange: (v: unknown) => void
  disabled?: boolean
  paths?: { label: string; path: string }[]
}) {
  const rows = read(value)
  const save = (next: Assignment[]) => onChange({ ...(isRecord(value) ? value : {}), assignments: next })
  const set = (i: number, patch: Partial<Assignment>) => save(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const setType = (i: number, type: string) => set(i, { type, value: type === 'boolean' ? false : type === 'number' ? '' : rows[i].value === false ? '' : rows[i].value })
  return (
    <div
      className="space-y-2"
      data-testid="assignments-field"
      onDragOver={e => hasField(e) && !disabled && e.preventDefault()}
      onDrop={e => {
        const d = readDrop(e)
        if (!d || disabled || e.defaultPrevented) return
        e.preventDefault()
        const name = String(d.segments[d.segments.length - 1] ?? '')
        save([...rows, { id: newId(), name, value: `=${tokenFor(d.root, d.segments)}`, type: 'string' }])
      }}
    >
      {rows.length === 0 && <p className="rounded-lg border border-dashed border-border-default px-3 py-4 text-center text-xs text-foreground-muted">{IT.dropHere}</p>}
      {rows.map((r, i) => (
        <div key={r.id} className="space-y-5 rounded-lg border border-border-default p-2">
          <div className="grid grid-cols-[minmax(0,1fr)_7rem_auto] items-center gap-2">
            <TextInput aria-label={`${label}: ${IT.fieldName}`} disabled={disabled} placeholder={IT.fieldName} value={r.name} onChange={e => set(i, { name: e.target.value })} />
            <AdminSelect ariaLabel={`${label}: ${IT.fieldType}`} className="w-full" disabled={disabled} value={r.type} onChange={v => setType(i, v)} options={TYPES} />
            {!disabled ? <IconButton icon={X} label={IT.removeField} onClick={() => save(rows.filter((_, j) => j !== i))} /> : <span />}
          </div>
          <ExpressionInput label={`${label}: ${IT.fieldValue}`} value={r.value} onChange={v => set(i, { value: v })} disabled={disabled} paths={paths} placeholder={IT.fieldValue}>
            {r.type === 'boolean' ? (
              <div className="flex min-h-8 items-center"><Toggle checked={r.value === true || r.value === 'true'} onChange={v => set(i, { value: v })} disabled={disabled} label={r.name || IT.fieldValue} /></div>
            ) : r.type === 'number' ? (
              <NumberInput aria-label={`${label}: ${IT.fieldValue}`} disabled={disabled} value={typeof r.value === 'number' || typeof r.value === 'string' ? r.value : ''} onChange={e => set(i, { value: e.target.value === '' ? '' : Number(e.target.value) })} />
            ) : (
              <TextInput aria-label={`${label}: ${IT.fieldValue}`} disabled={disabled} placeholder={r.type === 'string' ? IT.fieldValue : r.type === 'array' ? '[ ]' : '{ }'} value={typeof r.value === 'string' ? r.value : r.value == null ? '' : JSON.stringify(r.value)} onChange={e => set(i, { value: e.target.value })} />
            )}
          </ExpressionInput>
        </div>
      ))}
      {!disabled && (
        <button type="button" className={btnGhost} onClick={() => save([...rows, { id: newId(), name: '', value: '', type: 'string' }])}>
          <Plus size={14} aria-hidden /> {IT.addField}
        </button>
      )}
    </div>
  )
}
