'use client'

import Link from 'next/link'
import { useState } from 'react'
import { FormField, TextInput } from '@/components/admin/kit/form'
import { btnPrimary, btnGhost } from '@/components/admin/kit/core'

interface Waiting {
  code: string
  machine: string
  os: string | null
  ip: string | null
  differentNetwork: boolean
  sets: { set: string; names: string[] }[]
}

const API = '/api/controller/cli/approve'

export default function ApproveClient() {
  const [code, setCode] = useState('')
  const [waiting, setWaiting] = useState<Waiting | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [done, setDone] = useState<{ approved: boolean; machine: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function call(url: string, init?: RequestInit) {
    setBusy(true)
    setError(null)
    const r = await fetch(url, { credentials: 'include', ...init })
    const d = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) {
      setError(d.error || 'Something went wrong.')
      return null
    }
    return d
  }

  async function look(e: React.FormEvent) {
    e.preventDefault()
    const d = await call(`${API}?code=${encodeURIComponent(code)}`)
    if (d) {
      setWaiting(d)
      setConfirmed(false)
    }
  }

  async function decide(approve: boolean) {
    const d = await call(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: waiting!.code, approve, confirmNetwork: confirmed }) })
    if (d) setDone(d)
  }

  if (done) {
    return (
      <div role="status" className="max-w-xl space-y-3 rounded-xl border border-border-default bg-surface-elevated p-5 text-sm text-foreground">
        <p>{done.approved ? `Approved. Go back to your terminal on ${done.machine}.` : `Refused. The terminal on ${done.machine} was not signed in.`}</p>
        <Link href="/team/dev-credentials" className="font-medium underline underline-offset-2">See signed-in terminals</Link>
      </div>
    )
  }

  const count = waiting?.sets.reduce((n, s) => n + s.names.length, 0) ?? 0

  return (
    <div className="max-w-xl space-y-4">
      {!waiting ? (
        <form onSubmit={look} className="space-y-4 rounded-xl border border-border-default bg-surface-elevated p-5">
          <FormField label="Code" htmlFor="cli-code" hint="Only enter a code from a terminal you started yourself just now. Nobody should send you one.">
            <TextInput id="cli-code" autoFocus autoComplete="off" spellCheck={false} placeholder="XXXX-XXXX" maxLength={9} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} className="font-mono tracking-widest" />
          </FormField>
          <button type="submit" className={btnPrimary} disabled={busy || code.replace(/[^A-Z0-9]/g, '').length !== 8}>Continue</button>
        </form>
      ) : (
        <div className="space-y-4 rounded-xl border border-border-default bg-surface-elevated p-5">
          <div>
            <p className="break-all text-base font-semibold text-foreground">{waiting.machine}</p>
            <p className="text-xs text-foreground-muted">{[waiting.os, waiting.ip, `code ${waiting.code}`].filter(Boolean).join(', ')}</p>
          </div>

          {waiting.differentNetwork && (
            <label className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
              <input type="checkbox" className="mt-0.5" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              That terminal is on a different network than this browser. I started it myself.
            </label>
          )}

          <div className="space-y-2">
            <p className="text-sm text-foreground">{count ? `It will receive these ${count} development credential${count === 1 ? '' : 's'}:` : 'Your role receives no dev credentials.'}</p>
            {waiting.sets.map((s) => (
              <details key={s.set} className="rounded-lg border border-border-default px-3 py-2">
                <summary className="cursor-pointer text-sm text-foreground">{s.set}: {s.names.length}</summary>
                <p className="mt-2 break-all font-mono text-xs text-foreground-muted">{s.names.join(', ')}</p>
              </details>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} disabled={busy || !count || (waiting.differentNetwork && !confirmed)} onClick={() => decide(true)}>Approve</button>
            <button type="button" className={btnGhost} disabled={busy} onClick={() => decide(false)}>Refuse</button>
            <button type="button" className={btnGhost} disabled={busy} onClick={() => setWaiting(null)}>Enter another code</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}
