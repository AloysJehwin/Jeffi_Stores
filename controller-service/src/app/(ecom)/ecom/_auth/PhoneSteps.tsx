'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import Ltr from '@/components/ui/Ltr'
import { useToast } from '@/contexts/ToastContext'
import { CODE_INPUT, EMAIL_RE, FieldError, INPUT, Label, PRIMARY, QUIET, Spinner } from './parts'
import { NewAccount } from './TermsBox'

/** Where the code went: a number typed in the form, or a sign-in link whose number only the server knows. */
export type PhoneTarget = { phone: string } | { link: string }

// After a code went to a phone: the code, then (only for a number no account holds yet) an email and its code.
export default function PhoneSteps({
  mode,
  name,
  to,
  shown,
  accepted: ticked,
  onDone,
  onBack,
}: {
  mode: 'signup' | 'signin'
  name?: string
  to: PhoneTarget
  /** The number as the person sees it: typed, or masked for a link. */
  shown: string
  /** The terms were ticked on the sign-up form. */
  accepted: boolean
  onDone: () => void
  /** Back to the one field; with a note when the link or the phone check ended. */
  onBack: (note?: string) => void
}) {
  const t = useTranslations('controller.ecom')
  const { showToast } = useToast()
  const [step, setStep] = useState<'code' | 'email' | 'emailCode'>('code')
  const [code, setCode] = useState('')
  const [email, setEmail] = useState('')
  const [emailCode, setEmailCode] = useState('')
  const [ticket, setTicket] = useState('')
  const [hint, setHint] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const [accepted, setAccepted] = useState(ticked)
  const [termsError, setTermsError] = useState<string | undefined>()
  // No account has this email: the terms come before one is made.
  const [fresh, setFresh] = useState(false)

  async function call(url: string, body: object): Promise<any | null> {
    setBusy(true)
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await res.json().catch(() => ({}))
      if (res.status === 410) {
        onBack(data.linkEnded ? t('auth.linkEnded') : data.error || t('auth.somethingWrong'))
        return null
      }
      if (!res.ok) {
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

  async function verifyPhone(e: React.FormEvent) {
    e.preventDefault()
    if (!/^\d{6}$/.test(code)) return setError(t('auth.enterCode'))
    setError(undefined)
    const d = await call('/api/ecom/auth/phone/verify-otp', { ...to, code })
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
    if (fresh && !accepted) return setTermsError(t('auth.acceptRequired'))
    const body = { ticket, email: email.trim(), code: emailCode, name: mode === 'signup' && name?.trim() ? name.trim() : undefined, acceptTerms: accepted }
    const d = await call('/api/ecom/auth/phone/email/verify', body)
    if (d?.needTerms) setFresh(true)
    else if (d) onDone()
  }

  const codeInput = (id: string, value: string, set: (v: string) => void) => (
    <div>
      <input
        id={id}
        className={CODE_INPUT}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        placeholder="••••••"
        aria-label={t('auth.codeLabel')}
        value={value}
        onChange={e => {
          set(e.target.value.replace(/\D/g, ''))
          setError(undefined)
        }}
        aria-invalid={!!error || undefined}
        aria-describedby={error ? 'owner-phone-error' : undefined}
      />
      <FieldError id="owner-phone-error" message={error} />
    </div>
  )
  const submit = (label: string, busyLabel: string) => (
    <button disabled={busy} className={PRIMARY}>
      {busy && <Spinner />}
      {busy ? busyLabel : label}
    </button>
  )
  const back = (label: string, to: () => void) => (
    <button
      type="button"
      onClick={() => {
        setError(undefined)
        to()
      }}
      className={QUIET}
    >
      {label}
    </button>
  )

  if (step === 'code')
    return (
      <form noValidate onSubmit={verifyPhone} className="mt-6 space-y-4">
        <p className="text-sm text-foreground-secondary break-words">{t.rich('auth.codeSentTo', { to: shown, b: chunks => <Ltr className="font-medium">{chunks}</Ltr> })}</p>
        {codeInput('owner-phone-code', code, setCode)}
        {submit(mode === 'signup' ? t('auth.continue') : t('auth.signIn'), t('auth.checking'))}
        {back(t('auth.useAnother'), () => onBack())}
      </form>
    )
  if (step === 'email')
    return (
      <form noValidate onSubmit={sendEmail} className="mt-6 space-y-4">
        <p className="text-sm text-foreground-secondary break-words">
          {hint ? t.rich('auth.numberOnAccount', { email: hint, b: chunks => <span className="font-medium">{chunks}</span> }) : t('auth.numberVerified')}
        </p>
        <div>
          <Label htmlFor="owner-phone-email">{t('auth.email')}</Label>
          <input
            id="owner-phone-email"
            className={INPUT}
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@business.com"
            value={email}
            onChange={e => {
              setEmail(e.target.value)
              setError(undefined)
            }}
            aria-invalid={!!error || undefined}
            aria-describedby={error ? 'owner-phone-error' : undefined}
          />
          <FieldError id="owner-phone-error" message={error} />
        </div>
        {submit(t('auth.sendCode'), t('auth.sending'))}
      </form>
    )
  return (
    <form noValidate onSubmit={verifyEmail} className="mt-6 space-y-4">
      <p className="text-sm text-foreground-secondary break-words">{t.rich('auth.codeSentTo', { to: email, b: chunks => <span className="font-medium">{chunks}</span> })}</p>
      {codeInput('owner-email-code', emailCode, setEmailCode)}
      {fresh && (
        <NewAccount
          email={email.trim()}
          checked={accepted}
          onChange={v => {
            setAccepted(v)
            setTermsError(undefined)
          }}
          error={termsError}
        />
      )}
      {submit(mode === 'signup' || fresh ? t('auth.createAccount') : t('auth.signIn'), t('auth.signingYouIn'))}
      {back(t('auth.differentEmail'), () => {
        setFresh(false)
        setStep('email')
      })}
    </form>
  )
}
