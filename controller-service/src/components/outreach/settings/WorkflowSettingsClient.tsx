'use client'

import { useCallback, useEffect, useState } from 'react'
import { Eraser, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import { FormButton, FormField, NumberInput } from '@/components/admin/kit/form'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import { useRunText } from '../runs/run-text'
import { SearchPicker } from '../workflows/Inspector'
import { useNodeText } from '../workflows/node-text'
import { WF_API, type WorkflowGlobalSettings } from '../workflows/types'
import ConnectionsPanel from './ConnectionsPanel'

/** The Settings tab: run-history retention, failure alerts, the default error workflow, cleanup and the names of the secrets HTTP headers can use. */
export default function WorkflowSettingsClient() {
  const ts = useTranslations('controller.workflows.settings')
  const rt = useRunText()
  const nt = useNodeText()
  const toast = useActionToast()
  const [settings, setSettings] = useState<WorkflowGlobalSettings | null>(null)
  const [days, setDays] = useState('')
  const [alertAll, setAlertAll] = useState(false)
  const [errorWf, setErrorWf] = useState('')
  const [workflows, setWorkflows] = useState<{ id: string; name: string; status: string }[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [cleaning, setCleaning] = useState(false)
  const [confirmClean, setConfirmClean] = useState(false)
  const [secrets, setSecrets] = useState<string[] | null>(null)

  const loadSettings = useCallback(async () => {
    const { ok, data } = await api<{ settings: WorkflowGlobalSettings }>(`${WF_API}/settings`)
    if (!ok) return setError(data.error || ts('loadFailed'))
    setError(null)
    setSettings(data.settings)
    setDays(String(data.settings.retentionDays))
    setAlertAll(data.settings.alertOnFailure)
    setErrorWf(data.settings.errorWorkflowId ?? '')
  }, [ts])
  const loadSecrets = useCallback(async () => {
    const { ok, data } = await api<{ secrets: string[] }>(`${WF_API}/secrets`)
    if (ok) setSecrets(data.secrets)
    else toast.error(data.error || ts('secretsFailed'))
  }, [toast, ts])
  const loadWorkflows = useCallback(async () => {
    const { ok, data } = await api<{ workflows?: { id: string; name: string; status: string }[] }>(WF_API)
    if (ok) setWorkflows(data.workflows ?? [])
  }, [])
  useEffect(() => {
    loadSettings()
    loadSecrets()
    loadWorkflows()
  }, [loadSettings, loadSecrets, loadWorkflows])

  const n = Number(days)
  const daysOk = Number.isInteger(n) && n >= 1 && n <= 3650

  async function save() {
    setSaving(true)
    const { ok, data } = await api<{ settings: WorkflowGlobalSettings }>(`${WF_API}/settings`, { method: 'PUT', json: { retentionDays: n, alertOnFailure: alertAll, ...(errorWf !== (settings?.errorWorkflowId ?? '') ? { errorWorkflowId: errorWf || null } : {}) } })
    setSaving(false)
    if (!ok) return toast.error(data.error || ts('saveFailed'))
    toast.success(ts('saved'))
    setSettings(data.settings)
    setErrorWf(data.settings.errorWorkflowId ?? '')
  }
  async function cleanup() {
    setCleaning(true)
    const { ok, data } = await api(`${WF_API}/settings/cleanup`, { method: 'POST' })
    setCleaning(false)
    if (!ok) return toast.error(data.error || ts('cleanFailed'))
    toast.success(ts('cleaned'))
    await loadSettings()
  }

  const last = settings?.lastCleanup
  // i18n-keys: controller.workflows.settings.status.*
  const statusHint = (s: string) => (s === 'active' ? undefined : ts.has(`status.${s}`) ? ts(`status.${s}`) : s)

  return (
    <div className="space-y-5 max-md:space-y-4">
      <Card
        title={ts('history')}
        hint={ts('historyHint')}
        action={
          // Deletes run history, so it asks first.
          confirmClean ? (
            <div className="flex items-center gap-2">
              <FormButton type="button" variant="secondary" onClick={() => { setConfirmClean(false); void cleanup() }}>{ts('deleteNow')}</FormButton>
              <IconButton icon={X} label={ts('keep')} onClick={() => setConfirmClean(false)} />
            </div>
          ) : (
            <IconButton icon={Eraser} label={ts('cleanNow')} busy={cleaning} onClick={() => setConfirmClean(true)} />
          )
        }
      >
        {error ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>
        ) : !settings ? (
          <div className="h-24 animate-pulse rounded-lg bg-surface-secondary" />
        ) : (
          <div className="space-y-4">
            <FormField label={ts('keepDays')} htmlFor="wf-retention-days" hint={ts('keepDaysHint')}>
              <div className="w-32">
                <NumberInput id="wf-retention-days" min={1} max={3650} value={days} onChange={e => setDays(e.target.value)} />
              </div>
            </FormField>
            <div className="flex flex-wrap items-center gap-2">
              <Toggle checked={alertAll} onChange={setAlertAll} label={ts('alert')} />
              <span className="min-w-0 text-xs text-foreground-muted">{ts('alertHint')}</span>
            </div>
            <FormField label={ts('errorWorkflow')} htmlFor="wf-error-workflow" hint={ts('errorWorkflowHint', { node: nt.label('trigger.error') })}>
              <SearchPicker label={ts('errorWorkflow')} value={errorWf} onChange={setErrorWf} clearable options={workflows.map(w => ({ value: w.id, label: w.name, hint: statusHint(w.status) }))} placeholder={ts('searchWorkflows')} />
            </FormField>
            <p className="text-xs text-foreground-muted">{last ? ts('lastCleanup', { when: rt.when(last.at), runs: last.runs, executions: last.executions }) : ts('noCleanup')}</p>
            <FormButton type="button" pending={saving} pendingLabel={ts('saving')} disabled={!daysOk} onClick={save}>{ts('save')}</FormButton>
          </div>
        )}
      </Card>

      <Card title={ts('secrets')} hint={ts('secretsHint')}>
        <p className="mb-3 text-xs text-foreground-muted">{ts('secretsHelp')}</p>
        {!secrets ? (
          <div className="h-12 animate-pulse rounded-lg bg-surface-secondary" />
        ) : !secrets.length ? (
          <p className="py-4 text-center text-sm text-foreground-muted">{ts('noSecrets')}</p>
        ) : (
          <ul className="divide-y divide-border-default/60 text-sm">
            {secrets.map(s => (
              <li key={s} className="break-all px-2 py-2 font-mono">{s}</li>
            ))}
          </ul>
        )}
      </Card>

      <ConnectionsPanel />
    </div>
  )
}
