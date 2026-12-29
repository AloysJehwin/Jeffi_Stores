'use client'

import type { ReactNode } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { btnGhost } from '@/components/admin/kit/core'
import IconButton from '@/components/ui/IconButton'
import { humanize, type WorkflowInput } from '@controller/lib/outreach/workflows/inputs'
import TypedInput from './TypedInput'
import { blankRow, type InputRow, type RowIssue } from './types'

const labelOf = (i: WorkflowInput) => i.label ?? humanize(i.name)

/**
 * One row per subject, one typed column per input the trigger declares. `issues` are the server's per-row refusals:
 * per-field problems show under their field, the rest under the table. `below` adds a row's line under its subject field.
 */
export default function InputsGrid({ inputs, rows, onChange, maxRows, issues = [], disabled, subject, below }: { inputs: WorkflowInput[]; rows: InputRow[]; onChange: (rows: InputRow[]) => void; maxRows?: number; issues?: RowIssue[]; disabled?: boolean; subject?: string | null; below?: (row: number) => ReactNode }) {
  const ti = useTranslations('controller.workflows.executions.inputs')
  const set = (i: number, name: string, v: unknown) => onChange(rows.map((r, n) => (n === i ? { ...r, [name]: v } : r)))
  const atMax = maxRows !== undefined && rows.length >= maxRows
  const nameOf = (name: string) => {
    const f = inputs.find(x => x.name === name)
    return f ? labelOf(f) : name
  }
  const fieldError = (bad: RowIssue | undefined, name: string) => bad?.problems?.find(p => p.field === name)?.message ?? (bad?.missing.includes(name) ? ti('isRequired') : undefined)

  return (
    <div className="space-y-2" data-testid="inputs-grid">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border-default text-xs text-foreground-muted">
              <th className="w-8 px-2 py-2 text-start font-medium">#</th>
              {inputs.map(f => (
                <th key={f.name} className="px-2 py-2 text-start font-medium whitespace-nowrap">
                  {labelOf(f)}
                  {f.required && <span className="ms-0.5 text-red-500">*</span>}
                  <span className="block font-mono text-[10px] font-normal">{f.name}</span>
                </th>
              ))}
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const bad = issues.find(x => x.row === i)
              return (
                <tr key={i} className="border-b border-border-default/60 align-top last:border-0">
                  <td className="px-2 py-3 text-xs text-foreground-muted">{i + 1}</td>
                  {inputs.map(f => (
                    <td key={f.name} className={`${f.type === 'long_text' || f.type === 'json' ? 'min-w-60' : 'min-w-44'} px-2 py-1.5`}>
                      <TypedInput compact input={{ ...f, label: ti('rowLabel', { label: labelOf(f), number: i + 1 }) }} value={r[f.name]} onChange={v => set(i, f.name, v)} error={fieldError(bad, f.name)} disabled={disabled} />
                      {f.name === subject && below?.(i)}
                    </td>
                  ))}
                  <td className="px-1 py-1.5">
                    {rows.length > 1 && <IconButton icon={Trash2} label={ti('removeRow', { number: i + 1 })} variant="danger" disabled={disabled} onClick={() => onChange(rows.filter((_, n) => n !== i))} />}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {issues.some(x => x.error) && (
        <ul className="space-y-0.5 break-words text-xs text-red-600 dark:text-red-400" data-testid="row-issues">
          {issues.filter(x => x.error).map(x => (
            <li key={x.row}>{x.missing.length ? ti('rowErrorMissing', { number: x.row + 1, error: x.error!, names: x.missing.map(nameOf).join(', ') }) : ti('rowError', { number: x.row + 1, error: x.error! })}</li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={btnGhost} disabled={disabled || atMax} onClick={() => onChange([...rows, blankRow()])}>
          <Plus size={14} aria-hidden /> {ti('addRow')}
        </button>
        {maxRows !== undefined && <span className="text-xs text-foreground-muted">{ti('rowCount', { count: rows.length, max: maxRows })}</span>}
      </div>
    </div>
  )
}
