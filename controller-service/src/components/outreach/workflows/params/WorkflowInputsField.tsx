'use client'

import { useTranslations } from 'next-intl'
import { Badge } from '@/components/admin/kit/core'
import ExpressionInput from '../ndv/ExpressionInput'
import type { Options } from '../types'

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** One field for each input the chosen workflow declares; the required ones are marked. Filled with a {{template}} or an expression. */
export default function WorkflowInputsField({ value, onChange, options, workflowId, disabled, label, paths }: {
  value: unknown
  onChange: (v: Record<string, string>) => void
  options: Options
  workflowId: string
  disabled?: boolean
  label: string
  paths?: { label: string; path: string }[]
}) {
  const t = useTranslations('controller.workflows')
  const chosen = (options.workflows ?? []).find(w => w.id === workflowId)
  const mapped = isRecord(value) ? value : {}
  if (!workflowId) return <p className="text-[11px]">{t('params.pickWorkflowFirst')}</p>
  const inputs = chosen?.inputs ?? []
  if (!inputs.length) return <p className="text-[11px]">{t('params.noDeclaredInputs')}</p>
  const set = (name: string, v: string) => onChange(Object.fromEntries(Object.entries({ ...mapped, [name]: v }).filter(([, x]) => x !== '' && x != null).map(([k, x]) => [k, String(x)])))
  return (
    <div className="space-y-3">
      {inputs.map(i => (
        <div key={i.name} className="space-y-1 text-xs text-foreground-muted">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="min-w-0 break-all font-mono">{i.name}</span>
            <span className="text-[11px]">{i.type}</span>
            {i.required && <Badge tone="blue">{t('params.required')}</Badge>}
          </span>
          <ExpressionInput label={`${label} ${i.name}`} value={mapped[i.name] == null ? '' : String(mapped[i.name])} onChange={v => set(i.name, v == null ? '' : String(v))} disabled={disabled} placeholder={t('params.templateOrExpression', { template: '{{input.name}}', expression: '{{= expression}}' })} paths={paths} />
          {i.description && <span className="block text-[11px]">{i.description}</span>}
        </div>
      ))}
    </div>
  )
}
