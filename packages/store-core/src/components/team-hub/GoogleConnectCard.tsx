'use client'

import { useEffect } from 'react'
import { AlertTriangle, Check, Link2 } from 'lucide-react'
import { api, useActionToast } from '@/components/admin/kit'
import type { GoogleStatus } from './hooks'
import Ltr from '@/components/ui/Ltr'

export type { GoogleStatus } from './hooks'

export interface GoogleConnectCardProps {
  apiBase: string
  status: GoogleStatus
  /** False when the platform has no Google client configured. */
  configured: boolean
  onChanged: () => void
}

const Tag = ({ ok, label }: { ok: boolean; label: string }) => (
  <span className={`inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] font-medium ${ok ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'}`}>
    {ok ? <Check className="h-3 w-3" aria-hidden /> : <AlertTriangle className="h-3 w-3" aria-hidden />}
    {label}
  </span>
)

const link = 'text-xs font-medium text-primary-600 hover:underline dark:text-primary-400'

// Each member connects their own Google: Calendar events with Meet links, and Gmail send. Google returns the sign-in
// in the URL fragment (google_code + google_state), and this block finishes it under the member's own session.
export default function GoogleConnectCard({ apiBase, status, configured, onChanged }: GoogleConnectCardProps) {
  const toast = useActionToast()

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const code = hash.get('google_code')
    const state = hash.get('google_state')
    const err = hash.get('google_error')
    if (!code && !err) return
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
    if (err) return toast.error(`Google sign-in failed: ${err}`)
    void api(`${apiBase}/google/callback`, { method: 'POST', json: { code, state } }).then(r => {
      if (!r.ok) return toast.error(r.data.error ?? 'Could not connect Google')
      toast.success('Google connected')
      onChanged()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const disconnect = async () => {
    const r = await api(`${apiBase}/google/disconnect`, { method: 'POST' })
    if (!r.ok) return toast.error(r.data.error ?? 'Could not disconnect')
    toast.success('Google disconnected')
    onChanged()
  }

  return (
    <section aria-label="Google" className="mx-3 my-2.5 rounded-xl border border-border-default bg-surface px-3 py-2.5">
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-500/10 text-primary-700 dark:text-primary-300">
          <Link2 className="h-3.5 w-3.5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-foreground">Google</p>
          <p className="truncate text-[11px] text-foreground-muted">{status.connected ? <span><Ltr>{status.email}</Ltr></span> : 'Calendar invites with Meet links, and Email this'}</p>
        </div>
        {status.connected ? (
          <div className="flex shrink-0 items-center gap-2">
            <a className={link} href={`${apiBase}/google/connect`}>Reconnect</a>
            <button type="button" className={`${link} text-foreground-secondary`} onClick={() => void disconnect()}>Disconnect</button>
          </div>
        ) : (
          configured && <a className="inline-flex h-7 max-md:h-control shrink-0 items-center rounded-lg bg-primary-500 px-2.5 text-xs font-semibold text-white hover:bg-primary-600" href={`${apiBase}/google/connect`}>Connect Google</a>
        )}
      </div>
      {status.connected && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Tag ok={status.calendar} label={status.calendar ? 'Calendar' : 'No calendar access'} />
          <Tag ok={status.gmail} label={status.gmail ? 'Gmail send' : 'No email access'} />
        </div>
      )}
      {status.lastError && <p role="alert" className="mt-1.5 text-[11px] text-red-600">{status.lastError}</p>}
      {!status.connected && !configured && <p className="mt-1.5 text-[11px] text-foreground-muted">Google sign-in is not set up on this platform yet. Meetings are saved here without a calendar event.</p>}
    </section>
  )
}
