'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, CircleAlert, Loader2, Trash2 } from 'lucide-react'
import { ActionButton } from '@/components/admin/kit'
import { Badge, api, btnGhost, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { Panel, StatusLine } from '@/components/admin/providers/parts'
import { CENTRAL_URL, type CentralProvidersPayload, type CentralSource, type CentralStatus } from '@controller/lib/providers/central-model'

// The platform's own Razorpay and Delhivery accounts. Jeffi Stores collects and ships on them; stores without their own
// account use them too. Entered here, stored encrypted, never shown again: a card shows where the account in force comes
// from (saved in the controller, the server env, or not set) and masked hints only.

type Provider = 'razorpay' | 'delhivery'
type Result = { ok: boolean; message: string }

const SOURCE_LABEL: Record<CentralSource, string> = { saved: 'Saved in the controller', env: 'From the server env', none: 'Not set' }

function Outcome({ r }: { r: Result | null }) {
  if (!r) return null
  return (
    <p role="status" className={`flex items-start gap-1 text-xs ${r.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
      {r.ok ? <Check className="mt-px h-3.5 w-3.5 shrink-0" /> : <CircleAlert className="mt-px h-3.5 w-3.5 shrink-0" />}
      {r.message}
    </p>
  )
}

function Field({ label, value, onChange, placeholder, secret = true }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; secret?: boolean }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-foreground-secondary">{label}</span>
      <input
        type={secret ? 'password' : 'text'}
        className={`${inputCls} w-full font-mono`}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        value={value}
        onChange={e => onChange(e.target.value)}
      />
    </label>
  )
}

function Card({
  provider,
  title,
  description,
  status,
  canWrite,
  fields,
  hints,
  ready,
  payload,
  onStatus,
}: {
  provider: Provider
  title: string
  description: string
  status: CentralStatus
  canWrite: boolean
  fields: { key: string; label: string; secret?: boolean; placeholder?: string }[]
  hints: React.ReactNode
  /** The save button is enabled once every required field has a value. */
  ready: (form: Record<string, string>) => boolean
  payload: (form: Record<string, string>) => Record<string, string>
  onStatus: (s: CentralStatus) => void
}) {
  const [form, setForm] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<'save' | 'test' | 'clear' | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const set = status.source !== 'none'

  const run = async (action: 'save' | 'test' | 'clear') => {
    setBusy(action)
    setResult(null)
    const { ok, data } =
      action === 'save'
        ? await api(CENTRAL_URL, { method: 'PUT', json: { provider, ...payload(form) } })
        : action === 'clear'
          ? await api(`${CENTRAL_URL}?provider=${provider}`, { method: 'DELETE' })
          : await api(CENTRAL_URL, { method: 'POST', json: { provider } })
    setBusy(null)
    if (data.status) onStatus(data.status)
    if (action === 'save' && ok) setForm({})
    setResult({
      ok: ok && data.ok !== false,
      message: action === 'clear' && ok ? 'Saved account cleared.' : data.message || data.error || (ok ? 'Done.' : 'Something went wrong.'),
    })
  }

  return (
    <Panel
      id={`central-${provider}`}
      title={title}
      description={description}
      actions={status.mode ? <Badge tone={status.mode === 'live' ? 'green' : 'amber'}>{status.mode}</Badge> : undefined}
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <StatusLine ok={set}>{SOURCE_LABEL[status.source]}</StatusLine>
          {status.hint && (
            <StatusLine ok mono>
              {status.hint}
            </StatusLine>
          )}
        </div>
        {hints}
        {canWrite && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {fields.map(f => (
                <Field key={f.key} label={f.label} secret={f.secret} placeholder={f.placeholder} value={form[f.key] ?? ''} onChange={v => setForm({ ...form, [f.key]: v })} />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={btnPrimary} disabled={!ready(form) || !!busy} onClick={() => run('save')}>
                {busy === 'save' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {busy === 'save' ? 'Checking…' : status.source === 'saved' ? 'Replace' : 'Save'}
              </button>
              <button type="button" className={btnGhost} disabled={!set || !!busy} onClick={() => run('test')}>
                {busy === 'test' ? 'Testing…' : 'Test'}
              </button>
              {status.source === 'saved' && (
                <ActionButton
                  action={{
                    label: 'Clear',
                    icon: Trash2,
                    onClick: () => run('clear'),
                    disabled: !!busy,
                    confirm: { title: `Clear the saved ${title} account?`, message: 'The account from the server env is used instead, if there is one. Otherwise nothing is set and payments or shipping that need it fail.' },
                  }}
                />
              )}
            </div>
          </>
        )}
        <Outcome r={result} />
      </div>
    </Panel>
  )
}

export default function CentralProviders({ canWrite }: { canWrite: boolean }) {
  const [data, setData] = useState<CentralProvidersPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    const { ok, data: d } = await api<CentralProvidersPayload>(CENTRAL_URL)
    if (ok) setData(d)
    else setError(d.error || 'Could not load the central providers')
  }, [])
  useEffect(() => {
    load()
  }, [load])

  if (error) return <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
  if (!data)
    return (
      <p role="status" className="text-sm text-foreground-muted">
        Loading…
      </p>
    )

  return (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
      <Card
        provider="razorpay"
        title="Razorpay"
        description="Jeffi Stores collects here, wallet top-ups and workspace subscriptions are paid here, and stores without their own account are paid out through Route from it."
        status={data.razorpay}
        canWrite={canWrite}
        fields={[
          { key: 'key_id', label: 'Key id', secret: false, placeholder: 'rzp_live_…' },
          { key: 'key_secret', label: 'Key secret' },
          { key: 'webhook_secret', label: data.razorpay.webhookSecretSet ? 'Webhook secret (blank keeps the current one)' : 'Webhook secret' },
        ]}
        ready={f => !!f.key_id?.trim() && !!f.key_secret?.trim()}
        payload={f => ({ key_id: f.key_id ?? '', key_secret: f.key_secret ?? '', webhook_secret: f.webhook_secret ?? '' })}
        onStatus={s => setData(d => d && { ...d, razorpay: s })}
        hints={
          <div className="space-y-1 text-xs text-foreground-muted">
            <p>
              Key secret: {data.razorpay.secretSet ? 'set' : 'not set'}. Webhook secret: {data.razorpay.webhookSecretSet ? 'set' : 'not set'}.
            </p>
            {data.razorpay.webhookUrl && (
              <p>
                Webhook URL in the Razorpay dashboard: <code className="font-mono">{data.razorpay.webhookUrl}</code>
              </p>
            )}
            <p>The keys are checked with Razorpay before they are saved.</p>
          </div>
        }
      />
      <Card
        provider="delhivery"
        title="Delhivery"
        description="Jeffi Stores ships here, and stores on the platform Delhivery account ship here too, billed from their wallet."
        status={data.delhivery}
        canWrite={canWrite}
        fields={[{ key: 'token', label: 'API token' }]}
        ready={f => !!f.token?.trim()}
        payload={f => ({ token: f.token ?? '' })}
        onStatus={s => setData(d => d && { ...d, delhivery: s })}
        hints={<p className="text-xs text-foreground-muted">The token is checked with a pincode lookup before it is saved.</p>}
      />
    </div>
  )
}
