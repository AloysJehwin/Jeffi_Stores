'use client'

import { useState } from 'react'
import { Plus, Save, Trash2, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import { NumberInput, TextInput } from '@/components/admin/kit/form'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import type { WorkflowRow, WorkflowSettings } from '@controller/lib/outreach/workflows/types'
import SearchPicker from './params/SearchPicker'
import { WF_API, type Options } from './types'

const NAME_RE = /^[A-Za-z0-9_]+$/
const num = (v: string): number | null => (v.trim() === '' || Number.isNaN(Number(v)) ? null : Number(v))

/** Side panel: the workflow's own limits, error workflow, alerts and variables. Empty means the platform default. */
export default function WorkflowSettingsPanel({ workflowId, settings, workflows, disabled, onSaved, onClose }: {
  workflowId: string
  settings?: WorkflowSettings | null
  workflows: NonNullable<Options['workflows']>
  disabled?: boolean
  onSaved: (workflow: WorkflowRow) => void
  onClose: () => void
}) {
  const s = settings ?? {}
  const tw = useTranslations('controller.workflows')
  const [retention, setRetention] = useState(s.retentionDays != null ? String(s.retentionDays) : '')
  const [errorWf, setErrorWf] = useState(s.errorWorkflowId ?? '')
  const [alert, setAlert] = useState(!!s.alertOnFailure)
  const [concurrent, setConcurrent] = useState(s.maxConcurrentRuns != null ? String(s.maxConcurrentRuns) : '')
  const [perHour, setPerHour] = useState(s.maxRunsPerHour != null ? String(s.maxRunsPerHour) : '')
  const [timeout, setTimeoutMin] = useState(s.runTimeoutMinutes != null ? String(s.runTimeoutMinutes) : '')
  const [vars, setVars] = useState<{ k: string; v: string }[]>(Object.entries(s.variables ?? {}).map(([k, v]) => ({ k, v })))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  async function save() {
    setError(null)
    setSaved(false)
    const names = vars.map(r => r.k.trim()).filter(Boolean)
    if (names.some(n => !NAME_RE.test(n))) return setError(tw('workflowSettings.badName'))
    if (new Set(names).size !== names.length) return setError(tw('workflowSettings.duplicateName'))
    const variables = Object.fromEntries(vars.filter(r => r.k.trim()).map(r => [r.k.trim(), r.v]))
    setBusy(true)
    const { ok, data } = await api<{ workflow?: WorkflowRow }>(`${WF_API}/${workflowId}`, {
      method: 'PATCH',
      json: {
        settings: {
          retentionDays: num(retention),
          errorWorkflowId: errorWf || null,
          alertOnFailure: alert ? true : null,
          maxConcurrentRuns: num(concurrent),
          maxRunsPerHour: num(perHour),
          runTimeoutMinutes: num(timeout),
          variables: Object.keys(variables).length ? variables : null,
        },
      },
    })
    setBusy(false)
    if (!ok) return setError(data.error || tw('workflowSettings.saveFailed'))
    setSaved(true)
    if (data.workflow) onSaved(data.workflow)
  }

  const numField = (label: string, value: string, set: (v: string) => void, min: number, max: number, help?: string) => (
    <label className="block space-y-1 text-xs text-foreground-muted">
      {label}
      <NumberInput aria-label={label} min={min} max={max} disabled={disabled} placeholder={tw('workflowSettings.platformDefault')} value={value} onChange={e => set(e.target.value)} />
      {help && <span className="block text-[11px]">{help}</span>}
    </label>
  )

  return (
    <div className="space-y-4" data-testid="workflow-settings">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">{tw('workflowSettings.title')}</p>
        <div className="flex items-center gap-1">
          {!disabled && <IconButton icon={Save} label={tw('workflowSettings.save')} busy={busy} onClick={() => void save()} />}
          <IconButton icon={X} label={tw('workflowSettings.close')} onClick={onClose} />
        </div>
      </div>
      {numField(tw('workflowSettings.retention'), retention, setRetention, 1, 3650, tw('workflowSettings.retentionHelp'))}
      <div className="space-y-1 text-xs text-foreground-muted">
        <span>{tw('workflowSettings.errorWorkflow')}</span>
        {/* i18n-keys: controller.workflows.workflowSettings.status.* */}
        <SearchPicker label={tw('workflowSettings.errorWorkflow')} value={errorWf} onChange={setErrorWf} disabled={disabled} clearable placeholder={tw('workflowSettings.searchWorkflows')} options={workflows.filter(w => w.id !== workflowId).map(w => ({ value: w.id, label: w.name, hint: w.status === 'active' ? undefined : tw.has(`workflowSettings.status.${w.status}`) ? tw(`workflowSettings.status.${w.status}`) : w.status }))} />
        <p className="text-[11px]">{tw('workflowSettings.errorWorkflowHelp')}</p>
      </div>
      <div className="space-y-1 text-xs text-foreground-muted">
        <Toggle label={tw('workflowSettings.alertOnFailure')} checked={alert} disabled={disabled} onChange={setAlert} />
        <p className="text-[11px]">{tw('workflowSettings.alertHelp')}</p>
      </div>
      {numField(tw('workflowSettings.concurrent'), concurrent, setConcurrent, 1, 10000)}
      {numField(tw('workflowSettings.perHour'), perHour, setPerHour, 1, 100000)}
      {numField(tw('workflowSettings.timeLimit'), timeout, setTimeoutMin, 1, 43200)}
      <div className="space-y-2 text-xs text-foreground-muted">
        <div className="flex items-center justify-between">
          <span>{tw('workflowSettings.variables')}</span>
          {!disabled && <IconButton icon={Plus} label={tw('workflowSettings.addVariable')} onClick={() => setVars(v => [...v, { k: '', v: '' }])} />}
        </div>
        {vars.map((r, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <TextInput className="min-w-0" aria-label={tw('workflowSettings.variableName', { number: i + 1 })} disabled={disabled} placeholder={tw('workflowSettings.namePlaceholder')} value={r.k} onChange={e => setVars(v => v.map((x, j) => (j === i ? { ...x, k: e.target.value } : x)))} />
            <TextInput className="min-w-0" aria-label={tw('workflowSettings.variableValue', { number: i + 1 })} disabled={disabled} placeholder={tw('workflowSettings.valuePlaceholder')} value={r.v} onChange={e => setVars(v => v.map((x, j) => (j === i ? { ...x, v: e.target.value } : x)))} />
            {!disabled && <IconButton icon={Trash2} label={tw('workflowSettings.removeVariable', { number: i + 1 })} variant="danger" onClick={() => setVars(v => v.filter((_, j) => j !== i))} />}
          </div>
        ))}
        <p className="text-[11px]">{tw('workflowSettings.variablesHelp')}</p>
      </div>
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      {saved && <p className="text-xs text-green-700 dark:text-green-400" aria-live="polite">{tw('workflowSettings.saved')}</p>}
    </div>
  )
}
