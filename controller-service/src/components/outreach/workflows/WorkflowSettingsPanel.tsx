'use client'

import { useState } from 'react'
import { Plus, Save, Trash2, X } from 'lucide-react'
import { api } from '@/components/admin/kit/core'
import { NumberInput, TextInput } from '@/components/admin/kit/form'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import type { WorkflowRow, WorkflowSettings } from '@controller/lib/outreach/workflows/types'
import { SearchPicker } from './Inspector'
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
    if (names.some(n => !NAME_RE.test(n))) return setError('Variable names use letters, digits and _ only')
    if (new Set(names).size !== names.length) return setError('Two variables have the same name')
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
    if (!ok) return setError(data.error || 'Could not save the settings')
    setSaved(true)
    if (data.workflow) onSaved(data.workflow)
  }

  const numField = (label: string, value: string, set: (v: string) => void, min: number, max: number, help?: string) => (
    <label className="block space-y-1 text-xs text-foreground-muted">
      {label}
      <NumberInput aria-label={label} min={min} max={max} disabled={disabled} placeholder="Platform default" value={value} onChange={e => set(e.target.value)} />
      {help && <span className="block text-[11px]">{help}</span>}
    </label>
  )

  return (
    <div className="space-y-4" data-testid="workflow-settings">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">Workflow settings</p>
        <div className="flex items-center gap-1">
          {!disabled && <IconButton icon={Save} label="Save settings" busy={busy} onClick={() => void save()} />}
          <IconButton icon={X} label="Close settings" onClick={onClose} />
        </div>
      </div>
      {numField('Keep finished runs (days)', retention, setRetention, 1, 3650, 'Empty uses the platform setting')}
      <div className="space-y-1 text-xs text-foreground-muted">
        <span>Error workflow</span>
        <SearchPicker label="Error workflow" value={errorWf} onChange={setErrorWf} disabled={disabled} clearable placeholder="Search workflows…" options={workflows.filter(w => w.id !== workflowId).map(w => ({ value: w.id, label: w.name, hint: w.status === 'active' ? undefined : w.status }))} />
        <p className="text-[11px]">Started for the same contact when a run fails; it can read {'{{trigger.data.failedRunId}}'}, {'{{trigger.data.error}}'}, {'{{trigger.data.failedNodeId}}'}</p>
      </div>
      <div className="space-y-1 text-xs text-foreground-muted">
        <Toggle label="Alert on failure" checked={alert} disabled={disabled} onChange={setAlert} />
        <p className="text-[11px]">A bell notification when a run fails</p>
      </div>
      {numField('Runs at once', concurrent, setConcurrent, 1, 10000)}
      {numField('Runs per hour', perHour, setPerHour, 1, 100000)}
      {numField('Run time limit (minutes)', timeout, setTimeoutMin, 1, 43200)}
      <div className="space-y-2 text-xs text-foreground-muted">
        <div className="flex items-center justify-between">
          <span>Variables</span>
          {!disabled && <IconButton icon={Plus} label="Add variable" size="sm" onClick={() => setVars(v => [...v, { k: '', v: '' }])} />}
        </div>
        {vars.map((r, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <TextInput className="min-w-0" aria-label={`Variable name ${i + 1}`} disabled={disabled} placeholder="NAME" value={r.k} onChange={e => setVars(v => v.map((x, j) => (j === i ? { ...x, k: e.target.value } : x)))} />
            <TextInput className="min-w-0" aria-label={`Variable value ${i + 1}`} disabled={disabled} placeholder="value" value={r.v} onChange={e => setVars(v => v.map((x, j) => (j === i ? { ...x, v: e.target.value } : x)))} />
            {!disabled && <IconButton icon={Trash2} label={`Remove variable ${i + 1}`} size="sm" variant="danger" onClick={() => setVars(v => v.filter((_, j) => j !== i))} />}
          </div>
        ))}
        <p className="text-[11px]">Use as {'{{env.NAME}}'} in any node. Not for secrets.</p>
      </div>
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      {saved && <p className="text-xs text-green-700 dark:text-green-400" aria-live="polite">Saved</p>}
    </div>
  )
}
