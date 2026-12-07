'use client'

import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { humanize, type WorkflowInput } from '@controller/lib/outreach/workflows/inputs'

/** One select of columns per input, matched by name first; a required input without a column is flagged. */
export default function ColumnMapping({ inputs, columns, mapping, onChange, disabled }: { inputs: WorkflowInput[]; columns: string[]; mapping: Record<string, string>; onChange: (m: Record<string, string>) => void; disabled?: boolean }) {
  const ti = useTranslations('controller.workflows.executions.inputs')
  const options = [{ value: '', label: ti('notMapped') }, ...columns.map(c => ({ value: c, label: c }))]
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-testid="column-mapping">
      {inputs.map(i => {
        const label = i.label ?? humanize(i.name)
        const missing = !!i.required && !mapping[i.name]
        return (
          <div key={i.name} className="min-w-0">
            <span className="mb-1.5 block break-words text-xs font-medium text-foreground-secondary">
              {label}
              {i.required && <span className="ml-0.5 text-red-500">*</span>}
            </span>
            <AdminSelect ariaLabel={ti('columnFor', { label })} className="w-full" disabled={disabled} value={mapping[i.name] ?? ''} placeholder={ti('notMapped')} onChange={v => onChange({ ...mapping, [i.name]: v })} options={options} />
            {missing && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{ti('pickColumn')}</p>}
          </div>
        )
      })}
    </div>
  )
}
