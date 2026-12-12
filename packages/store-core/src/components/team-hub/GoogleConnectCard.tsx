'use client'

import { useEffect } from 'react'
import { Card, api, badgeCls, btnGhost, useActionToast } from '@/components/admin/kit'

export interface GoogleStatus {
  connected: boolean
  email: string | null
  calendar: boolean
  gmail: boolean
  connectedAt: string | null
  lastError: string | null
}

export interface GoogleConnectCardProps {
  apiBase: string
  status: GoogleStatus
  /** False when the platform has no Google client configured. */
  configured: boolean
  onChanged: () => void
}

// Each member connects their own Google: Calendar events with Meet links, and Gmail send. Google returns the sign-in
// in the URL fragment (google_code + google_state), and this card finishes it under the member's own session.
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
    <Card title="Google" hint="Meetings get a Calendar event with a Meet link, and Email this sends from your Gmail.">
      {status.connected ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">{status.email}</span>
          <span className={badgeCls(status.calendar ? 'green' : 'amber')}>{status.calendar ? 'Calendar' : 'No calendar access'}</span>
          <span className={badgeCls(status.gmail ? 'green' : 'amber')}>{status.gmail ? 'Gmail send' : 'No email access'}</span>
          {status.lastError && <span role="alert" className="text-xs text-red-600">{status.lastError}</span>}
          <span className="flex-1" />
          <a className={btnGhost} href={`${apiBase}/google/connect`}>Reconnect</a>
          <button type="button" className={btnGhost} onClick={() => void disconnect()}>Disconnect</button>
        </div>
      ) : configured ? (
        <a className={btnGhost} href={`${apiBase}/google/connect`}>Connect Google</a>
      ) : (
        <p className="text-sm text-foreground-muted">Google sign-in is not set up on this platform yet. Meetings are saved here without a calendar event.</p>
      )}
    </Card>
  )
}
