'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import type { GoogleOAuthResult } from '@/lib/client/google-oauth-popup'
import { trackOwnerAuth } from '@controller/lib/client/ecom-analytics'
import { useLeaveTo } from '@/components/auth/useLeaveTo'
import { useEcomHref } from './EcomLink'
import { SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'
import { visitorGeo } from '@controller/lib/marketing/ecom-traffic/geo'
import { HOME_COUNTRY, foreignNumber } from '@controller/lib/region/signup-countries'

const NO_HEADERS = { get: () => null }

// OTP + Google auth form for ecom owners. mode 'signup' collects a name; 'signin'
// doesn't. Both hit the same ecom auth endpoints (findOrCreateOwner upserts).
// onboardQuery ("plan=growth&interval=yearly" or "service=showcase", validated server-side) is carried to /onboard; returnTo
// (a claim link, validated server-side) sends them back there.
export default function OwnerAuthForm({ mode, onboardQuery = null, returnTo = null }: { mode: 'signup' | 'signin'; onboardQuery?: string | null; returnTo?: string | null }) {
  const t = useTranslations('controller.ecom')
  const localize = useEcomHref()
  const router = useRouter()
  const { showToast } = useToast()
  const [step, setStep] = useState<'email' | 'otp'>('email')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [otp, setOtp] = useState('')
  const [busy, setBusy] = useState(false)
  const [viaPhone, setViaPhone] = useState(false)
  // The forms are noValidate: these replace the browser's own "fill out this field" bubbles.
  const [errors, setErrors] = useState<{ name?: string; email?: string; otp?: string }>({})
  const { leaving, go } = useLeaveTo()
  const showcase = onboardQuery === 'service=showcase'
  // Codes reach Indian numbers only for now (D11): a visitor from elsewhere, by the browser's zone or language, isn't offered the phone.
  const [abroad, setAbroad] = useState(false)
  useEffect(() => {
    const { country } = visitorGeo(NO_HEADERS, Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.language)
    setAbroad(!!country && country !== HOME_COUNTRY)
  }, [])

  const field = 'w-full rounded-xl bg-surface-elevated px-4 py-3 text-foreground ecom-field border-transparent'
  const input = `${field} text-[16px] sm:text-sm`

  async function sendOtp(e: React.FormEvent) {
    e.preventDefault()
    const found = {
      name: mode === 'signup' && !name.trim() ? t('auth.enterName') : undefined,
      email: !email.trim() ? t('auth.enterEmail') : !EMAIL_RE.test(email.trim()) ? t('auth.invalidEmail') : undefined,
    }
    setErrors(found)
    if (found.name || found.email) return
    setBusy(true)
    try {
      const res = await fetch('/api/ecom/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The code's email greets a new owner by the name they typed.
        body: JSON.stringify({ email, name: mode === 'signup' ? name.trim() || undefined : undefined }),
      })
      const data = await res.json()
      if (!res.ok) showToast(data.error || t('auth.sendOtpFailed'), 'error')
      else setStep('otp')
    } catch {
      showToast(t('auth.networkError'), 'error')
    } finally {
      setBusy(false)
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault()
    if (!/^\d{6}$/.test(otp)) {
      setErrors({ otp: t('auth.enterCode') })
      return
    }
    setErrors({})
    setBusy(true)
    try {
      const res = await fetch('/api/ecom/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, otp, name: mode === 'signup' ? name : undefined }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || t('auth.invalidOtp'), 'error')
        return
      }
      trackOwnerAuth(mode, 'email')
      // New owner (or one who picked a plan) → onboarding wizard; returning → dashboard.
      go(afterAuth(mode, onboardQuery, returnTo))
      router.refresh()
    } catch {
      showToast(t('auth.networkError'), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="w-full max-w-sm mx-auto">
      <div>
        <h1 className="font-display font-black text-3xl sm:text-4xl text-foreground text-center sm:text-left">
          {mode === 'signin' ? t('auth.welcomeBack') : showcase ? t('auth.showcaseTitle') : t('auth.createTitle')}
        </h1>
        <p className="text-sm text-foreground-muted mt-2 text-center sm:text-left">
          {mode === 'signin' ? t('auth.signinSubtitle') : showcase ? t('auth.showcaseSubtitle', { days: SHOWCASE_TRIAL_DAYS }) : t('auth.signupSubtitle')}
        </p>

        {viaPhone ? (
          <PhoneFlow
            mode={mode}
            field={field}
            input={input}
            onDone={() => {
              trackOwnerAuth(mode, 'phone')
              go(afterAuth(mode, onboardQuery, returnTo))
              router.refresh()
            }}
            onBack={() => setViaPhone(false)}
          />
        ) : step === 'email' ? (
          <form noValidate onSubmit={sendOtp} className="mt-6 space-y-4">
            {mode === 'signup' && (
              <div>
                <input
                  className={input}
                  placeholder={t('auth.yourName')}
                  aria-label={t('auth.yourName')}
                  value={name}
                  onChange={e => {
                    setName(e.target.value)
                    setErrors(v => ({ ...v, name: undefined }))
                  }}
                  aria-invalid={!!errors.name || undefined}
                  aria-describedby={errors.name ? 'owner-name-error' : undefined}
                />
                <FieldError id="owner-name-error" message={errors.name} />
              </div>
            )}
            <div>
              <input
                className={input}
                type="email"
                placeholder="you@business.com"
                aria-label={t('auth.email')}
                value={email}
                onChange={e => {
                  setEmail(e.target.value)
                  setErrors(v => ({ ...v, email: undefined }))
                }}
                aria-invalid={!!errors.email || undefined}
                aria-describedby={errors.email ? 'owner-email-error' : undefined}
              />
              <FieldError id="owner-email-error" message={errors.email} />
            </div>
            <button
              disabled={busy}
              className="ecom-accent-bg w-full rounded-full disabled:opacity-50 text-white font-display font-bold py-3 transition-colors"
            >
              {busy ? t('auth.sending') : t('auth.continueEmail')}
            </button>
          </form>
        ) : (
          <form noValidate onSubmit={verify} className="mt-6 space-y-4">
            <p className="text-sm text-foreground-secondary break-words">
              {t.rich('auth.codeSentTo', { to: email, b: chunks => <span className="font-medium">{chunks}</span> })}
            </p>
            <div>
              <input
                className={`${field} tracking-[0.4em] text-center text-lg`}
                inputMode="numeric"
                maxLength={6}
                placeholder="••••••"
                aria-label={t('auth.codeLabel')}
                value={otp}
                onChange={e => {
                  setOtp(e.target.value.replace(/\D/g, ''))
                  setErrors({})
                }}
                aria-invalid={!!errors.otp || undefined}
                aria-describedby={errors.otp ? 'owner-otp-error' : undefined}
              />
              <FieldError id="owner-otp-error" message={errors.otp} />
            </div>
            <button
              disabled={busy || leaving}
              className="ecom-accent-bg w-full inline-flex items-center justify-center gap-2 rounded-full disabled:opacity-50 text-white font-display font-bold py-3 transition-colors"
            >
              {(busy || leaving) && <Spinner />}
              {busy || leaving ? t('auth.signingYouIn') : mode === 'signup' ? t('auth.createAccount') : t('auth.signIn')}
            </button>
            <button
              type="button"
              onClick={() => {
                setErrors({})
                setStep('email')
              }}
              className="w-full min-h-11 sm:min-h-0 text-sm text-foreground-muted hover:text-foreground"
            >
              {t('auth.differentEmail')}
            </button>
          </form>
        )}

        <div className="my-6 flex items-center gap-3 text-xs text-foreground-muted">
          <span className="flex-1 h-px bg-border-default" /> {t('auth.or')} <span className="flex-1 h-px bg-border-default" />
        </div>

        <GoogleButton mode={mode} onboardQuery={onboardQuery} returnTo={returnTo} onError={m => showToast(m, 'error')} />
        {!viaPhone && !abroad && (
          <button
            type="button"
            onClick={() => setViaPhone(true)}
            className="org-sand org-sand-hover mt-3 w-full inline-flex items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold text-foreground transition-colors"
          >
            {t('auth.continuePhone')}
          </button>
        )}

        <p className="mt-6 text-center text-sm text-foreground-muted">
          {mode === 'signup' ? (
            <>
              {t('auth.haveAccount')}{' '}
              <a href={localize(authHref('/signin', onboardQuery, returnTo))} className="org-burgundy-text font-semibold hover:underline inline-flex min-h-11 items-center sm:inline sm:min-h-0">
                {t('auth.signIn')}
              </a>
            </>
          ) : (
            <>
              {t('auth.newHere')}{' '}
              <a href={localize(authHref('/signup', onboardQuery, returnTo))} className="org-burgundy-text font-semibold hover:underline inline-flex min-h-11 items-center sm:inline sm:min-h-0">
                {t('auth.getStarted')}
              </a>
            </>
          )}
        </p>
      </div>
    </div>
  )
}

// Google sign-in — uses the same popup OAuth flow as the storefront (returns an
// access token from Google), then posts it to the ecom owner auth route. This
// avoids Google Identity Services One Tap, which needs stricter origin config.
function GoogleButton({
  mode,
  onboardQuery,
  returnTo,
  onError,
}: {
  mode: 'signup' | 'signin'
  onboardQuery: string | null
  returnTo: string | null
  onError: (m: string) => void
}) {
  const t = useTranslations('controller.ecom')
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const { leaving, go } = useLeaveTo()

  // Back from Google in this tab: finish sign-in with the returned token.
  useEffect(() => {
    if (/(^|[#&])access_token=/.test(window.location.hash)) setBusy(true)
    import('@/lib/client/google-oauth-popup').then(m => {
      const r = m.consumeGoogleRedirect()
      if (r) start(r)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function start(returned?: GoogleOAuthResult) {
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
    if (!clientId) {
      onError(t('auth.googleNotConfigured'))
      return
    }
    setBusy(true)
    try {
      const { openGoogleOAuthPopup } = await import('@/lib/client/google-oauth-popup')
      const result = returned ?? (await openGoogleOAuthPopup({ clientId }))
      if (!result.accessToken) {
        if (result.error && result.error !== 'popup_closed') onError(result.error)
        return
      }
      const res = await fetch('/api/ecom/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken: result.accessToken }),
      })
      const data = await res.json()
      if (!res.ok) {
        onError(data.error || t('auth.googleFailed'))
        return
      }
      trackOwnerAuth(mode, 'google')
      go(afterAuth(mode, onboardQuery, returnTo))
      router.refresh()
    } catch {
      onError(t('auth.networkError'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        onClick={() => start()}
        disabled={busy || leaving}
        className="org-sand org-sand-hover w-full inline-flex items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold text-foreground transition-colors disabled:opacity-50"
      >
        {busy || leaving ? (
          <Spinner />
        ) : (
          <svg className="w-4 h-4" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z"
            />
            <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84z" />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84C6.71 7.3 9.14 5.38 12 5.38z"
            />
          </svg>
        )}
        {busy || leaving ? t('auth.signingIn') : t('auth.continueGoogle')}
      </button>
    </>
  )
}

// Phone sign-in: number, code, then (only for a number no account holds yet) an email and its code.
function PhoneFlow({ mode, field, input, onDone, onBack }: { mode: 'signup' | 'signin'; field: string; input: string; onDone: () => void; onBack: () => void }) {
  const t = useTranslations('controller.ecom')
  const { showToast } = useToast()
  const [step, setStep] = useState<'phone' | 'code' | 'email' | 'emailCode'>('phone')
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [email, setEmail] = useState('')
  const [emailCode, setEmailCode] = useState('')
  const [ticket, setTicket] = useState('')
  const [hint, setHint] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>()

  async function call(url: string, body: object): Promise<any | null> {
    setBusy(true)
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 410) {
          setTicket('')
          setStep('phone')
        }
        showToast(data.error || t('auth.somethingWrong'), 'error')
        return null
      }
      return data
    } catch {
      showToast(t('auth.networkError'), 'error')
      return null
    } finally {
      setBusy(false)
    }
  }

  async function sendPhone(e: React.FormEvent) {
    e.preventDefault()
    if (foreignNumber(phone)) return setError(t('auth.indiaOnly'))
    if (!/^(\+?91)?[6-9]\d{9}$/.test(phone.replace(/[\s-]/g, ''))) return setError(t('auth.invalidMobile'))
    setError(undefined)
    if (await call('/api/ecom/auth/phone/send-otp', { phone })) setStep('code')
  }
  async function verifyPhone(e: React.FormEvent) {
    e.preventDefault()
    if (!/^\d{6}$/.test(code)) return setError(t('auth.enterCode'))
    setError(undefined)
    const d = await call('/api/ecom/auth/phone/verify-otp', { phone, code })
    if (!d) return
    if (d.needEmail) {
      setTicket(d.ticket)
      setHint(typeof d.emailHint === 'string' ? d.emailHint : '')
      setStep('email')
    } else onDone()
  }
  async function sendEmail(e: React.FormEvent) {
    e.preventDefault()
    if (!EMAIL_RE.test(email.trim())) return setError(t('auth.invalidEmail'))
    setError(undefined)
    if (await call('/api/ecom/auth/phone/email/send-otp', { ticket, email: email.trim() })) setStep('emailCode')
  }
  async function verifyEmail(e: React.FormEvent) {
    e.preventDefault()
    if (!/^\d{6}$/.test(emailCode)) return setError(t('auth.enterCode'))
    setError(undefined)
    if (await call('/api/ecom/auth/phone/email/verify', { ticket, email: email.trim(), code: emailCode })) onDone()
  }

  const codeInput = (value: string, set: (v: string) => void) => (
    <div>
      <input
        className={`${field} tracking-[0.4em] text-center text-lg`}
        inputMode="numeric"
        maxLength={6}
        placeholder="••••••"
        aria-label={t('auth.codeLabel')}
        value={value}
        onChange={e => {
          set(e.target.value.replace(/\D/g, ''))
          setError(undefined)
        }}
        aria-invalid={!!error || undefined}
      />
      <FieldError id="owner-phone-error" message={error} />
    </div>
  )
  const submit = (label: string, busyLabel: string) => (
    <button disabled={busy} className="ecom-accent-bg w-full inline-flex items-center justify-center gap-2 rounded-full disabled:opacity-50 text-white font-display font-bold py-3 transition-colors">
      {busy && <Spinner />}
      {busy ? busyLabel : label}
    </button>
  )
  const back = (label: string, to: () => void) => (
    <button type="button" onClick={() => { setError(undefined); to() }} className="w-full min-h-11 sm:min-h-0 text-sm text-foreground-muted hover:text-foreground">
      {label}
    </button>
  )

  if (step === 'phone')
    return (
      <form noValidate onSubmit={sendPhone} className="mt-6 space-y-4">
        <div>
          <input
            className={input}
            type="tel"
            inputMode="tel"
            placeholder={t('auth.mobileNumber')}
            aria-label={t('auth.mobileNumber')}
            value={phone}
            onChange={e => {
              setPhone(e.target.value)
              setError(undefined)
            }}
            aria-invalid={!!error || undefined}
          />
          <FieldError id="owner-phone-error" message={error} />
        </div>
        {submit(t('auth.sendCode'), t('auth.sending'))}
        {back(t('auth.useEmailInstead'), onBack)}
      </form>
    )
  if (step === 'code')
    return (
      <form noValidate onSubmit={verifyPhone} className="mt-6 space-y-4">
        <p className="text-sm text-foreground-secondary break-words">{t.rich('auth.codeSentTo', { to: phone, b: chunks => <span className="font-medium">{chunks}</span> })}</p>
        {codeInput(code, setCode)}
        {submit(mode === 'signup' ? t('auth.continue') : t('auth.signIn'), t('auth.checking'))}
        {back(t('auth.differentNumber'), () => setStep('phone'))}
      </form>
    )
  if (step === 'email')
    return (
      <form noValidate onSubmit={sendEmail} className="mt-6 space-y-4">
        <p className="text-sm text-foreground-secondary break-words">
          {hint ? t.rich('auth.numberOnAccount', { email: hint, b: chunks => <span className="font-medium">{chunks}</span> }) : t('auth.numberVerified')}
        </p>
        <div>
          <input
            className={input}
            type="email"
            placeholder="you@business.com"
            aria-label={t('auth.email')}
            value={email}
            onChange={e => {
              setEmail(e.target.value)
              setError(undefined)
            }}
            aria-invalid={!!error || undefined}
          />
          <FieldError id="owner-phone-error" message={error} />
        </div>
        {submit(t('auth.sendCode'), t('auth.sending'))}
      </form>
    )
  return (
    <form noValidate onSubmit={verifyEmail} className="mt-6 space-y-4">
      <p className="text-sm text-foreground-secondary break-words">{t.rich('auth.codeSentTo', { to: email, b: chunks => <span className="font-medium">{chunks}</span> })}</p>
      {codeInput(emailCode, setEmailCode)}
      {submit(mode === 'signup' ? t('auth.createAccount') : t('auth.signIn'), t('auth.signingYouIn'))}
      {back(t('auth.differentEmail'), () => setStep('email'))}
    </form>
  )
}

// The server's check (lib/auth/social/account.ts).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null
  return (
    <p id={id} role="alert" className="mt-1 text-xs text-[var(--org-burgundy-deep)]">
      {message}
    </p>
  )
}

function afterAuth(mode: 'signup' | 'signin', onboardQuery: string | null, returnTo: string | null): string {
  if (returnTo) return returnTo
  if (onboardQuery) return `/onboard?${onboardQuery}`
  return mode === 'signup' ? '/onboard' : '/dashboard'
}

function authHref(path: string, onboardQuery: string | null, returnTo: string | null): string {
  const q = [onboardQuery, returnTo ? `next=${encodeURIComponent(returnTo)}` : null].filter(Boolean).join('&')
  return q ? `${path}?${q}` : path
}

function Spinner() {
  return <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
}
