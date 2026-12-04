'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, CircleAlert, Copy, KeyRound, Loader2, Zap } from 'lucide-react'
import { api, btnGhost, when } from '@/components/admin/kit/core'
import { Panel } from '@/components/admin/providers/parts'
import { CENTRAL_ENV, CENTRAL_URL, type CentralProvidersPayload, type CentralStatus } from '@controller/lib/providers/central-model'

// The platform's own Razorpay and Delhivery accounts. Jeffi Stores collects and ships on them; stores without their own
// account use them too. Their keys live in the platform secrets: the page shows their state, what runs on them and
// masked hints, and tests them.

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
  if (!s.configured) return { label: 'Not set', ...RED }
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
      <p className="mt-1.5 truncate font-mono text-sm text-foreground" title={s.hint ?? undefined}>{s.hint ?? 'No key'}</p>
      <p className="mt-0.5 text-xs text-foreground-muted">Used by {s.configured ? usedBy(provider, s) : 'nothing yet'}</p>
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
      <code className="min-w-0 truncate font-mono text-xs" title={url}>{url}</code>
      <button
        type="button"
        aria-label="Copy webhook URL"
        className="inline-flex h-control shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border-default px-2 text-xs text-foreground hover:bg-surface-secondary"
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

function Card({
  provider,
  title,
  description,
  breaks,
  status,
  canWrite,
  runs,
}: {
  provider: Provider
  title: string
  description: string
  /** One line on what stops working while the account is not set. */
  breaks: string
  status: CentralStatus
  canWrite: boolean
  runs: { label: string; value?: string }[]
}) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const h = health(status)
  const env = CENTRAL_ENV[provider].join(', ')

  const test = async () => {
    setBusy(true)
    setResult(null)
    const { ok, data } = await api(CENTRAL_URL, { method: 'POST', json: { provider } })
    setBusy(false)
    setResult({ ok: ok && data.ok !== false, message: data.message || data.error || (ok ? 'Done.' : 'Something went wrong.'), at: new Date().toISOString() })
  }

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
        {!status.configured && (
          <div className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/5 px-4 py-3">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0 text-sm">
              <p className="font-medium text-foreground">The {title} account is not set</p>
              <p className="mt-0.5 text-xs text-foreground-muted">{breaks}</p>
              <p className="mt-1 text-xs text-foreground-muted [overflow-wrap:anywhere]">
                Add <code className="font-mono">{env}</code> to the platform secrets, then redeploy.
              </p>
            </div>
          </div>
        )}

        {status.configured && (
          <>
            <section aria-label={`${title} account`}>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">Account</h4>
              <dl className="mt-1 divide-y divide-border-default">
                <Row label="Platform secrets">
                  <code className="font-mono text-xs [overflow-wrap:anywhere]">{env}</code>
                </Row>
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

        {canWrite && status.configured && (
          <button type="button" className={`${btnGhost} whitespace-nowrap`} disabled={busy} onClick={test}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
            {busy ? 'Testing…' : 'Test connection'}
          </button>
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
          runs={[
            { label: "Jeffi Stores' own collections" },
            { label: 'Wallet top-ups' },
            { label: 'Workspace subscriptions' },
            { label: 'Route payouts', value: stores(rz.usage.storesOnRoute) },
            { label: 'Stores on their own Razorpay', value: n(rz.usage.storesOwn) },
          ]}
        />
        <Card
          provider="delhivery"
          title="Delhivery"
          description="The platform's shipping account."
          breaks="Without it Jeffi Stores cannot ship, and stores on the platform account cannot book shipments."
          status={dl}
          canWrite={canWrite}
          runs={[
            { label: "Jeffi Stores' shipments" },
            { label: 'Stores on the platform account, billed to their wallets', value: n(dl.usage.storesOnPlatform) },
            { label: 'Stores on their own Delhivery', value: n(dl.usage.storesOwn) },
          ]}
        />
      </div>
    </div>
  )
}
