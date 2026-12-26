'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'

const INPUT =
  'w-full px-4 py-3 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-accent-500'

/**
 * Email for a social sign-up whose provider shared none (or an unverified one): the address is
 * proven with the usual email code before the account is created.
 */
export default function OAuthEmailField({
  email,
  onEmail,
  verified,
  onVerified,
  userType,
}: {
  email: string
  onEmail: (v: string) => void
  verified: boolean
  onVerified: (v: boolean) => void
  userType?: 'business'
}) {
  const t = useTranslations('auth')
  const [sent, setSent] = useState(false)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function post(url: string, body: Record<string, unknown>) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(body),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || t('oauthEmail.failed'))
  }

  async function send() {
    setError('')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError(t('oauthEmail.invalidEmail'))
      return
    }
    setBusy(true)
    try {
      await post('/api/auth/send-otp', { email: email.trim(), isSignup: true, channel: 'email', ...(userType ? { userType } : {}) })
      setSent(true)
      setCode('')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('oauthEmail.sendFailed'))
    } finally {
      setBusy(false)
    }
  }

  async function verify(value: string) {
    setError('')
    setBusy(true)
    try {
      await post('/api/auth/verify-otp', { email: email.trim(), otp: value })
      onVerified(true)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('oauthEmail.invalidCode'))
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <label htmlFor="oauth-email" className="block text-sm font-medium text-foreground-secondary mb-2">
        {t('oauthEmail.label')}
      </label>
      <div className="flex gap-2">
        <input
          id="oauth-email"
          type="email"
          required
          value={email}
          disabled={verified}
          onChange={e => {
            onEmail(e.target.value)
            setSent(false)
          }}
          className={`ui-input ${INPUT} min-w-0 disabled:bg-surface-secondary disabled:text-foreground-muted`}
          placeholder={t('oauthEmail.placeholder')}
        />
        {verified ? (
          <span className="inline-flex items-center px-3 text-sm font-medium text-green-600 dark:text-green-400 shrink-0">{t('oauthEmail.verified')}</span>
        ) : (
          <button
            type="button"
            onClick={send}
            disabled={busy || !email.trim()}
            className="ui-btn shrink-0 px-4 py-3 max-md:min-h-control rounded-lg border border-border-secondary bg-surface hover:bg-surface-secondary text-sm font-medium text-foreground disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {sent ? t('oauthEmail.resend') : t('oauthEmail.send')}
          </button>
        )}
      </div>
      {sent && !verified && (
        <input
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          disabled={busy}
          onChange={e => {
            const v = e.target.value.replace(/\D/g, '').slice(0, 6)
            setCode(v)
            if (v.length === 6) verify(v)
          }}
          aria-label={t('oauthEmail.codeAria')}
          className={`ui-input ${INPUT} mt-2 text-center tracking-widest`}
          placeholder={t('oauthEmail.codePlaceholder')}
        />
      )}
      {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}
      {!verified && !error && (
        <p className="mt-1 text-xs text-foreground-muted">{t('oauthEmail.hint')}</p>
      )}
    </div>
  )
}
