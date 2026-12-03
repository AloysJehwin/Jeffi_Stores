'use client'

import { useCallback, useEffect, useState } from 'react'
import { Eraser, Trash2, X } from 'lucide-react'
import { api, when } from '@/components/admin/kit/core'
import { FormButton, FormField, NumberInput, TextInput } from '@/components/admin/kit/form'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import { WF_API, type WorkflowGlobalSettings, type WorkflowSecretRow } from '../workflows/types'

const snake = (v: string) => v.toUpperCase().replace(/[^A-Z0-9_]/g, '_').replace(/^[^A-Z]+/, '').slice(0, 64)

/** The Settings tab: run-history retention, failure alerts, cleanup and the secrets workflows can use in HTTP headers. */
export default function WorkflowSettingsClient() {
  const toast = useActionToast()
  const [settings, setSettings] = useState<WorkflowGlobalSettings | null>(null)
  const [days, setDays] = useState('')
  const [alertAll, setAlertAll] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [cleaning, setCleaning] = useState(false)
  const [confirmClean, setConfirmClean] = useState(false)
  const [secrets, setSecrets] = useState<WorkflowSecretRow[] | null>(null)
  const [name, setName] = useState('')
  const [value, setValue] = useState('')
  const [adding, setAdding] = useState(false)
  const [confirming, setConfirming] = useState<string | null>(null)

  const loadSettings = useCallback(async () => {
    const { ok, data } = await api<{ settings: WorkflowGlobalSettings }>(`${WF_API}/settings`)
    if (!ok) return setError(data.error || 'Could not load the settings')
    setError(null)
    setSettings(data.settings)
    setDays(String(data.settings.retentionDays))
    setAlertAll(data.settings.alertOnFailure)
  }, [])
  const loadSecrets = useCallback(async () => {
    const { ok, data } = await api<{ secrets: WorkflowSecretRow[] }>(`${WF_API}/secrets`)
    if (ok) setSecrets(data.secrets)
    else toast.error(data.error || 'Could not load the secrets')
  }, [toast])
  useEffect(() => {
    loadSettings()
    loadSecrets()
  }, [loadSettings, loadSecrets])

  const n = Number(days)
  const daysOk = Number.isInteger(n) && n >= 1 && n <= 3650

  async function save() {
    setSaving(true)
    const { ok, data } = await api<{ settings: WorkflowGlobalSettings }>(`${WF_API}/settings`, { method: 'PUT', json: { retentionDays: n, alertOnFailure: alertAll } })
    setSaving(false)
    if (!ok) return toast.error(data.error || 'Could not save the settings')
    toast.success('Settings saved')
    setSettings(data.settings)
  }
  async function cleanup() {
    setCleaning(true)
    const { ok, data } = await api(`${WF_API}/settings/cleanup`, { method: 'POST' })
    setCleaning(false)
    if (!ok) return toast.error(data.error || 'Could not clean up')
    toast.success('Cleanup done')
    await loadSettings()
  }
  async function addSecret() {
    setAdding(true)
    const { ok, data } = await api(`${WF_API}/secrets`, { method: 'POST', json: { name, value } })
    setAdding(false)
    setValue('')
    if (!ok) return toast.error(data.error || 'Could not save the secret')
    toast.success('Secret saved')
    setName('')
    loadSecrets()
  }
  async function removeSecret(id: string) {
    const { ok, data } = await api(`${WF_API}/secrets/${id}`, { method: 'DELETE' })
    setConfirming(null)
    if (!ok) return toast.error(data.error || 'Could not delete the secret')
    toast.success('Secret deleted')
    loadSecrets()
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
            <p className="text-xs text-foreground-muted">{last ? `Last cleanup: ${when(last.at)}, removed ${last.runs} runs and ${last.executions} executions` : 'No cleanup yet'}</p>
            <FormButton type="button" pending={saving} pendingLabel="Saving…" disabled={!daysOk} onClick={save}>Save</FormButton>
          </div>
        )}
      </Card>

      <Card title="Secrets" hint="Use as {{secrets.NAME}} in an HTTP request's headers.">
        <div className="mb-4 flex flex-wrap items-end gap-2">
          <div className="w-56">
            <FormField label="Name" htmlFor="wf-secret-name">
              <TextInput id="wf-secret-name" aria-label="Secret name" className="font-mono" placeholder="API_KEY" value={name} onChange={e => setName(snake(e.target.value))} />
            </FormField>
          </div>
          <div className="w-64">
            <FormField label="Value" htmlFor="wf-secret-value">
              <TextInput id="wf-secret-value" aria-label="Secret value" type="password" autoComplete="new-password" value={value} onChange={e => setValue(e.target.value)} />
            </FormField>
          </div>
          <FormButton type="button" pending={adding} pendingLabel="Saving…" disabled={!name || !value} onClick={addSecret}>Save secret</FormButton>
        </div>
        <p className="mb-3 text-xs text-foreground-muted">Saving an existing name replaces its value. A value is never shown again.</p>
        {!secrets ? (
          <div className="h-12 animate-pulse rounded-lg bg-surface-secondary" />
        ) : !secrets.length ? (
          <p className="py-4 text-center text-sm text-foreground-muted">No secrets yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-default text-left text-xs text-foreground-muted">
                {['Name', 'Hint', 'Updated', ''].map(h => (
                  <th key={h} className="px-2 py-2 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {secrets.map(s => (
                <tr key={s.id} className="border-b border-border-default/60 last:border-0">
                  <td className="px-2 py-2 font-mono">{s.name}</td>
                  <td className="px-2 py-2 text-foreground-muted">{s.hint ?? '-'}</td>
                  <td className="whitespace-nowrap px-2 py-2">{when(s.updated_at)}</td>
                  <td className="px-2 py-2 text-right">
                    {confirming === s.id ? (
                      <button type="button" className="text-xs font-medium text-red-600 hover:underline dark:text-red-400" onClick={() => removeSecret(s.id)}>Confirm delete</button>
                    ) : (
                      <IconButton icon={Trash2} label={`Delete ${s.name}`} size="sm" variant="danger" onClick={() => setConfirming(s.id)} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  )
}
