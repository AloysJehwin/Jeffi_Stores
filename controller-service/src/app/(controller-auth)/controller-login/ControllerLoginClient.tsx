'use client'

import { useEffect, useState } from 'react'
import { PasskeyCancelled, getPasskeyAssertion, passkeysSupported, postJson } from '@/lib/client/webauthn'

type Method = 'passkey' | 'totp'

const BTN = 'control-md w-full bg-accent-500 hover:bg-accent-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold transition-colors'
const GHOST = 'control-md w-full gap-2 border border-border-default bg-surface-elevated hover:bg-surface-secondary transition-colors font-medium text-foreground disabled:opacity-60 disabled:cursor-not-allowed'
const FIELD = 'field-md w-full border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent transition-colors'

export default function ControllerLoginClient({ next }: { next: string }) {
  const [supported, setSupported] = useState(false)
  const [step, setStep] = useState<'identity' | 'verify'>('identity')
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [otp, setOtp] = useState('')
  const [ticket, setTicket] = useState('')
  const [methods, setMethods] = useState<Method[]>([])
  const [mode, setMode] = useState<Method>('totp')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => setSupported(passkeysSupported()), [])

  const done = () => window.location.replace(next)

  const handleResult = (data: { success?: boolean; mfa_required?: boolean; ticket?: string; methods?: Method[] }) => {
    if (data.success) return done()
    if (data.mfa_required && data.ticket) {
      const m = (data.methods?.length ? data.methods : ['totp']) as Method[]
      setTicket(data.ticket)
      setMethods(m)
      setMode(m[0])
      setCode('')
      setStep('verify')
      return
    }
    throw new Error('Unexpected response')
  }

  // Runs one async step with a shared busy flag and error banner; a closed passkey prompt stays silent.
  const run = async (fn: () => Promise<void>) => {
    setError('')
    setBusy(true)
    try {
      await fn()
    } catch (err) {
      if (!(err instanceof PasskeyCancelled)) setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  const passkeyIdentity = () =>
    run(async () => {
      const { challengeId, options } = await postJson('/api/controller/auth/passkey', {})
      const response = await getPasskeyAssertion(options)
      handleResult(await postJson('/api/controller/auth/passkey', { challengeId, response }))
    })

  const sendCode = (e?: React.FormEvent) => {
    e?.preventDefault()
    return run(async () => {
      await postJson('/api/controller/auth/email-start', { email: email.trim() })
      setSent(true)
    })
  }

  const verifyEmail = (e: React.FormEvent) => {
    e.preventDefault()
    return run(async () => handleResult(await postJson('/api/controller/auth/email-verify', { email: email.trim(), code: otp.trim() })))
  }

  const verifyPasskey = () =>
    run(async () => {
      const { challengeId, options } = await postJson('/api/controller/auth/verify-passkey', { ticket })
      const response = await getPasskeyAssertion(options)
      handleResult(await postJson('/api/controller/auth/verify-passkey', { ticket, challengeId, response }))
    })

  const verifyTotp = (e: React.FormEvent) => {
    e.preventDefault()
    return run(async () => handleResult(await postJson('/api/controller/auth/verify', { ticket, code })))
  }

  const other = methods.find(m => m !== mode)
  const back = () => {
    setStep('identity')
    setSent(false)
    setOtp('')
    setCode('')
    setError('')
  }

  return (
    <main className="min-h-[100dvh] grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] bg-surface">
      <section className="controller-bar relative hidden lg:flex flex-col justify-between overflow-hidden px-12 py-12 text-white">
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(to_right,white_1px,transparent_1px),linear-gradient(to_bottom,white_1px,transparent_1px)] [background-size:44px_44px]" />
        <div className="relative flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-accent-500 text-sm font-bold text-white">JC</span>
          <span className="text-sm font-semibold tracking-wide text-white/90">Jeffi Controller</span>
        </div>
        <div className="relative max-w-md">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-300">Platform control</p>
          <p className="mt-4 text-3xl font-semibold leading-tight">Every store, its billing and the infrastructure behind it.</p>
          <ul className="mt-8 space-y-3 text-sm text-white/70">
            <li className="flex gap-3"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-400" />Owners on the allowlist only</li>
            <li className="flex gap-3"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-400" />A passkey or authenticator code at every sign-in</li>
            <li className="flex gap-3"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-400" />Changes ask you to confirm again after 15 minutes</li>
          </ul>
        </div>
        <p className="relative text-xs text-white/40">Separate from the store admin. All access is logged.</p>
      </section>
      <div className="flex items-center justify-center px-4 py-10 sm:px-8">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-3 lg:hidden">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-accent-500 text-sm font-bold text-white">JC</span>
          <span className="text-sm font-semibold text-foreground">Jeffi Controller</span>
        </div>
        <h1 className="text-2xl font-bold text-foreground mb-1">Sign in to the controller</h1>
        <p className="text-sm text-foreground-muted mb-6">Owners only. A passkey or authenticator code is needed every time.</p>

        {error && (
          <div role="alert" className="mb-4 border rounded-lg px-4 py-3 text-sm font-medium bg-red-500/10 border-red-500/40 text-red-600 dark:text-red-400">
            {error}
          </div>
        )}

        {step === 'identity' && (
          <div className="space-y-5">
            {supported && (
              <>
                <button type="button" onClick={passkeyIdentity} disabled={busy} className={GHOST}>
                  Sign in with a passkey
                </button>
                <div className="flex items-center gap-3 text-foreground-muted text-sm">
                  <div className="flex-1 h-px bg-border-default" />
                  <span>or</span>
                  <div className="flex-1 h-px bg-border-default" />
                </div>
              </>
            )}
            {!sent ? (
              <form onSubmit={sendCode} className="space-y-4">
                <div>
                  <label htmlFor="email" className="block text-sm font-medium text-foreground mb-1.5">Owner email</label>
                  <input id="email" type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" className={FIELD} />
                </div>
                <button type="submit" disabled={busy} className={BTN}>{busy ? 'Sending code…' : 'Send verification code'}</button>
              </form>
            ) : (
              <form onSubmit={verifyEmail} className="space-y-4">
                <div>
                  <label htmlFor="otp" className="block text-sm font-medium text-foreground mb-1.5">
                    Enter the 6-digit code sent to <span className="font-semibold break-words">{email}</span>
                  </label>
                  <input
                    id="otp"
                    value={otp}
                    onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    required
                    autoFocus
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="000000"
                    className={`${FIELD} tracking-widest text-center text-xl`}
                  />
                </div>
                <button type="submit" disabled={busy || otp.length !== 6} className={BTN}>{busy ? 'Verifying…' : 'Continue'}</button>
                <div className="flex items-center justify-between text-sm">
                  <button type="button" onClick={() => { setSent(false); setOtp(''); setError('') }} className="text-foreground-muted hover:text-foreground">← Use a different email</button>
                  <button type="button" onClick={() => sendCode()} disabled={busy} className="text-foreground-muted hover:text-foreground disabled:opacity-50">Resend code</button>
                </div>
              </form>
            )}
          </div>
        )}

        {step === 'verify' && (
          <div className="space-y-5">
            {mode === 'passkey' ? (
              <button type="button" onClick={verifyPasskey} disabled={busy} className={BTN}>{busy ? 'Waiting for your passkey…' : 'Use your passkey'}</button>
            ) : (
              <form onSubmit={verifyTotp} className="space-y-4">
                <div>
                  <label htmlFor="code" className="block text-sm font-medium text-foreground mb-1.5">Enter the 6-digit code from your authenticator app</label>
                  <input
                    id="code"
                    value={code}
                    onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    required
                    autoFocus
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="000000"
                    className={`${FIELD} tracking-widest text-center text-xl`}
                  />
                </div>
                <button type="submit" disabled={busy || code.length !== 6} className={BTN}>{busy ? 'Verifying…' : 'Verify and Continue'}</button>
              </form>
            )}
            <div className="flex items-center justify-between text-sm">
              <button type="button" onClick={back} className="text-foreground-muted hover:text-foreground">← Use a different account</button>
              {other && (
                <button type="button" onClick={() => { setMode(other); setCode(''); setError('') }} className="text-foreground-muted hover:text-foreground">
                  {other === 'passkey' ? 'Use a passkey' : 'Use authenticator code'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      </div>
    </main>
  )
}
