'use client'

import { useState } from 'react'
import { Plus, RotateCcw, Save, Trash2, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import { FormButton, NumberInput, TextInput, fieldInputCls } from '@/components/admin/kit/form'
import { isE164 } from '@controller/app/(controller)/controller/workflows/shared'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import type { WorkflowRow, WorkflowSettings } from '@controller/lib/outreach/workflows/types'
import SearchPicker from './params/SearchPicker'
import { WF_API, type Options } from './types'
import Ltr from '@/components/ui/Ltr'

const NAME_RE = /^[A-Za-z0-9_]+$/
const MAX_TEST_NUMBERS = 20
const parseNumbers = (s: string) => s.split(/[\s,;]+/).map(x => x.trim()).filter(Boolean)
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
  const [tests, setTests] = useState((s.testNumbers ?? []).join('\n'))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [resetNumber, setResetNumber] = useState('')
  const [confirmReset, setConfirmReset] = useState<string | null>(null)
  const [resetting, setResetting] = useState(false)
  const [resetMsg, setResetMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const testList = parseNumbers(tests)
  const badTest = testList.find(n => !isE164(n))
  const testError = badTest ? tw('workflowSettings.testNumbersBad', { number: badTest }) : new Set(testList).size > MAX_TEST_NUMBERS ? tw('workflowSettings.testNumbersMax', { max: MAX_TEST_NUMBERS }) : null

  async function save() {
    setError(null)
    setSaved(false)
    const names = vars.map(r => r.k.trim()).filter(Boolean)
    if (names.some(n => !NAME_RE.test(n))) return setError(tw('workflowSettings.badName'))
    if (new Set(names).size !== names.length) return setError(tw('workflowSettings.duplicateName'))
    if (testError) return setError(testError)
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
          testNumbers: testList.length ? [...new Set(testList)] : null,
        },
      },
    })
    setBusy(false)
    if (!ok) return setError(data.error || tw('workflowSettings.saveFailed'))
    setSaved(true)
    if (data.workflow) onSaved(data.workflow)
  }

  async function resetHistory(phone: string) {
    setConfirmReset(null)
    setResetMsg(null)
    setResetting(true)
    const { ok, data } = await api<{ result?: { phone: string; contacts: number; runs: number; sitesDeleted: number; suppressionLifted: boolean } }>(`${WF_API}/${workflowId}/test-numbers/reset`, { method: 'POST', json: { phone } })
    setResetting(false)
    const r = data.result
    if (!ok || !r) return setResetMsg({ ok: false, text: data.error || tw('workflowSettings.resetFailed') })
    setResetMsg({ ok: true, text: tw('workflowSettings.resetDone', { number: r.phone, contacts: r.contacts, runs: r.runs, site: r.sitesDeleted > 0 ? 'yes' : 'no', suppression: r.suppressionLifted ? 'yes' : 'no' }) })
  }

  const resetRow = (phone: string, key: string) => (
    <div key={key} className="flex flex-wrap items-center justify-between gap-2">
      <span className="min-w-0 truncate font-mono text-foreground" title={phone}><Ltr>{phone}</Ltr></span>
      {confirmReset === phone ? (
        <div className="ms-auto flex shrink-0 items-center gap-2">
          <FormButton type="button" variant="secondary" disabled={resetting} onClick={() => void resetHistory(phone)}>{tw('workflowSettings.resetConfirmYes')}</FormButton>
          <IconButton icon={X} label={tw('workflowSettings.resetKeep')} onClick={() => setConfirmReset(null)} />
        </div>
      ) : (
        <IconButton icon={RotateCcw} label={tw('workflowSettings.resetRow', { number: phone })} variant="danger" disabled={disabled || resetting} onClick={() => setConfirmReset(phone)} />
      )}
    </div>
  )

  const numField = (label: string, value: string, set: (v: string) => void, min: number, max: number, help?: string) => (
    <label className="block space-y-1 text-xs text-foreground-muted">
      <span className="block">{label}</span>
      <NumberInput aria-label={label} min={min} max={max} disabled={disabled} placeholder={tw('workflowSettings.platformDefault')} value={value} onChange={e => set(e.target.value)} />
      {help && <span className="block text-[11px]">{help}</span>}
    </label>
  )

  return (
    <div className="space-y-4 break-words" data-testid="workflow-settings">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">{tw('workflowSettings.title')}</p>
        <div className="flex items-center gap-1">
          {!disabled && <IconButton icon={Save} label={tw('workflowSettings.save')} tooltipPosition="left" busy={busy} onClick={() => void save()} />}
          <IconButton icon={X} label={tw('workflowSettings.close')} tooltipPosition="left" onClick={onClose} />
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
        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0">{tw('workflowSettings.variables')}</span>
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
      <div className="space-y-1 text-xs text-foreground-muted">
        <label className="block space-y-1">
          <span className="block">{tw('workflowSettings.testNumbers')}</span>
          <textarea aria-label={tw('workflowSettings.testNumbers')} rows={3} className={fieldInputCls} disabled={disabled} placeholder="+919876543210" value={tests} onChange={e => setTests(e.target.value)} />
        </label>
        {testError && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{testError}</p>}
        <p className="text-[11px]">{tw('workflowSettings.testNumbersHelp')}</p>
      </div>
      <div className="space-y-2 text-xs text-foreground-muted">
        <span>{tw('workflowSettings.resetHistory')}</span>
        {(s.testNumbers ?? []).map(n => resetRow(n, n))}
        <div className="flex items-center gap-1.5">
          <TextInput className="min-w-0" aria-label={tw('workflowSettings.resetOther')} disabled={disabled || resetting} placeholder="+919876543210" value={resetNumber} onChange={e => setResetNumber(e.target.value)} />
          <IconButton icon={RotateCcw} label={tw('workflowSettings.resetOtherAction')} variant="danger" disabled={disabled || resetting || !isE164(resetNumber.trim())} onClick={() => setConfirmReset(resetNumber.trim())} />
        </div>
        {confirmReset !== null && !(s.testNumbers ?? []).includes(confirmReset) && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 truncate font-mono text-foreground" title={confirmReset}>{confirmReset}</span>
            <FormButton type="button" variant="secondary" disabled={resetting} onClick={() => void resetHistory(confirmReset)}>{tw('workflowSettings.resetConfirmYes')}</FormButton>
            <IconButton icon={X} label={tw('workflowSettings.resetKeep')} onClick={() => setConfirmReset(null)} />
          </div>
        )}
        {resetMsg && <p role={resetMsg.ok ? undefined : 'alert'} aria-live="polite" className={resetMsg.ok ? 'text-xs text-green-700 dark:text-green-400' : 'text-xs text-red-600 dark:text-red-400'}>{resetMsg.text}</p>}
        <p className="text-[11px]">{tw('workflowSettings.resetHelp')}</p>
      </div>
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      {saved && <p className="text-xs text-green-700 dark:text-green-400" aria-live="polite">{tw('workflowSettings.saved')}</p>}
    </div>
  )
}
