'use client'

import { Plus, X } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { btnGhost } from '@/components/admin/kit/core'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import { NumberInput, TextInput } from '@/components/admin/kit/form'
import ExpressionInput from '../ndv/ExpressionInput'
import { FILTER_OPS, FILTER_TYPES, isSingleValue, type FilterType } from '../items/filter-operators'
import { IT } from '../items/text'
import { isRecord } from './field-values'

interface Condition {
  id: string
  leftValue: unknown
  rightValue: unknown
  operator: { type: FilterType; operation: string; singleValue?: boolean }
}

const newId = () => Math.random().toString(36).slice(2, 10)
const DEFAULT_OPTIONS = { caseSensitive: true, leftValue: '', typeValidation: 'strict' }
const OPERATORS = FILTER_TYPES.flatMap(t => FILTER_OPS[t.value].map(o => ({ value: `${t.value}|${o.value}`, label: o.label, group: t.label })))

const readConditions = (v: unknown): Condition[] => {
  const list = isRecord(v) && Array.isArray(v.conditions) ? v.conditions : []
  return list.filter(isRecord).map(c => {
    const op = isRecord(c.operator) ? c.operator : {}
    const type = (typeof op.type === 'string' && op.type in FILTER_OPS ? op.type : 'string') as FilterType
    return { id: typeof c.id === 'string' ? c.id : newId(), leftValue: c.leftValue ?? '', rightValue: c.rightValue ?? '', operator: { type, operation: typeof op.operation === 'string' ? op.operation : 'equals' } }
  })
}

/** If, Filter and Switch conditions: { options, conditions: [{ id, leftValue, rightValue, operator }], combinator }. */
export default function FilterField({ label, value, onChange, disabled, paths }: {
  label: string
  value: unknown
  onChange: (v: unknown) => void
  disabled?: boolean
  paths?: { label: string; path: string }[]
}) {
  const conditions = readConditions(value)
  const base = isRecord(value) ? value : {}
  const combinator = base.combinator === 'or' ? 'or' : 'and'
  const save = (next: Condition[], extra: Record<string, unknown> = {}) => onChange({ options: isRecord(base.options) ? base.options : DEFAULT_OPTIONS, combinator, ...base, conditions: next, ...extra })
  const set = (i: number, patch: Partial<Condition>) => save(conditions.map((c, j) => (j === i ? { ...c, ...patch } : c)))
  const pickOperator = (i: number, key: string) => {
    const [type, operation] = key.split('|') as [FilterType, string]
    set(i, { operator: { type, operation, ...(isSingleValue(type, operation) ? { singleValue: true } : {}) } })
  }
  const right = (c: Condition, i: number) => {
    const aria = `${label}: ${IT.value2}`
    const num = c.operator.type === 'number' || c.operator.operation.startsWith('length')
    return (
      <ExpressionInput label={aria} value={c.rightValue} onChange={v => set(i, { rightValue: v })} disabled={disabled} paths={paths} placeholder={IT.value2}>
        {c.operator.type === 'boolean' ? (
          <div className="flex min-h-8 items-center"><Toggle checked={c.rightValue === true || c.rightValue === 'true'} onChange={v => set(i, { rightValue: v })} disabled={disabled} label={aria} /></div>
        ) : num ? (
          <NumberInput aria-label={aria} disabled={disabled} value={typeof c.rightValue === 'number' || typeof c.rightValue === 'string' ? c.rightValue : ''} onChange={e => set(i, { rightValue: e.target.value === '' ? '' : Number(e.target.value) })} />
        ) : (
          <TextInput aria-label={aria} disabled={disabled} placeholder={IT.value2} value={typeof c.rightValue === 'string' ? c.rightValue : c.rightValue == null ? '' : JSON.stringify(c.rightValue)} onChange={e => set(i, { rightValue: e.target.value })} />
        )}
      </ExpressionInput>
    )
  }
  return (
    <div className="space-y-2" data-testid="filter-field">
      {conditions.map((c, i) => (
        <div key={c.id} className="space-y-2 rounded-lg border border-border-default p-2">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <ExpressionInput label={`${label}: ${IT.value1}`} value={c.leftValue} onChange={v => set(i, { leftValue: v })} disabled={disabled} paths={paths} placeholder={IT.value1} />
            </div>
            {!disabled && <IconButton icon={X} label={IT.removeCondition} onClick={() => save(conditions.filter((_, j) => j !== i))} />}
          </div>
          <AdminSelect ariaLabel={`${label}: ${IT.chooseOperator}`} className="w-full" disabled={disabled} value={`${c.operator.type}|${c.operator.operation}`} onChange={v => pickOperator(i, v)} options={OPERATORS} />
          {!isSingleValue(c.operator.type, c.operator.operation) && right(c, i)}
          {i < conditions.length - 1 && <p className="text-center text-[10px] font-semibold text-foreground-muted">{combinator === 'or' ? IT.or : IT.and}</p>}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        {!disabled && (
          <button type="button" className={btnGhost} onClick={() => save([...conditions, { id: newId(), leftValue: '', rightValue: '', operator: { type: 'string', operation: 'equals' } }])}>
            <Plus size={14} aria-hidden /> {IT.addCondition}
          </button>
        )}
        {conditions.length > 1 && (
          <SegmentedControl ariaLabel={IT.combinator} value={combinator} onChange={v => !disabled && save(conditions, { combinator: v })} options={[{ value: 'and', label: IT.and }, { value: 'or', label: IT.or }]} />
        )}
      </div>
    </div>
  )
}
