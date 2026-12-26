'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { PasskeyCancelled, createPasskey, defaultPasskeyName, getPasskeyAssertion, passkeysSupported, postJson } from '@/lib/client/webauthn'
import { consumeGoogleRedirect, openGoogleOAuthPopup } from '@/lib/client/google-oauth-popup'
import { clientError } from '@controller/components/controller/client-errors'
import Ltr from '@/components/ui/Ltr'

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

const BTN = 'control-md max-md:h-control w-full bg-accent-500 hover:bg-accent-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold transition-colors'
const GHOST = 'control-md max-md:h-control w-full gap-2 border border-border-default bg-surface-elevated hover:bg-surface-secondary transition-colors font-medium text-foreground disabled:opacity-60 disabled:cursor-not-allowed'
const FIELD = 'field-md w-full border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent transition-colors'
const LINK = 'text-foreground-muted hover:text-foreground disabled:opacity-50 max-md:min-h-11'
const CODE_FIELD = `${FIELD} tracking-widest text-center text-xl`

const STEPS: ('email' | Step)[] = ['email', 'name', 'passkey', 'totp', 'recovery', 'terms']
const TERMS = ['personal', 'neverShare', 'leastPrivilege', 'removal', 'audited'] as const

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
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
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
    const timer = setTimeout(() => setWait(w => w - 1), 1000)
    return () => clearTimeout(timer)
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
    throw new Error(t('login.unexpected'))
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
        if (view === 'mfa') setHint(t('login.noPasskeyUsed'))
        return
      }
      // A step already done (a retried request, another tab): the 409 names the real next step, so go there.
      const stale = err as { status?: number; data?: Result }
      if (stale?.status === 409 && stale.data?.onboarding && stale.data.ticket && stale.data.step) {
        handleResult(stale.data)
        return
      }
      const msg = err instanceof Error ? clientError(t, err.message) : t('login.failed')
      const expired = (err as { status?: number })?.status === 401 && view === 'onboarding'
      setError(expired ? t('login.expired', { message: msg }) : msg)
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
    else setError(t('login.googleFailed'))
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
      setError(t('account.recovery.copyFailed'))
    }
  }

  const confirmRecovery = () => run(async () => handleResult(await act('onboarding-recovery', { ticket: ob!.ticket, confirm: true })))

  const finish = () => run(async () => handleResult(await act('onboarding-terms', { ticket: ob!.ticket, accept: true })))

  const other = methods.filter(m => m !== mode)
  const labelFor: Record<Method, string> = { passkey: t('login.switch.passkey'), totp: t('login.switch.totp'), recovery_code: t('login.switch.recoveryCode') }

  const stepIndex = ob ? STEPS.indexOf(ob.step) : 0

  return (
    <main className="min-h-[100dvh] grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] bg-surface">
      <section className="console-bar relative hidden lg:flex flex-col justify-between overflow-hidden px-12 py-12 text-white">
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(to_right,white_1px,transparent_1px),linear-gradient(to_bottom,white_1px,transparent_1px)] [background-size:44px_44px]" />
        <div className="relative flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-accent-500 text-sm font-bold text-white">JC</span>
          <span className="text-sm font-semibold tracking-wide text-white/90">Jeffi Controller</span>
        </div>
        <div className="relative max-w-md">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-300">{t('login.eyebrow')}</p>
          <p className="mt-4 text-3xl font-semibold leading-tight">{t('login.headline')}</p>
          <ul className="mt-8 space-y-3 text-sm text-white/70">
            <li className="flex gap-3"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-400" />{t('login.points.invited')}</li>
            <li className="flex gap-3"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-400" />{t('login.points.secondStep')}</li>
            <li className="flex gap-3"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-400" />{t('login.points.confirmAgain')}</li>
          </ul>
        </div>
        <p className="relative text-xs text-white/40">{t('login.footnote')}</p>
      </section>
      <div className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-accent-500 text-sm font-bold text-white">JC</span>
            <span className="text-sm font-semibold text-foreground">Jeffi Controller</span>
          </div>

          {view !== 'onboarding' && (
            <>
              <h1 className="text-2xl font-bold text-foreground mb-1">{t('login.title')}</h1>
              <p className="text-sm text-foreground-muted mb-6">{t('login.intro')}</p>
            </>
          )}

          {view === 'onboarding' && ob && (
            <>
              <h1 className="text-2xl font-bold text-foreground mb-1">{t('login.setupTitle')}</h1>
              <p className="text-sm text-foreground-muted mb-4"><Ltr>{ob.email}</Ltr></p>
              <ol aria-label={t('login.stepsLabel')} className="mb-6 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                {STEPS.map((s, i) => (
                  <li
                    key={s}
                    aria-current={i === stepIndex ? 'step' : undefined}
                    className={i === stepIndex ? 'font-semibold text-accent-500' : i < stepIndex ? 'text-foreground' : 'text-foreground-muted'}
                  >
                    {i < stepIndex ? '✓ ' : ''}{t(`login.steps.${s}`)}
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
                    {t('login.google')}
                  </button>
                  <div className="flex items-center gap-3 text-foreground-muted text-sm">
                    <div className="flex-1 h-px bg-border-default" />
                    <span>{t('login.or')}</span>
                    <div className="flex-1 h-px bg-border-default" />
                  </div>
                </>
              )}
              {!sent ? (
                <form onSubmit={sendCode} className="space-y-4">
                  {invite ? (
                    <p className="text-sm text-foreground">{t('login.welcomeInvite')}</p>
                  ) : (
                    <div>
                      <label htmlFor="email" className="block text-sm font-medium text-foreground mb-1.5">{t('login.email')}</label>
                      <input id="email" type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" className={FIELD} />
                    </div>
                  )}
                  <button type="submit" disabled={busy} className={BTN}>{busy ? t('login.sendingCode') : invite ? t('login.emailMeCode') : t('login.sendCode')}</button>
                </form>
              ) : (
                <form onSubmit={verifyEmail} className="space-y-4">
                  <div>
                    <label htmlFor="otp" className="block text-sm font-medium text-foreground mb-1.5">
                      {t.rich('login.codeSentTo', { email: sentTo, b: chunks => <span className="font-semibold break-words">{chunks}</span> })}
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
                  <button type="submit" disabled={busy || otp.length !== 6} className={BTN}>{busy ? t('login.verifying') : tc('actions.continue')}</button>
                  <div className="flex items-center justify-between text-sm">
                    {invite ? <span /> : <button type="button" onClick={() => { setSent(false); setOtp(''); setError('') }} className={LINK}>{t('login.differentEmail')}</button>}
                    <button type="button" onClick={() => sendCode()} disabled={busy || wait > 0} className={LINK}>{wait > 0 ? t('login.resendIn', { seconds: wait }) : t('login.resend')}</button>
                  </div>
                </form>
              )}
            </div>
          )}

          {view === 'mfa' && (
            <div className="space-y-5">
              {mode === 'passkey' && (
                <button type="button" onClick={verifyPasskey} disabled={busy} className={BTN}>{busy ? t('login.waitingPasskey') : t('login.usePasskey')}</button>
              )}
              {mode === 'totp' && (
                <form onSubmit={verifyCode('totp')} className="space-y-4">
                  <div>
                    <label htmlFor="code" className="block text-sm font-medium text-foreground mb-1.5">{t('login.authenticatorPrompt')}</label>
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
                  <button type="submit" disabled={busy || code.length !== 6} className={BTN}>{busy ? t('login.verifying') : t('login.verifyAndContinue')}</button>
                </form>
              )}
              {mode === 'recovery_code' && (
                <form onSubmit={verifyCode('recovery_code')} className="space-y-4">
                  <div>
                    <label htmlFor="recovery" className="block text-sm font-medium text-foreground mb-1.5">{t('login.recoveryPrompt')}</label>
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
                  <button type="submit" disabled={busy || !code.trim()} className={BTN}>{busy ? t('login.verifying') : t('login.useRecoveryCode')}</button>
                </form>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <button type="button" onClick={reset} className={LINK}>{t('login.differentAccount')}</button>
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
                    <label htmlFor="ob-name" className="block text-sm font-medium text-foreground mb-1.5">{t('login.yourName')}</label>
                    <input id="ob-name" value={name} onChange={e => setName(e.target.value)} required autoFocus autoComplete="name" className={FIELD} />
                  </div>
                  <button type="submit" disabled={busy || !name.trim()} className={BTN}>{busy ? t('login.saving') : tc('actions.continue')}</button>
                </form>
              )}

              {ob.step === 'passkey' && (
                <div className="space-y-4">
                  <p className="text-sm text-foreground-muted">{t('login.passkeyExplain')}</p>
                  {supported ? (
                    <>
                      <div>
                        <label htmlFor="pk-name" className="block text-sm font-medium text-foreground mb-1.5">{t('account.passkeys.name')}</label>
                        <input id="pk-name" value={passkeyName} onChange={e => setPasskeyName(e.target.value)} maxLength={60} className={FIELD} />
                      </div>
                      <button type="button" onClick={addPasskey} disabled={busy} className={BTN}>{busy ? t('login.waitingPasskey') : t('login.createPasskey')}</button>
                    </>
                  ) : (
                    <p className="text-sm text-red-600 dark:text-red-400">{t('login.passkeyUnsupported')}</p>
                  )}
                </div>
              )}

              {ob.step === 'totp' && (
                <div className="space-y-4">
                  {!totpSetup ? (
                    <>
                      <p className="text-sm text-foreground-muted">{t('login.totpExplain')}</p>
                      <button type="button" onClick={startTotp} disabled={busy} className={BTN}>{t('login.setUpTotp')}</button>
                    </>
                  ) : (
                    <form onSubmit={confirmTotp} className="space-y-4">
                      <p className="text-sm text-foreground-muted">{t('account.totp.scan')}</p>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={totpSetup.qr_data_url} alt={t('account.totp.qrAlt')} width={176} height={176} className="mx-auto rounded-lg bg-white p-2" />
                      <p className="text-center text-xs text-foreground-muted">{t.rich('account.totp.key', { secret: totpSetup.secret, code: chunks => <code className="font-mono text-foreground break-all select-all">{chunks}</code> })}</p>
                      <div>
                        <label htmlFor="ob-totp" className="block text-sm font-medium text-foreground mb-1.5">{t('login.appCodePrompt')}</label>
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
                      <button type="submit" disabled={busy || totpCode.length !== 6} className={BTN}>{busy ? t('login.verifying') : t('login.verifyContinue')}</button>
                    </form>
                  )}
                  <button type="button" onClick={skipTotp} disabled={busy} className={`${LINK} text-sm`}>{t('login.skip')}</button>
                </div>
              )}

              {ob.step === 'recovery' && (
                <div className="space-y-4">
                  {!codes ? (
                    <>
                      <p className="text-sm text-foreground-muted">{t('login.recoveryExplain')}</p>
                      <button type="button" onClick={showCodes} disabled={busy} className={BTN}>{t('login.showCodes')}</button>
                    </>
                  ) : (
                    <>
                      <ul aria-label={t('login.steps.recovery')} className="grid grid-cols-2 gap-2 rounded-lg border border-border-default bg-surface-elevated p-3 font-mono text-sm text-foreground">
                        {codes.map(c => <li key={c} className="select-all">{c}</li>)}
                      </ul>
                      <div className="flex gap-2">
                        <button type="button" onClick={copyCodes} className={GHOST}>{copied ? t('account.recovery.copied') : t('account.recovery.copy')}</button>
                        <button type="button" onClick={() => download('jeffi-controller-recovery-codes.txt', codes.join('\n') + '\n')} className={GHOST}>{t('account.recovery.download')}</button>
                      </div>
                      <label className="flex items-start gap-2 text-sm text-foreground">
                        <input type="checkbox" checked={saved} onChange={e => setSaved(e.target.checked)} className="mt-0.5" />
                        {t('login.savedCodes')}
                      </label>
                      <button type="button" onClick={confirmRecovery} disabled={busy || !saved} className={BTN}>{tc('actions.continue')}</button>
                    </>
                  )}
                </div>
              )}

              {ob.step === 'terms' && (
                <div className="space-y-4">
                  <div className="rounded-lg border border-border-default bg-surface-elevated p-4 text-sm text-foreground-muted space-y-2">
                    <p className="font-semibold text-foreground">{t('login.terms.title')}</p>
                    <ul className="list-disc ps-5 space-y-1">
                      {TERMS.map(k => <li key={k}>{t(`login.terms.${k}`)}</li>)}
                    </ul>
                    <p className="text-xs">{t('login.terms.version', { version: ob.termsVersion })}</p>
                  </div>
                  <label className="flex items-start gap-2 text-sm text-foreground">
                    <input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} className="mt-0.5" />
                    {t('login.terms.accept')}
                  </label>
                  <button type="button" onClick={finish} disabled={busy || !accepted} className={BTN}>{busy ? t('login.finishing') : t('login.finish')}</button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  )
}
