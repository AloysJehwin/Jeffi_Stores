'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Dialog } from '@/components/admin/kit/dialog'
import { getPasskeyAssertion, PasskeyCancelled } from '@/lib/client/webauthn'
import type { SecondFactor } from '@/lib/auth/factors'

// Catches a 403 { step_up_required } from any same-origin fetch, asks for a passkey or authenticator code, then
// retries the request once. Concurrent step-ups share one dialog.

let wrapped = false

interface Offer {
  methods: SecondFactor[]
  passkey: { challengeId: string; options: unknown } | null
}

const urlOf = (input: RequestInfo | URL) => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)

export default function StepUpGuard({ endpoint, setupHint }: { endpoint: string; setupHint?: string }) {
  const t = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const [open, setOpen] = useState(false)
  const [offer, setOffer] = useState<Offer | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // A passkey challenge is single-use: a failed attempt fetches a fresh one.
  const [round, setRound] = useState(0)
  const settle = useRef<((ok: boolean) => void) | null>(null)
  const origFetch = useRef<typeof fetch | null>(null)

  useEffect(() => {
    if (wrapped || typeof window === 'undefined') return
    const orig = window.fetch
    origFetch.current = orig.bind(window)
    const base = origFetch.current
    let pending: Promise<boolean> | null = null
    const stepUpPath = new URL(endpoint, window.location.href).pathname

    const ask = () => {
      if (!pending) {
        pending = new Promise<boolean>(resolve => {
          settle.current = ok => {
            pending = null
            settle.current = null
            setOpen(false)
            resolve(ok)
          }
          setOffer(null)
          setCode('')
          setError('')
          setBusy(false)
          setOpen(true)
        })
      }
      return pending
    }

    const wrapper: typeof fetch = async (input, init) => {
      let target: URL
      try {
        target = new URL(urlOf(input), window.location.href)
      } catch {
        return base(input, init)
      }
      if (target.origin !== window.location.origin || target.pathname === stepUpPath) return base(input, init)
      const retry = input instanceof Request ? input.clone() : null
      const res = await base(input, init)
      if (res.status !== 403) return res
      const body = await res.clone().json().catch(() => null)
      if (!body?.step_up_required) return res
      const ok = await ask()
      return ok ? base(retry ?? input, init) : res
    }

    wrapped = true
    window.fetch = wrapper
    return () => {
      wrapped = false
      if (window.fetch === wrapper) window.fetch = orig
      settle.current?.(false)
    }
  }, [endpoint])

  useEffect(() => {
    if (!open) return
    let alive = true
    const base = origFetch.current ?? fetch
    base(endpoint, { credentials: 'include' })
      .then(r => r.json().then(d => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (!alive) return
        if (ok) setOffer({ methods: d.methods || [], passkey: d.passkey || null })
        else setError(d?.error || t('stepUp.couldNotStart'))
      })
      .catch(() => alive && setError(t('stepUp.couldNotStart')))
    return () => {
      alive = false
    }
  }, [open, endpoint, round, t])

  async function post(body: Record<string, unknown>) {
    setBusy(true)
    setError('')
    try {
      const base = origFetch.current ?? fetch
      const res = await base(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify(body) })
      const d = await res.json().catch(() => ({}))
      if (res.ok && d.ok) settle.current?.(true)
      else setError(d.error || t('stepUp.failed'))
    } catch {
      setError(t('stepUp.failed'))
    } finally {
      setBusy(false)
    }
  }

  async function usePasskey() {
    if (!offer?.passkey) return
    setBusy(true)
    setError('')
    try {
      const response = await getPasskeyAssertion(offer.passkey.options)
      await post({ method: 'passkey', challengeId: offer.passkey.challengeId, response })
    } catch (e) {
      setError(e instanceof PasskeyCancelled ? t('stepUp.passkeyClosed') : (e as Error).message || t('stepUp.passkeyFailed'))
      setBusy(false)
    }
    if (settle.current) setRound(r => r + 1)
  }

  const hasPasskey = !!offer?.passkey && offer.methods.includes('passkey')
  const hasTotp = !!offer?.methods.includes('totp')

  return (
    <Dialog
      open={open}
      onClose={() => settle.current?.(false)}
      title={t('stepUp.title')}
      description={t('stepUp.description')}
      size="sm"
      hideClose
      footer={
        <button type="button" onClick={() => settle.current?.(false)} className="text-sm border border-border-default text-foreground-secondary hover:bg-surface-secondary rounded-lg px-3 h-control-sm">
          {tc('actions.cancel')}
        </button>
      }
    >
      <div className="space-y-4">
        {error && <div role="alert" className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300 rounded-lg p-3 text-sm [overflow-wrap:anywhere]">{error}</div>}
        {!offer && !error && <p className="text-sm text-foreground-muted">{t('stepUp.loading')}</p>}
        {hasPasskey && (
          <button type="button" autoFocus disabled={busy} onClick={usePasskey} className="w-full text-sm font-medium bg-accent-500 hover:bg-accent-600 text-white rounded-lg px-3 h-control disabled:opacity-50">
            {t('stepUp.usePasskey')}
          </button>
        )}
        {hasTotp && (
          <form
            onSubmit={e => {
              e.preventDefault()
              if (code.length === 6) post({ method: 'totp', code })
            }}
            className="space-y-2"
          >
            <label htmlFor="step-up-code" className="block text-sm text-foreground-secondary">
              {t('stepUp.totpCode')}
            </label>
            <div className="flex gap-2">
              <input
                id="step-up-code"
                autoFocus={!hasPasskey}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                className="flex-1 min-w-0 h-control rounded-lg border border-border-default bg-surface-elevated px-3 text-sm font-mono tracking-widest"
              />
              <button type="submit" disabled={busy || code.length !== 6} className="text-sm font-medium bg-accent-500 hover:bg-accent-600 text-white rounded-lg px-3 h-control whitespace-nowrap disabled:opacity-50">
                {tc('actions.confirm')}
              </button>
            </div>
          </form>
        )}
        {offer && !hasPasskey && !hasTotp && <p className="text-sm text-foreground-muted">{t('stepUp.unavailable')} {setupHint ?? t('stepUp.setupHint')}</p>}
      </div>
    </Dialog>
  )
}
