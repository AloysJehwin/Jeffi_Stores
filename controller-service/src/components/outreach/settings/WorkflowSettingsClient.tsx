'use client'

import { useCallback, useEffect, useState } from 'react'
import { Eraser, X } from 'lucide-react'
import { api, when } from '@/components/admin/kit/core'
import { FormButton, FormField, NumberInput } from '@/components/admin/kit/form'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import { SearchPicker } from '../workflows/Inspector'
import { WF_API, type WorkflowGlobalSettings } from '../workflows/types'
import ConnectionsPanel from './ConnectionsPanel'

/** The Settings tab: run-history retention, failure alerts, the default error workflow, cleanup and the names of the secrets HTTP headers can use. */
export default function WorkflowSettingsClient() {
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
    if (!ok) return setError(data.error || 'Could not load the settings')
    setError(null)
    setSettings(data.settings)
    setDays(String(data.settings.retentionDays))
    setAlertAll(data.settings.alertOnFailure)
    setErrorWf(data.settings.errorWorkflowId ?? '')
  }, [])
  const loadSecrets = useCallback(async () => {
    const { ok, data } = await api<{ secrets: string[] }>(`${WF_API}/secrets`)
    if (ok) setSecrets(data.secrets)
    else toast.error(data.error || 'Could not load the secrets')
  }, [toast])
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
    if (!ok) return toast.error(data.error || 'Could not save the settings')
    toast.success('Settings saved')
    setSettings(data.settings)
    setErrorWf(data.settings.errorWorkflowId ?? '')
  }
  async function cleanup() {
    setCleaning(true)
    const { ok, data } = await api(`${WF_API}/settings/cleanup`, { method: 'POST' })
    setCleaning(false)
    if (!ok) return toast.error(data.error || 'Could not clean up')
    toast.success('Cleanup done')
    await loadSettings()
  }

  const last = settings?.lastCleanup

  return (
    <div className="space-y-5">
      <Card
        title="Run history"
        hint="How long finished runs and executions are kept."
        action={
          // Deletes run history, so it asks first.
          confirmClean ? (
            <div className="flex items-center gap-2">
              <FormButton type="button" variant="secondary" onClick={() => { setConfirmClean(false); void cleanup() }}>Delete old runs now</FormButton>
              <IconButton icon={X} label="Keep them" onClick={() => setConfirmClean(false)} />
            </div>
          ) : (
            <IconButton icon={Eraser} label="Clean up now" busy={cleaning} onClick={() => setConfirmClean(true)} />
          )
        }
      >
        {error ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>
        ) : !settings ? (
          <div className="h-24 animate-pulse rounded-lg bg-surface-secondary" />
        ) : (
          <div className="space-y-4">
            <FormField label="Keep finished runs for (days)" htmlFor="wf-retention-days" hint="A workflow can override the days in its own settings.">
              <div className="w-32">
                <NumberInput id="wf-retention-days" min={1} max={3650} value={days} onChange={e => setDays(e.target.value)} />
              </div>
            </FormField>
            <div className="flex items-center gap-2">
              <Toggle checked={alertAll} onChange={setAlertAll} label="Alert on every failed run" />
              <span className="text-xs text-foreground-muted">A bell notification for all workflows</span>
            </div>
            <FormField label="Default error workflow" htmlFor="wf-error-workflow" hint='Runs when any workflow fails and has no error workflow of its own. It must start with "On workflow error".'>
              <SearchPicker label="Default error workflow" value={errorWf} onChange={setErrorWf} clearable options={workflows.map(w => ({ value: w.id, label: w.name, hint: w.status === 'active' ? undefined : w.status }))} placeholder="Search workflows…" />
            </FormField>
            <p className="text-xs text-foreground-muted">{last ? `Last cleanup: ${when(last.at)}, removed ${last.runs} runs and ${last.executions} executions` : 'No cleanup yet'}</p>
            <FormButton type="button" pending={saving} pendingLabel="Saving…" disabled={!daysOk} onClick={save}>Save</FormButton>
          </div>
        )}
      </Card>

      <Card title="Secrets" hint="Use as {{secrets.NAME}} in an HTTP request's headers.">
        <p className="mb-3 text-xs text-foreground-muted">Add WORKFLOW_SECRET_NAME to the platform secrets, then redeploy. Values are never shown here.</p>
        {!secrets ? (
          <div className="h-12 animate-pulse rounded-lg bg-surface-secondary" />
        ) : !secrets.length ? (
          <p className="py-4 text-center text-sm text-foreground-muted">No secrets yet.</p>
        ) : (
          <ul className="divide-y divide-border-default/60 text-sm">
            {secrets.map(s => (
              <li key={s} className="px-2 py-2 font-mono">{s}</li>
            ))}
          </ul>
        )}
      </Card>

      <ConnectionsPanel />
    </div>
  )
}
