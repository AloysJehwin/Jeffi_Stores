'use client'

import { useEffect, useState } from 'react'
import { PasskeyCancelled, createPasskey, defaultPasskeyName, getPasskeyAssertion, passkeysSupported, postJson } from '@/lib/client/webauthn'
import { consumeGoogleRedirect, openGoogleOAuthPopup } from '@/lib/client/google-oauth-popup'

type Method = 'passkey' | 'totp' | 'recovery_code'
type Step = 'name' | 'passkey' | 'totp' | 'recovery' | 'terms'
type Onboarding = { ticket: string; step: Step; email: string; name: string; role: string; passkeys: number; totp: boolean; termsVersion: string }
type Result = {
  success?: boolean
  next?: string
  mfa_required?: boolean
  ticket?: string
  methods?: Method[]
  onboarding?: boolean
  step?: Step
  email?: string
  name?: string
  role?: string
  passkeys?: number
  totp?: boolean
  termsVersion?: string
}

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || ''

const BTN = 'control-md w-full bg-accent-500 hover:bg-accent-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold transition-colors'
const GHOST = 'control-md w-full gap-2 border border-border-default bg-surface-elevated hover:bg-surface-secondary transition-colors font-medium text-foreground disabled:opacity-60 disabled:cursor-not-allowed'
const FIELD = 'field-md w-full border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent transition-colors'
const LINK = 'text-foreground-muted hover:text-foreground disabled:opacity-50'
const CODE_FIELD = `${FIELD} tracking-widest text-center text-xl`

const STEPS: { id: 'email' | Step; label: string }[] = [
  { id: 'email', label: 'Email' },
  { id: 'name', label: 'Name' },
  { id: 'passkey', label: 'Passkey' },
  { id: 'totp', label: 'Authenticator' },
  { id: 'recovery', label: 'Recovery codes' },
  { id: 'terms', label: 'Terms' },
]

const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6)

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

export default function ControllerLoginClient({ next, invite }: { next: string; invite?: string }) {
  const [supported, setSupported] = useState(false)
  const [view, setView] = useState<'identity' | 'mfa' | 'onboarding'>('identity')
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [sentTo, setSentTo] = useState('')
  const [wait, setWait] = useState(0)
  const [otp, setOtp] = useState('')
  const [ticket, setTicket] = useState('')
  const [methods, setMethods] = useState<Method[]>([])
  const [mode, setMode] = useState<Method>('totp')
  const [code, setCode] = useState('')
  const [ob, setOb] = useState<Onboarding | null>(null)
  const [name, setName] = useState('')
  const [passkeyName, setPasskeyName] = useState('')
  const [totpSetup, setTotpSetup] = useState<{ secret: string; qr_data_url: string } | null>(null)
  const [totpCode, setTotpCode] = useState('')
  const [codes, setCodes] = useState<string[] | null>(null)
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // A closed or failed passkey prompt (cancelled, or the passkey manager unreachable) looks the same to the page.
  const [hint, setHint] = useState('')

  useEffect(() => {
    setSupported(passkeysSupported())
    setPasskeyName(defaultPasskeyName())
  }, [])

  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait(w => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  const done = (to?: string) => window.location.replace(next !== '/' ? next : to || '/')

  const handleResult = (data: Result) => {
    if (data.success) return done(data.next)
    if (data.mfa_required && data.ticket) {
      const m = (data.methods?.length ? data.methods : ['totp']) as Method[]
      setTicket(data.ticket)
      setMethods(m)
      setMode(m[0])
      setCode('')
      setView('mfa')
      return
    }
    if (data.onboarding && data.ticket && data.step) {
      setOb({
        ticket: data.ticket,
        step: data.step,
        email: data.email ?? '',
        name: data.name ?? '',
        role: data.role ?? '',
        passkeys: data.passkeys ?? 0,
        totp: !!data.totp,
        termsVersion: data.termsVersion ?? '',
      })
      if (data.step === 'name') setName(data.name ?? '')
      if (data.step !== 'totp') setTotpSetup(null)
      if (data.step !== 'recovery') {
        setCodes(null)
        setSaved(false)
      }
      setTotpCode('')
      setView('onboarding')
      return
    }
    throw new Error('Unexpected response')
  }

  // Runs one async step with a shared busy flag and error banner; a closed passkey prompt gets a quiet hint, not an error.
  // An expired setup session (401) during onboarding sends the member back to sign in.
  const run = async (fn: () => Promise<void>) => {
    setError('')
    setHint('')
    setBusy(true)
    try {
      await fn()
    } catch (err) {
      if (err instanceof PasskeyCancelled) {
        if (view === 'mfa') setHint('No passkey was used. Choose another way below, such as your authenticator code.')
        return
      }
      // A step already done (a retried request, another tab): the 409 names the real next step, so go there.
      const stale = err as { status?: number; data?: Result }
      if (stale?.status === 409 && stale.data?.onboarding && stale.data.ticket && stale.data.step) {
        handleResult(stale.data)
        return
      }
      const msg = err instanceof Error ? err.message : 'Something went wrong'
      const expired = (err as { status?: number })?.status === 401 && view === 'onboarding'
      setError(expired ? `${msg} Sign in again to continue where you left off.` : msg)
      if (expired) {
        setView('identity')
        setSent(false)
        setOtp('')
        setOb(null)
      }
    } finally {
      setBusy(false)
    }
  }

  const act = (action: string, body: unknown) => postJson(`/api/controller/auth/${action}`, body)

  const googleBody = (accessToken: string) => (invite ? { accessToken, invite } : { accessToken })

  const exchangeGoogle = (accessToken: string) => run(async () => handleResult(await act('google', googleBody(accessToken))))

  const handleGoogle = () =>
    run(async () => {
      const { accessToken, error: gErr } = await openGoogleOAuthPopup({ clientId: GOOGLE_CLIENT_ID })
      if (gErr || !accessToken) {
        if (gErr && gErr !== 'popup_closed') throw new Error(gErr)
        return
      }
      handleResult(await act('google', googleBody(accessToken)))
    })

  // Google can return to this page in the top-level window (token in the URL hash) when the popup is blocked.
  useEffect(() => {
    const back = consumeGoogleRedirect()
    if (!back) return
    if (back.accessToken) void exchangeGoogle(back.accessToken)
    else setError('Google sign-in failed. Please try again.')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const sendCode = (e?: React.FormEvent) => {
    e?.preventDefault()
    return run(async () => {
      const d = await act('email-start', invite ? { invite } : { email: email.trim() })
            setSent(true)
      setSentTo(d.to || email.trim())
      setWait(Number(d.retryAfter) || 0)
    })
  }

  const verifyEmail = (e: React.FormEvent) => {
    e.preventDefault()
    return run(async () => handleResult(await act('email-verify', invite ? { invite, code: otp.trim() } : { email: email.trim(), code: otp.trim() })))
  }

  const verifyPasskey = () =>
    run(async () => {
      const { challengeId, options } = await act('verify-passkey', { ticket })
      const response = await getPasskeyAssertion(options)
      handleResult(await act('verify-passkey', { ticket, challengeId, response }))
    })

  const verifyCode = (method: 'totp' | 'recovery_code') => (e: React.FormEvent) => {
    e.preventDefault()
    return run(async () => handleResult(await act('verify', { ticket, code: method === 'totp' ? code : code.trim(), method })))
  }

  const switchMode = (m: Method) => {
    setMode(m)
    setCode('')
    setError('')
  }

  const reset = () => {
    setView('identity')
    setSent(false)
    setOtp('')
    setCode('')
    setOb(null)
    setError('')
  }

  // Onboarding
  const saveName = (e: React.FormEvent) => {
    e.preventDefault()
    return run(async () => handleResult(await act('onboarding-name', { ticket: ob!.ticket, name: name.trim() })))
  }

  const addPasskey = () =>
    run(async () => {
      const { challengeId, options } = await act('onboarding-passkey', { ticket: ob!.ticket })
      const response = await createPasskey(options)
      handleResult(await act('onboarding-passkey', { ticket: ob!.ticket, challengeId, response, name: passkeyName.trim() || defaultPasskeyName() }))
    })

  const startTotp = () =>
    run(async () => {
      const d = await act('onboarding-totp', { ticket: ob!.ticket })
      setTotpSetup({ secret: d.secret, qr_data_url: d.qr_data_url })
    })

  const confirmTotp = (e: React.FormEvent) => {
    e.preventDefault()
    return run(async () => handleResult(await act('onboarding-totp', { ticket: ob!.ticket, code: totpCode })))
  }

  const skipTotp = () => run(async () => handleResult(await act('onboarding-totp', { ticket: ob!.ticket, skip: true })))

  const showCodes = () =>
    run(async () => {
      const d = await act('onboarding-recovery', { ticket: ob!.ticket })
      setCodes(d.recovery_codes ?? [])
    })

  const copyCodes = async () => {
    try {
      await navigator.clipboard.writeText((codes ?? []).join('\n'))
      setCopied(true)
    } catch {
      setError('Could not copy. Select the codes and copy them by hand.')
    }
  }

  const confirmRecovery = () => run(async () => handleResult(await act('onboarding-recovery', { ticket: ob!.ticket, confirm: true })))

  const finish = () => run(async () => handleResult(await act('onboarding-terms', { ticket: ob!.ticket, accept: true })))

  const other = methods.filter(m => m !== mode)
  const labelFor: Record<Method, string> = { passkey: 'Use a passkey', totp: 'Use authenticator code', recovery_code: 'Use a recovery code' }

  const stepIndex = ob ? STEPS.findIndex(s => s.id === ob.step) : 0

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
            <li className="flex gap-3"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-400" />Members invited by an administrator</li>
            <li className="flex gap-3"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-400" />Email or Google, then a passkey or authenticator code at every sign-in</li>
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

          {view !== 'onboarding' && (
            <>
              <h1 className="text-2xl font-bold text-foreground mb-1">Sign in to the controller</h1>
              <p className="text-sm text-foreground-muted mb-6">Controller members only. Confirm your email or Google account, then a passkey or authenticator code, every time.</p>
            </>
          )}

          {view === 'onboarding' && ob && (
            <>
              <h1 className="text-2xl font-bold text-foreground mb-1">Set up your access</h1>
              <p className="text-sm text-foreground-muted mb-4">{ob.email}</p>
              <ol aria-label="Setup steps" className="mb-6 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                {STEPS.map((s, i) => (
                  <li
                    key={s.id}
                    aria-current={i === stepIndex ? 'step' : undefined}
                    className={i === stepIndex ? 'font-semibold text-accent-500' : i < stepIndex ? 'text-foreground' : 'text-foreground-muted'}
                  >
                    {i < stepIndex ? '✓ ' : ''}{s.label}
                  </li>
                ))}
              </ol>
            </>
          )}

          {hint && !error && (
            <div role="status" className="mb-4 rounded-lg border border-border-default bg-surface-secondary px-4 py-3 text-sm text-foreground-secondary">
              {hint}
            </div>
          )}

          {error && (
            <div role="alert" className="mb-4 border rounded-lg px-4 py-3 text-sm font-medium bg-red-500/10 border-red-500/40 text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          {view === 'identity' && (
            <div className="space-y-5">
              {GOOGLE_CLIENT_ID && !sent && (
                <>
                  <button type="button" onClick={handleGoogle} disabled={busy} className={GHOST}>
                    Continue with Google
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
                  {invite ? (
                    <p className="text-sm text-foreground">Welcome to the Jeffi controller. We&apos;ll email you a code to confirm it&apos;s you.</p>
                  ) : (
                    <div>
                      <label htmlFor="email" className="block text-sm font-medium text-foreground mb-1.5">Email</label>
                      <input id="email" type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" className={FIELD} />
                    </div>
                  )}
                  <button type="submit" disabled={busy} className={BTN}>{busy ? 'Sending code…' : invite ? 'Email me a code' : 'Send verification code'}</button>
                </form>
              ) : (
                <form onSubmit={verifyEmail} className="space-y-4">
                  <div>
                    <label htmlFor="otp" className="block text-sm font-medium text-foreground mb-1.5">
                      Enter the 6-digit code sent to <span className="font-semibold break-words">{sentTo}</span>
                    </label>
                    <input
                      id="otp"
                      value={otp}
                      onChange={e => setOtp(digits(e.target.value))}
                      required
                      autoFocus
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="000000"
                      className={CODE_FIELD}
                    />
                  </div>
                  <button type="submit" disabled={busy || otp.length !== 6} className={BTN}>{busy ? 'Verifying…' : 'Continue'}</button>
                  <div className="flex items-center justify-between text-sm">
                    {invite ? <span /> : <button type="button" onClick={() => { setSent(false); setOtp(''); setError('') }} className={LINK}>← Use a different email</button>}
                    <button type="button" onClick={() => sendCode()} disabled={busy || wait > 0} className={LINK}>{wait > 0 ? `Resend code in ${wait}s` : 'Resend code'}</button>
                  </div>
                </form>
              )}
            </div>
          )}

          {view === 'mfa' && (
            <div className="space-y-5">
              {mode === 'passkey' && (
                <button type="button" onClick={verifyPasskey} disabled={busy} className={BTN}>{busy ? 'Waiting for your passkey…' : 'Use your passkey'}</button>
              )}
              {mode === 'totp' && (
                <form onSubmit={verifyCode('totp')} className="space-y-4">
                  <div>
                    <label htmlFor="code" className="block text-sm font-medium text-foreground mb-1.5">Enter the 6-digit code from your authenticator app</label>
                    <input
                      id="code"
                      value={code}
                      onChange={e => setCode(digits(e.target.value))}
                      required
                      autoFocus
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="000000"
                      className={CODE_FIELD}
                    />
                  </div>
                  <button type="submit" disabled={busy || code.length !== 6} className={BTN}>{busy ? 'Verifying…' : 'Verify and Continue'}</button>
                </form>
              )}
              {mode === 'recovery_code' && (
                <form onSubmit={verifyCode('recovery_code')} className="space-y-4">
                  <div>
                    <label htmlFor="recovery" className="block text-sm font-medium text-foreground mb-1.5">Enter one of your recovery codes</label>
                    <input
                      id="recovery"
                      value={code}
                      onChange={e => setCode(e.target.value.toUpperCase().slice(0, 11))}
                      required
                      autoFocus
                      autoComplete="off"
                      placeholder="XXXXX-XXXXX"
                      className={`${FIELD} tracking-widest text-center font-mono`}
                    />
                  </div>
                  <button type="submit" disabled={busy || !code.trim()} className={BTN}>{busy ? 'Verifying…' : 'Use recovery code'}</button>
                </form>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <button type="button" onClick={reset} className={LINK}>← Use a different account</button>
                <span className="flex flex-wrap gap-x-4">
                  {other.map(m => (
                    <button key={m} type="button" onClick={() => switchMode(m)} className={LINK}>{labelFor[m]}</button>
                  ))}
                </span>
              </div>
            </div>
          )}

          {view === 'onboarding' && ob && (
            <div className="space-y-5">
              {ob.step === 'name' && (
                <form onSubmit={saveName} className="space-y-4">
                  <div>
                    <label htmlFor="ob-name" className="block text-sm font-medium text-foreground mb-1.5">Your name</label>
                    <input id="ob-name" value={name} onChange={e => setName(e.target.value)} required autoFocus autoComplete="name" className={FIELD} />
                  </div>
                  <button type="submit" disabled={busy || !name.trim()} className={BTN}>{busy ? 'Saving…' : 'Continue'}</button>
                </form>
              )}

              {ob.step === 'passkey' && (
                <div className="space-y-4">
                  <p className="text-sm text-foreground-muted">A passkey is needed for every sign-in. It stays on this device or in your password manager, and unlocks with your fingerprint, face or screen lock.</p>
                  {supported ? (
                    <>
                      <div>
                        <label htmlFor="pk-name" className="block text-sm font-medium text-foreground mb-1.5">Passkey name</label>
                        <input id="pk-name" value={passkeyName} onChange={e => setPasskeyName(e.target.value)} maxLength={60} className={FIELD} />
                      </div>
                      <button type="button" onClick={addPasskey} disabled={busy} className={BTN}>{busy ? 'Waiting for your passkey…' : 'Create a passkey'}</button>
                    </>
                  ) : (
                    <p className="text-sm text-red-600 dark:text-red-400">This browser can&apos;t create passkeys. Open this page in a browser that can, such as a current Chrome, Safari or Edge.</p>
                  )}
                </div>
              )}

              {ob.step === 'totp' && (
                <div className="space-y-4">
                  {!totpSetup ? (
                    <>
                      <p className="text-sm text-foreground-muted">Add an authenticator app as a backup. It gives you a second way in if your passkey isn&apos;t at hand.</p>
                      <button type="button" onClick={startTotp} disabled={busy} className={BTN}>Set up an authenticator app</button>
                    </>
                  ) : (
                    <form onSubmit={confirmTotp} className="space-y-4">
                      <p className="text-sm text-foreground-muted">Scan this code with your authenticator app, or type the key in by hand.</p>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={totpSetup.qr_data_url} alt="Authenticator QR code" width={176} height={176} className="mx-auto rounded-lg bg-white p-2" />
                      <p className="text-center text-xs text-foreground-muted">Key: <code className="font-mono text-foreground break-all select-all">{totpSetup.secret}</code></p>
                      <div>
                        <label htmlFor="ob-totp" className="block text-sm font-medium text-foreground mb-1.5">Enter the 6-digit code from the app</label>
                        <input
                          id="ob-totp"
                          value={totpCode}
                          onChange={e => setTotpCode(digits(e.target.value))}
                          required
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          placeholder="000000"
                          className={CODE_FIELD}
                        />
                      </div>
                      <button type="submit" disabled={busy || totpCode.length !== 6} className={BTN}>{busy ? 'Verifying…' : 'Verify and continue'}</button>
                    </form>
                  )}
                  <button type="button" onClick={skipTotp} disabled={busy} className={`${LINK} text-sm`}>Skip for now</button>
                </div>
              )}

              {ob.step === 'recovery' && (
                <div className="space-y-4">
                  {!codes ? (
                    <>
                      <p className="text-sm text-foreground-muted">Recovery codes get you in if you lose your passkey and authenticator. Each works once. Coming back to this step makes a new set and the old ones stop working.</p>
                      <button type="button" onClick={showCodes} disabled={busy} className={BTN}>Show my recovery codes</button>
                    </>
                  ) : (
                    <>
                      <ul aria-label="Recovery codes" className="grid grid-cols-2 gap-2 rounded-lg border border-border-default bg-surface-elevated p-3 font-mono text-sm text-foreground">
                        {codes.map(c => <li key={c} className="select-all">{c}</li>)}
                      </ul>
                      <div className="flex gap-2">
                        <button type="button" onClick={copyCodes} className={GHOST}>{copied ? 'Copied' : 'Copy'}</button>
                        <button type="button" onClick={() => download('jeffi-controller-recovery-codes.txt', codes.join('\n') + '\n')} className={GHOST}>Download</button>
                      </div>
                      <label className="flex items-start gap-2 text-sm text-foreground">
                        <input type="checkbox" checked={saved} onChange={e => setSaved(e.target.checked)} className="mt-0.5" />
                        I saved these codes somewhere safe
                      </label>
                      <button type="button" onClick={confirmRecovery} disabled={busy || !saved} className={BTN}>Continue</button>
                    </>
                  )}
                </div>
              )}

              {ob.step === 'terms' && (
                <div className="space-y-4">
                  <div className="rounded-lg border border-border-default bg-surface-elevated p-4 text-sm text-foreground-muted space-y-2">
                    <p className="font-semibold text-foreground">Controller access terms</p>
                    <ul className="list-disc pl-5 space-y-1">
                      <li>Your access is personal and every action is logged.</li>
                      <li>Never share your codes, passkeys or recovery codes.</li>
                      <li>Use only the access your work needs (least privilege).</li>
                      <li>Access can be suspended or removed at any time.</li>
                      <li>Activity is audited.</li>
                    </ul>
                    <p className="text-xs">Version {ob.termsVersion}</p>
                  </div>
                  <label className="flex items-start gap-2 text-sm text-foreground">
                    <input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} className="mt-0.5" />
                    I have read and accept these terms
                  </label>
                  <button type="button" onClick={finish} disabled={busy || !accepted} className={BTN}>{busy ? 'Finishing…' : 'Finish setup'}</button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  )
}
