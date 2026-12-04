'use client'

import { Plus, Trash2 } from 'lucide-react'
import { Badge, btnGhost, inputCls } from '@/components/admin/kit/core'
import IconButton from '@/components/ui/IconButton'
import ResourceField from './ResourceField'
import { blankRow, type InputField, type InputRow, type RowIssue } from './types'

/**
 * One row per subject, one column per field the workflow needs. Every field is required in every row; `issues` are the
 * server's per-row refusals and show under the row they belong to.
 */
export default function InputsGrid({ fields, rows, onChange, maxRows, issues = [], disabled }: { fields: InputField[]; rows: InputRow[]; onChange: (rows: InputRow[]) => void; maxRows?: number; issues?: RowIssue[]; disabled?: boolean }) {
  const set = (i: number, path: string, v: string) => onChange(rows.map((r, n) => (n === i ? { ...r, [path]: v, ...(path === 'tenant' && r.owner && v !== r.tenant ? { owner: '' } : {}) } : r)))
  const atMax = maxRows !== undefined && rows.length >= maxRows
  const labelOf = (path: string) => fields.find(f => f.path === path)?.label ?? path

  return (
    <div className="space-y-2" data-testid="inputs-grid">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border-default text-xs text-foreground-muted">
              <th className="w-8 px-2 py-2 text-left font-medium">#</th>
              {fields.map(f => (
                <th key={f.path} className="px-2 py-2 text-left font-medium whitespace-nowrap">
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    {f.label}
                    {f.required ? <Badge tone="blue">Required</Badge> : <Badge tone="muted">Optional</Badge>}
                  </span>
                  <span className="block font-mono text-[10px] font-normal">{f.path}</span>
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
                  <td className="px-2 py-3.5 text-xs text-foreground-muted">{i + 1}</td>
                  {fields.map(f => (
                    <td key={f.path} className={`${f.path === 'tenant' || f.path === 'owner' ? 'min-w-72' : 'min-w-40'} px-2 py-1.5`}>
                      {f.path === 'tenant' || f.path === 'owner' ? (
                        <ResourceField
                          kind={f.path === 'tenant' ? 'store' : 'owner'}
                          label={f.label}
                          ariaLabel={`${f.label} row ${i + 1}`}
                          value={r[f.path] ?? ''}
                          onChange={v => set(i, f.path, v)}
                          tenant={r.tenant}
                          disabled={disabled}
                          invalid={!!bad && (bad.missing.includes(f.path) || (!!bad.error && !bad.missing.length))}
                        />
                      ) : (
                        <input
                          aria-label={`${f.label} row ${i + 1}`}
                          className={`${inputCls} ${bad && (bad.missing.includes(f.path) || (bad.error && !bad.missing.length)) ? '!border-red-500' : ''}`}
                          inputMode={f.path === 'phone' ? 'tel' : undefined}
                          placeholder={f.path === 'phone' ? '+91…' : undefined}
                          disabled={disabled}
                          value={r[f.path] ?? ''}
                          onChange={e => set(i, f.path, e.target.value)}
                        />
                      )}
                    </td>
                  ))}
                  <td className="px-1 py-1.5">
                    {rows.length > 1 && <IconButton icon={Trash2} label={`Remove row ${i + 1}`} size="sm" variant="danger" disabled={disabled} onClick={() => onChange(rows.filter((_, n) => n !== i))} />}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {issues.length > 0 && (
        <ul className="space-y-0.5 text-xs text-red-600 dark:text-red-400" data-testid="row-issues">
          {issues.map(x => (
            <li key={x.row}>{x.error ? `Row ${x.row + 1}: ${x.error}${x.missing.length ? ` (missing ${x.missing.map(labelOf).join(', ')})` : ''}` : `Row ${x.row + 1} is missing ${x.missing.map(labelOf).join(', ')}`}</li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={btnGhost} disabled={disabled || atMax} onClick={() => onChange([...rows, blankRow()])}>
          <Plus size={14} aria-hidden /> Add row
        </button>
        {maxRows !== undefined && <span className="text-xs text-foreground-muted">{`${rows.length} of ${maxRows} rows`}</span>}
      </div>
    </div>
  )
}
