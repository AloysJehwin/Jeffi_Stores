'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, CircleAlert, Copy, KeyRound, Loader2, Trash2, Zap } from 'lucide-react'
import { ActionButton } from '@/components/admin/kit'
import { api, btnGhost, btnPrimary, inputCls, when } from '@/components/admin/kit/core'
import { Panel } from '@/components/admin/providers/parts'
import { CENTRAL_URL, type CentralProvidersPayload, type CentralStatus } from '@controller/lib/providers/central-model'

// The platform's own Razorpay and Delhivery accounts. Jeffi Stores collects and ships on them; stores without their own
// account use them too. Entered here, stored encrypted, never shown again: the page shows where the account in force
// comes from, what runs on it, and masked hints only.

type Provider = 'razorpay' | 'delhivery'
type Result = { ok: boolean; message: string; at: string }
type Health = { label: string; dot: string; text: string }

const ago = (iso: string | null | undefined): string => {
  const m = iso ? Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000)) : NaN
  if (Number.isNaN(m)) return 'none yet'
  if (m < 2) return 'just now'
  if (m < 60) return `${m} minutes ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}

const GREEN: Omit<Health, 'label'> = { dot: 'bg-green-500', text: 'text-green-700 dark:text-green-400' }
const AMBER: Omit<Health, 'label'> = { dot: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-400' }
const RED: Omit<Health, 'label'> = { dot: 'bg-red-500', text: 'text-red-600 dark:text-red-400' }

function health(s: CentralStatus): Health {
  if (s.source === 'none') return { label: 'Not set', ...RED }
  if (s.source === 'env') return { label: 'Using env fallback', ...AMBER }
  if (s.mode === 'test') return { label: 'Test mode', ...AMBER }
  return { label: 'Live', ...GREEN }
}

const n = (v: number | undefined) => (v ?? 0).toLocaleString('en-IN')
const stores = (v: number | undefined) => `${n(v)} ${v === 1 ? 'store' : 'stores'}`

function usedBy(provider: Provider, s: CentralStatus): string {
  return provider === 'razorpay'
    ? `Jeffi Stores + ${stores(s.usage.storesOnRoute)} on Route`
    : `Jeffi Stores + ${stores(s.usage.storesOnPlatform)} on the platform account`
}

function Tile({ name, s, provider }: { name: string; s: CentralStatus; provider: Provider }) {
  const h = health(s)
  return (
    <a href={`#central-${provider}`} className="block min-w-0 rounded-xl border border-border-default bg-surface-elevated px-4 py-3 transition-colors hover:border-accent-400">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-xs font-medium uppercase tracking-wide text-foreground-muted">{name}</p>
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium ${h.text}`}>
          <span aria-hidden className={`h-2 w-2 rounded-full ${h.dot}`} />
          {h.label}
        </span>
      </div>
      <p className="mt-1.5 truncate font-mono text-sm text-foreground">{s.hint ?? 'No key'}</p>
      <p className="mt-0.5 text-xs text-foreground-muted">Used by {s.source === 'none' ? 'nothing yet' : usedBy(provider, s)}</p>
    </a>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-start sm:gap-4">
      <dt className="shrink-0 text-xs text-foreground-muted sm:w-36">{label}</dt>
      <dd className="min-w-0 text-sm text-foreground">{children}</dd>
    </div>
  )
}

function Check_({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 ${ok ? 'text-green-700 dark:text-green-400' : 'text-amber-700 dark:text-amber-400'}`}>
      {ok ? <Check className="h-3.5 w-3.5" /> : <CircleAlert className="h-3.5 w-3.5" />}
      {children}
    </span>
  )
}

function CopyUrl({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <span className="flex min-w-0 items-center gap-2">
      <code className="min-w-0 truncate font-mono text-xs">{url}</code>
      <button
        type="button"
        aria-label="Copy webhook URL"
        className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border-default px-2 text-xs text-foreground hover:bg-surface-secondary"
        onClick={() => {
          void navigator.clipboard?.writeText(url).then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          })
        }}
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </span>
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
  breaks,
  status,
  canWrite,
  fields,
  runs,
  ready,
  payload,
  onStatus,
}: {
  provider: Provider
  title: string
  description: string
  /** One line on what stops working while the account is not set. */
  breaks: string
  status: CentralStatus
  canWrite: boolean
  fields: { key: string; label: string; secret?: boolean; placeholder?: string }[]
  runs: { label: string; value?: string }[]
  ready: (form: Record<string, string>) => boolean
  payload: (form: Record<string, string>) => Record<string, string>
  onStatus: (s: CentralStatus) => void
}) {
  const [form, setForm] = useState<Record<string, string>>({})
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<'save' | 'test' | 'clear' | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const none = status.source === 'none'
  const h = health(status)
  const showForm = canWrite && (none || open)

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
    if (action === 'save' && ok) {
      setForm({})
      setOpen(false)
    }
    setResult({
      ok: ok && data.ok !== false,
      message: action === 'clear' && ok ? 'Saved account cleared.' : data.message || data.error || (ok ? 'Done.' : 'Something went wrong.'),
      at: new Date().toISOString(),
    })
  }

  const source =
    status.source === 'saved'
      ? `Saved in the controller${status.savedAt ? ` on ${when(status.savedAt)}` : ''}${status.savedBy ? ` by ${status.savedBy}` : ''}`
      : status.source === 'env'
        ? 'From the server env'
        : 'Not set'

  return (
    <Panel
      id={`central-${provider}`}
      title={title}
      description={description}
      actions={
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium ${h.text}`}>
          <span aria-hidden className={`h-2 w-2 rounded-full ${h.dot}`} />
          {h.label}
        </span>
      }
    >
      <div className="space-y-4">
        {none && (
          <div className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/5 px-4 py-3">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0 text-sm">
              <p className="font-medium text-foreground">Add the {title} account</p>
              <p className="mt-0.5 text-xs text-foreground-muted">{breaks}</p>
            </div>
          </div>
        )}

        {!none && (
          <>
            <section aria-label={`${title} account`}>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">Account</h4>
              <dl className="mt-1 divide-y divide-border-default">
                <Row label="Source">{source}</Row>
                {status.hint && (
                  <Row label={provider === 'razorpay' ? 'Key id' : 'API token'}>
                    <span className="font-mono text-xs">{status.hint}</span>
                  </Row>
                )}
                {provider === 'razorpay' && (
                  <>
                    <Row label="Mode">{status.mode ?? '-'}</Row>
                    <Row label="Secrets">
                      <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                        <Check_ ok={!!status.secretSet}>Key secret {status.secretSet ? 'set' : 'not set'}</Check_>
                        <Check_ ok={!!status.webhookSecretSet}>Webhook secret {status.webhookSecretSet ? 'set' : 'not set'}</Check_>
                      </span>
                    </Row>
                    {status.webhookUrl && (
                      <Row label="Webhook URL">
                        <CopyUrl url={status.webhookUrl} />
                      </Row>
                    )}
                    <Row label="Last webhook">
                      <span className={status.lastWebhookAt ? '' : 'text-foreground-muted'}>
                        Last webhook received {ago(status.lastWebhookAt)}
                      </span>
                    </Row>
                  </>
                )}
              </dl>
            </section>

            <section aria-label={`Runs on this ${title} account`}>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">Runs on this account</h4>
              <ul className="mt-1 divide-y divide-border-default text-sm">
                {runs.map(r => (
                  <li key={r.label} className="flex items-center justify-between gap-3 py-1.5">
                    <span className="min-w-0 text-foreground">{r.label}</span>
                    {r.value && <span className="shrink-0 whitespace-nowrap tabular-nums text-xs text-foreground-muted">{r.value}</span>}
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}

        {canWrite && (
          <div className="flex flex-wrap items-center gap-2">
            {!none && (
              <button type="button" className={`${btnGhost} whitespace-nowrap`} disabled={!!busy} onClick={() => run('test')}>
                {busy === 'test' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
                {busy === 'test' ? 'Testing…' : 'Test connection'}
              </button>
            )}
            {!none && (
              <button type="button" className={`${btnGhost} whitespace-nowrap`} aria-expanded={open} disabled={!!busy} onClick={() => setOpen(o => !o)}>
                {open ? 'Cancel update' : 'Update credentials'}
              </button>
            )}
            {!none && (
              <span className="inline-flex items-center gap-2">
                <ActionButton
                  action={{
                    label: 'Clear',
                    icon: Trash2,
                    danger: true,
                    onClick: () => run('clear'),
                    disabled: !!busy || status.source === 'env',
                    confirm: { title: `Clear the saved ${title} account?`, message: 'The account from the server env is used instead, if there is one. Otherwise nothing is set and payments or shipping that need it fail.', variant: 'danger' },
                  }}
                />
                {status.source === 'env' && <span className="text-xs text-foreground-muted">The server env is the fallback; there is nothing saved to clear.</span>}
              </span>
            )}
          </div>
        )}

        {showForm && (
          <div className="space-y-3 rounded-lg border border-border-default bg-surface-secondary/40 p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              {fields.map(f => (
                <Field key={f.key} label={f.label} secret={f.secret} placeholder={f.placeholder} value={form[f.key] ?? ''} onChange={v => setForm({ ...form, [f.key]: v })} />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={`${btnPrimary} whitespace-nowrap`} disabled={!ready(form) || !!busy} onClick={() => run('save')}>
                {busy === 'save' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {busy === 'save' ? 'Checking…' : status.source === 'saved' ? 'Replace' : 'Save'}
              </button>
              <span className="text-xs text-foreground-muted">The credentials are checked with {title} before they are saved.</span>
            </div>
          </div>
        )}

        {result && (
          <p
            role="status"
            className={`flex items-start gap-1.5 rounded-lg border px-3 py-2 text-xs ${result.ok ? 'border-green-500/40 bg-green-500/5 text-green-700 dark:text-green-400' : 'border-red-500/40 bg-red-500/5 text-red-600 dark:text-red-400'}`}
          >
            {result.ok ? <Check className="mt-px h-3.5 w-3.5 shrink-0" /> : <CircleAlert className="mt-px h-3.5 w-3.5 shrink-0" />}
            <span className="min-w-0 break-words">
              {result.message} <span className="whitespace-nowrap text-foreground-muted">{when(result.at)}</span>
            </span>
          </p>
        )}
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

  const rz = data.razorpay
  const dl = data.delhivery
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Tile name="Razorpay" s={rz} provider="razorpay" />
        <Tile name="Delhivery" s={dl} provider="delhivery" />
      </div>
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
        <Card
          provider="razorpay"
          title="Razorpay"
          description="The platform's money account."
          breaks="Without it Jeffi Stores cannot collect, wallet top-ups and workspace subscriptions fail, and stores without their own account cannot be paid out."
          status={rz}
          canWrite={canWrite}
          fields={[
            { key: 'key_id', label: 'Key id', secret: false, placeholder: 'rzp_live_…' },
            { key: 'key_secret', label: 'Key secret' },
            { key: 'webhook_secret', label: rz.webhookSecretSet ? 'Webhook secret (blank keeps the current one)' : 'Webhook secret' },
          ]}
          runs={[
            { label: "Jeffi Stores' own collections" },
            { label: 'Wallet top-ups' },
            { label: 'Workspace subscriptions' },
            { label: 'Route payouts', value: stores(rz.usage.storesOnRoute) },
            { label: 'Stores on their own Razorpay', value: n(rz.usage.storesOwn) },
          ]}
          ready={f => !!f.key_id?.trim() && !!f.key_secret?.trim()}
          payload={f => ({ key_id: f.key_id ?? '', key_secret: f.key_secret ?? '', webhook_secret: f.webhook_secret ?? '' })}
          onStatus={s => setData(d => d && { ...d, razorpay: s })}
        />
        <Card
          provider="delhivery"
          title="Delhivery"
          description="The platform's shipping account."
          breaks="Without it Jeffi Stores cannot ship, and stores on the platform account cannot book shipments."
          status={dl}
          canWrite={canWrite}
          fields={[{ key: 'token', label: 'API token' }]}
          runs={[
            { label: "Jeffi Stores' shipments" },
            { label: 'Stores on the platform account, billed to their wallets', value: n(dl.usage.storesOnPlatform) },
            { label: 'Stores on their own Delhivery', value: n(dl.usage.storesOwn) },
          ]}
          ready={f => !!f.token?.trim()}
          payload={f => ({ token: f.token ?? '' })}
          onStatus={s => setData(d => d && { ...d, delhivery: s })}
        />
      </div>
    </div>
  )
}
