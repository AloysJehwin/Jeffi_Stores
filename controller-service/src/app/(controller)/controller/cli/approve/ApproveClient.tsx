'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useTranslations } from 'next-intl'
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
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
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
      setError(d.error || t('cli.failed'))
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
      <div role="status" className="max-w-xl space-y-3 break-words rounded-xl border border-border-default bg-surface-elevated p-5 max-md:p-4 text-sm text-foreground">
        <p>{done.approved ? t('cli.approved', { machine: done.machine }) : t('cli.refused', { machine: done.machine })}</p>
        <Link href="/team/dev-credentials" className="font-medium underline underline-offset-2">{t('cli.seeTerminals')}</Link>
      </div>
    )
  }

  const count = waiting?.sets.reduce((n, s) => n + s.names.length, 0) ?? 0

  return (
    <div className="max-w-xl space-y-4">
      {!waiting ? (
        <form onSubmit={look} className="space-y-4 rounded-xl border border-border-default bg-surface-elevated p-5 max-md:p-4">
          <FormField label={t('cli.code')} htmlFor="cli-code" hint={t('cli.codeHint')}>
            <TextInput id="cli-code" autoFocus autoComplete="off" spellCheck={false} placeholder="XXXX-XXXX" maxLength={9} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} className="font-mono tracking-widest" />
          </FormField>
          <button type="submit" className={btnPrimary} disabled={busy || code.replace(/[^A-Z0-9]/g, '').length !== 8}>{tc('actions.continue')}</button>
        </form>
      ) : (
        <div className="space-y-4 rounded-xl border border-border-default bg-surface-elevated p-5 max-md:p-4">
          <div>
            <p className="break-all text-base font-semibold text-foreground">{waiting.machine}</p>
            <p className="text-xs text-foreground-muted">{[waiting.os, waiting.ip, t('cli.codeValue', { code: waiting.code })].filter(Boolean).join(', ')}</p>
          </div>

          {waiting.differentNetwork && (
            <label className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
              <input type="checkbox" className="mt-0.5" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              {t('cli.differentNetwork')}
            </label>
          )}

          <div className="space-y-2">
            <p className="text-sm text-foreground">{count ? t('cli.willReceive', { count }) : t('cli.receivesNone')}</p>
            {waiting.sets.map((s) => (
              <details key={s.set} className="rounded-lg border border-border-default px-3 py-2">
                <summary className="cursor-pointer text-sm text-foreground max-md:-my-2 max-md:py-3">{s.set}: {s.names.length}</summary>
                <p className="mt-2 break-all font-mono text-xs text-foreground-muted">{s.names.join(', ')}</p>
              </details>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} disabled={busy || !count || (waiting.differentNetwork && !confirmed)} onClick={() => decide(true)}>{t('cli.approve')}</button>
            <button type="button" className={btnGhost} disabled={busy} onClick={() => decide(false)}>{t('cli.refuse')}</button>
            <button type="button" className={btnGhost} disabled={busy} onClick={() => setWaiting(null)}>{t('cli.anotherCode')}</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="break-words text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}
