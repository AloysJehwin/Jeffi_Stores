'use client'

import { useState } from 'react'
import { KeyRound, LogIn, PackagePlus, RefreshCw, Unplug } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import IconButton from '@/components/ui/IconButton'
import { CopyValue } from '@/components/admin/kit/actions'
import { Badge, api, btnGhost, btnPrimary, when, type Tone } from '@/components/admin/channels/ui'
import { fieldInputCls } from '@/components/admin/kit'
import { useActionToast } from '@/components/admin/kit/toast'
import OwnAppPanel from '@/components/admin/integrations/OwnAppPanel'
import type { MarketplaceConnectionStatus } from '@/lib/marketplace/connection-route'

type Channel = MarketplaceConnectionStatus['channel']
type Mode = 'mock' | 'sandbox' | 'live'

const LABEL: Record<Channel, string> = { myntra: 'Myntra', ajio: 'AJIO', flipkart: 'Flipkart' }
const MODE_OPTIONS = [
  { value: 'mock', label: 'Mock', hint: 'Simulated orders for trying the flow; nothing is sent' },
  { value: 'sandbox', label: 'Sandbox', hint: 'The marketplace test environment' },
  { value: 'live', label: 'Live', hint: 'Real orders, stock and listings' },
]
// AJIO has no seller API: live means its real reports and files, with nothing sent to AJIO.
const FILE_MODE_OPTIONS = [
  { value: 'mock', label: 'Mock', hint: 'Simulated orders for trying the flow' },
  { value: 'live', label: 'Live', hint: 'Real orders from AJIO reports; stock goes out as a file' },
]
const MODE_TONE: Record<Mode, Tone> = { mock: 'muted', sandbox: 'amber', live: 'green' }

export const modeBadge = (mode: Mode | null) => (mode ? <Badge tone={MODE_TONE[mode]}>{mode[0].toUpperCase() + mode.slice(1)}</Badge> : null)

/** Credentials, mode, push URL and token for a marketplace (for AJIO, the file steps instead of a push).
 * Field list comes from the status (MARKETPLACE_FIELDS on the server), so secret values never reach the browser. */
export default function ConnectPanel({
  status,
  canWrite,
  onChanged,
  token: tokenProp,
  onToken,
}: {
  status: MarketplaceConnectionStatus
  canWrite: boolean
  onChanged: (msg?: string) => void
  /** A just-generated push token, held by the parent so it survives this panel remounting. */
  token?: string | null
  onToken?: (token: string) => void
}) {
  const ch = status.channel
  const name = LABEL[ch]
  const url = `/api/admin/${ch}/connection`
  const byFile = ch === 'ajio'
  const modeOptions = byFile ? FILE_MODE_OPTIONS : MODE_OPTIONS
  const [mode, setMode] = useState<Mode>(byFile && status.mode === 'sandbox' ? 'live' : status.mode ?? 'mock')
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(status.fields.map(f => [f.key, f.secret ? '' : f.value ?? '']))
  )
  const [busy, setBusy] = useState<string | null>(null)
  const toast = useActionToast()
  const [localToken, setLocalToken] = useState<string | null>(null)
  const token = tokenProp !== undefined ? tokenProp : localToken
  const setToken = onToken ?? setLocalToken

  const call = async (key: string, path: string, init: RequestInit & { json?: unknown }) => {
    setBusy(key)
    const r = await api(path, init)
    setBusy(null)
    if (!r.ok) toast.error(r.data.error || 'Request failed')
    return r
  }
  const body = { mode, fields: values }

  const test = async () => {
    const r = await call('test', `${url}?action=test`, { method: 'POST', json: body })
    if (r.ok) toast.result({ ok: !!r.data.ok, text: r.data.ok ? `${name} accepted these details.` : r.data.message || `${name} did not accept these details.` })
  }
  const save = async () => {
    const r = await call('save', url, { method: 'POST', json: body })
    if (!r.ok) return
    setValues(v => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, status.fields.find(f => f.key === k)?.secret ? '' : x])))
    if (r.data.pushToken && !byFile) setToken(r.data.pushToken)
    onChanged(`${name} ${status.connected ? 'connection updated' : 'connected'}.`)
  }
  const rotate = async () => {
    const r = await call('rotate', `${url}?action=rotate-token`, { method: 'POST' })
    if (!r.ok) return
    setToken(r.data.pushToken)
    onChanged('New push token generated. Send it to your account manager; the old one works for 24 hours.')
  }
  const testOrder = async () => {
    const r = await call('order', `${url}?action=test-order`, { method: 'POST' })
    if (r.ok) onChanged(r.data.orderNumber ? `Test order ${r.data.orderNumber} received.` : 'Test order received.')
  }
  const disconnect = async () => {
    const r = await call('disconnect', url, { method: 'DELETE' })
    if (r.ok) onChanged(`${name} disconnected. Imported orders and listings are kept.`)
  }

  const modes = ch === 'myntra' ? MODE_OPTIONS.map(o => (o.value === 'sandbox' ? { ...o, hint: 'Myntra publishes no test environment; only if it gave you a test address' } : o)) : modeOptions
  const changed = status.fields.some(f => (f.secret ? !!values[f.key] : (values[f.key] ?? '') !== (f.value ?? ''))) || mode !== status.mode
  const testMode = status.connected && status.mode !== 'live'
  // Flipkart signs in on its own site; app keys are only for a seller's self-access app.
  const flipkart = ch === 'flipkart'
  const signedIn = !!status.signedIn
  const mainFields = flipkart ? status.fields.filter(f => f.key === 'location_id') : status.fields
  const keyFields = flipkart ? status.fields.filter(f => f.key !== 'location_id') : []
  const signIn = () => {
    const location = (values.location_id ?? '').trim()
    if (!location) return toast.error('Enter the Location ID first.')
    window.location.assign(`/api/admin/flipkart/oauth/connect?${new URLSearchParams({ location, mode: mode === 'sandbox' ? 'sandbox' : 'live' }).toString()}`)
  }
  const field = (f: MarketplaceConnectionStatus['fields'][number]) => f.options ? (
    <div key={f.key} className="min-w-0 text-xs text-foreground-muted">
      {f.label}
      <AdminSelect
        className="mt-1"
        ariaLabel={f.label}
        value={values[f.key] || f.options[0].value}
        onChange={v => setValues(x => ({ ...x, [f.key]: v }))}
        options={f.options}
        disabled={!canWrite}
      />
    </div>
  ) : (
    <label key={f.key} className="block min-w-0 text-xs text-foreground-muted">
      {f.label}
      <input
        className={`${fieldInputCls} mt-1`}
        type={f.secret ? 'password' : 'text'}
        autoComplete="off"
        disabled={!canWrite}
        placeholder={f.secret && f.set ? 'Saved. Leave blank to keep it.' : f.placeholder ?? undefined}
        value={values[f.key] ?? ''}
        onChange={e => setValues(v => ({ ...v, [f.key]: e.target.value }))}
      />
    </label>
  )
  const lastEvent = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-foreground-muted">
        Last event: {status.lastEventAt ? when(status.lastEventAt) : 'none yet'}
      </p>
      <div className="flex flex-wrap gap-2">
        <IconButton icon={RefreshCw} label="Refresh status" onClick={() => onChanged()} />
        {canWrite && testMode && (
          <button type="button" className={btnGhost} disabled={!!busy} onClick={testOrder}>
            <PackagePlus className="w-4 h-4" /> {busy === 'order' ? 'Sending...' : 'Send test order'}
          </button>
        )}
      </div>
    </div>
  )

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        {ch === 'myntra' && (
          <p className="text-xs text-foreground-secondary">
            Myntra issues these after it enables API access for your seller account: ask your account manager, or register on{' '}
            <a className="underline" href="https://mmip.myntrainfo.com/registration" target="_blank" rel="noreferrer">
              Myntra&apos;s integration portal
            </a>
            . Your Partner Portal password does not work here.
          </p>
        )}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {mainFields.map(field)}
          <div className="min-w-0 text-xs text-foreground-muted">
            Mode
            <AdminSelect
              className="mt-1"
              value={mode}
              onChange={v => setMode(v as Mode)}
              options={modes}
              disabled={!canWrite}
              hint={modes.find(o => o.value === mode)?.hint}
            />
          </div>
        </div>
        {flipkart && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {canWrite && (
                <button type="button" className={signedIn ? btnGhost : btnPrimary} disabled={!!busy} onClick={signIn}>
                  <LogIn className="w-4 h-4" /> {signedIn ? 'Sign in again' : 'Sign in with Flipkart'}
                </button>
              )}
              <p className="min-w-0 flex-1 text-xs text-foreground-muted">
                {signedIn ? 'Signed in with Flipkart.' : 'Enter your Location ID, then approve access on Flipkart.'}
              </p>
            </div>
            {!signedIn && (
              <details className="rounded-xl border border-border-default p-3">
                <summary className="cursor-pointer text-xs text-foreground-secondary">Use a self-access app instead</summary>
                <p className="mt-2 text-xs text-foreground-muted">
                  Flipkart allows self-access keys only for a seller&apos;s own software, and may deactivate accounts that share them with another service.
                </p>
                <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-2">{keyFields.map(field)}</div>
              </details>
            )}
            <OwnAppPanel family="flipkart" />
          </div>
        )}
        {canWrite && (
          <div className="flex flex-wrap gap-2">
            {!byFile && (
              <button type="button" className={btnGhost} disabled={!!busy} onClick={test}>
                {busy === 'test' ? 'Testing...' : 'Test'}
              </button>
            )}
            <button type="button" className={flipkart && !signedIn ? btnGhost : btnPrimary} disabled={!!busy || (status.connected && !changed)} onClick={save}>
              {busy === 'save' ? 'Saving...' : status.connected ? 'Save' : 'Save and connect'}
            </button>
            {status.connected && (
              <button type="button" className={`${btnGhost} text-red-600`} disabled={!!busy} onClick={disconnect}>
                <Unplug className="w-4 h-4" /> Disconnect
              </button>
            )}
          </div>
        )}
      </div>

      {status.connected && byFile && (
        <div className="space-y-3 rounded-xl border border-border-default p-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium text-foreground">How AJIO connects</p>
            {modeBadge(status.mode)}
          </div>
          <p className="text-xs text-foreground-secondary">AJIO gives sellers no API, so nothing is sent to or fetched from AJIO. You work with the files in AJIO Seller Central.</p>
          <ol className="list-decimal space-y-1 pl-5 text-xs text-foreground-secondary">
            <li>Download the order, shipment and return reports from Seller Central and import them under Import reports.</li>
            <li>Pack and dispatch on Seller Central, and record each step here so stock and order status stay right.</li>
            <li>Under Inventory, fill AJIO&apos;s inventory file with your stock and upload it on Seller Central.</li>
            <li>Under Settlements, import the payment report.</li>
          </ol>
          {lastEvent}
        </div>
      )}

      {status.connected && !byFile && (
        <div className="space-y-3 rounded-xl border border-border-default p-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium text-foreground">{flipkart ? 'Order notifications (optional)' : 'Order push'}</p>
            {modeBadge(status.mode)}
          </div>
          <div className="space-y-1">
            <p className="text-xs text-foreground-muted">{ch === 'myntra' ? 'Base URL Myntra calls' : 'Push URL'}</p>
            <div className="flex min-w-0 items-center gap-2">
              <code className="min-w-0 break-all text-xs text-foreground">{status.pushUrl}</code>
              <CopyValue value={status.pushUrl} label="Copy push URL" />
            </div>
          </div>
          {!flipkart && (
          <div className="space-y-1">
            <p className="text-xs text-foreground-muted">Push token</p>
            {token ? (
              <div className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
                <div className="flex min-w-0 items-center gap-2">
                  <code className="min-w-0 break-all text-xs text-foreground">{token}</code>
                  <CopyValue value={token} label="Copy push token" />
                </div>
                <p className="text-xs text-foreground-muted">Copy it now. It is not shown again.</p>
              </div>
            ) : (
              <p className="text-xs text-foreground-secondary">
                {status.hasPushToken ? `Set${status.pushTokenRotatedAt ? ` on ${when(status.pushTokenRotatedAt)}` : ''}. Rotate to see a new one.` : 'Not set yet.'}
              </p>
            )}
            {status.previousTokenValidUntil && (
              <p className="text-xs text-foreground-muted">The previous token keeps working until {when(status.previousTokenValidUntil)}.</p>
            )}
            {canWrite && (
              <button type="button" className={`${btnGhost} mt-1`} disabled={!!busy} onClick={rotate}>
                <KeyRound className="w-4 h-4" /> {busy === 'rotate' ? 'Rotating...' : status.hasPushToken ? 'Rotate token' : 'Generate token'}
              </button>
            )}
          </div>
          )}
          {flipkart ? (
            <p className="text-xs text-foreground-secondary">
              Shipments and returns are fetched every 10 minutes. For instant updates, raise a Seller Hub ticket to enrol for order notifications (Flipkart asks for VAPT and
              NDA certificates) and give them the URL above. Flipkart signs each notification with the app&apos;s secret.
            </p>
          ) : (
          <ol className="list-decimal space-y-1 pl-5 text-xs text-foreground-secondary">
            <li>Copy the push URL and the push token.</li>
            {ch === 'myntra' ? (
              <li>
                Ask Myntra to register the URL as your system&apos;s base URL, with the token as the <code>access_token</code> header it sends. Orders,
                cancellations, shipping updates and returns then arrive here.
              </li>
            ) : (
              <li>Send both to your {name} account manager and ask them to register them for order push.</li>
            )}
            <li>
              {status.mode === 'live'
                ? `Once registered, new ${name} orders arrive here on their own.`
                : 'Send a test order to try the flow; the last event time below updates when it arrives.'}
            </li>
            <li>Switch the mode to Live after a successful test.</li>
          </ol>
          )}
          {lastEvent}
        </div>
      )}
    </div>
  )
}
