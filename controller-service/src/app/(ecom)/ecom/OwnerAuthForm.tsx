'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { trackOwnerAuth } from '@controller/lib/client/ecom-analytics'
import { useLeaveTo } from '@/components/auth/useLeaveTo'
import type { SignInLinkView } from '@controller/lib/ecom/sign-in-link'
import { useEcomHref } from './EcomLink'
import { SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'
import { foreignNumber } from '@controller/lib/region/signup-countries'
import { useVisitorAbroad } from './_visitor/Visitor'
import GoogleButton from './_auth/GoogleButton'
import PhoneSteps, { type PhoneTarget } from './_auth/PhoneSteps'
import TermsBox, { NewAccount } from './_auth/TermsBox'
import { afterAuth, authHref, CODE_INPUT, EMAIL_RE, FieldError, identify, indiaCoded, indianMobile, INPUT, Label, PRIMARY, QUIET, Spinner } from './_auth/parts'
import { Slash } from './_ui'

// OTP + Google auth form for ecom owners: one field takes the email or the mobile number and works out which it is.
// mode 'signup' also asks for a name and the terms. Only a proven email learns whether an account exists: where the
// sign-in page would make a new one, the routes answer needTerms and the form shows the box first.
// onboardQuery ("plan=growth&interval=yearly" or "service=showcase", validated server-side) is carried to /onboard;
// returnTo (validated server-side) sends them back there. `link` comes from a sign-in link: the number is shown masked
// and the server sends the code to it; where no code can reach it, the form asks for the email in plain words.
// `linkEnded`: the page was opened from a link that has ended or is used up, which the form says.
export default function OwnerAuthForm({
  mode,
  onboardQuery = null,
  returnTo = null,
  link = null,
  linkEnded = false,
  framed = false,
}: {
  mode: 'signup' | 'signin'
  onboardQuery?: string | null
  returnTo?: string | null
  link?: SignInLinkView | null
  linkEnded?: boolean
  /** In a pop-up, which has the heading. */
  framed?: boolean
}) {
  const t = useTranslations('controller.ecom')
  const localize = useEcomHref()
  const router = useRouter()
  const { showToast } = useToast()
  const [step, setStep] = useState<'start' | 'emailCode' | 'phoneCode' | 'googleNew'>('start')
  const [value, setValue] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [via, setVia] = useState<SignInLinkView | null>(link?.codes ? link : null)
  const [note, setNote] = useState<string | null>(link && !link.codes ? t('auth.linkUseEmail') : linkEnded ? t('auth.linkEnded') : null)
  const [sent, setSent] = useState<{ to: PhoneTarget; shown: string } | null>(null)
  const [busy, setBusy] = useState(false)
  // The forms are noValidate: these replace the browser's own "fill out this field" bubbles.
  const [errors, setErrors] = useState<{ name?: string; value?: string; otp?: string; terms?: string }>({})
  const [accepted, setAccepted] = useState(false)
  const [fresh, setFresh] = useState<{ email: string; accessToken?: string } | null>(null)
  const termsInput = useRef<HTMLInputElement>(null)
  const { leaving, go } = useLeaveTo()
  const showcase = onboardQuery === 'service=showcase'
  // Codes reach Indian numbers only: a visitor whose clock is elsewhere is shown the email example, and a number of
  // theirs is taken only with India's code in front (ten digits alone would go to whoever has them in India).
  const abroad = useVisitorAbroad()

  const accept = (v: boolean) => {
    setAccepted(v)
    setErrors(e => ({ ...e, terms: undefined }))
  }
  const askTerms = () => {
    setErrors(e => ({ ...e, terms: t('auth.acceptRequired') }))
    termsInput.current?.focus()
  }

  const done = (how: 'email' | 'phone' | 'google') => {
    trackOwnerAuth(mode, how)
    go(afterAuth(mode, onboardQuery, returnTo))
    router.refresh()
  }

  async function post(url: string, body: object): Promise<{ ok: boolean; status: number; data: any }> {
    setBusy(true)
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) }
    } catch {
      return { ok: false, status: 0, data: { error: t('auth.networkError') } }
    } finally {
      setBusy(false)
    }
  }

  async function start(e: React.FormEvent) {
    e.preventDefault()
    const nameError = mode === 'signup' && !name.trim() ? t('auth.enterName') : undefined
    const termsError = mode === 'signup' && !accepted ? t('auth.acceptRequired') : undefined
    if (via) {
      setErrors({ name: nameError, terms: termsError })
      if (!nameError && !termsError) await sendToPhone({ link: via.code }, via.masked)
      return
    }
    const v = value.trim()
    const kind = identify(v)
    const valueError = valueProblem(v, kind)
    setErrors({ name: nameError, value: valueError, terms: termsError })
    if (nameError || valueError || termsError) return
    setNote(null)
    // 0091 is India's code as dialled from abroad; the server reads it as +91.
    if (kind === 'phone') return sendToPhone({ phone: v.replace(/^00/, '+') }, v)
    // The code's email greets a new owner by the name they typed.
    const r = await post('/api/ecom/auth/send-otp', { email: v, name: mode === 'signup' ? name.trim() || undefined : undefined })
    if (!r.ok) return showToast(r.data.error || t('auth.sendOtpFailed'), 'error')
    setEmail(v)
    setStep('emailCode')
  }

  function valueProblem(v: string, kind: ReturnType<typeof identify>): string | undefined {
    if (!v) return t('auth.enterIdentifier')
    if (kind === 'email') return EMAIL_RE.test(v) ? undefined : t('auth.invalidEmail')
    if (kind !== 'phone') return t('auth.invalidIdentifier')
    if (foreignNumber(v)) return t('auth.indiaOnly')
    if (abroad && !indiaCoded(v)) return t('auth.abroadNumber')
    return indianMobile(v) ? undefined : t('auth.invalidMobile')
  }

  async function sendToPhone(to: PhoneTarget, shown: string) {
    const r = await post('/api/ecom/auth/phone/send-otp', to)
    if (r.ok) {
      setSent({ to, shown })
      setStep('phoneCode')
      return
    }
    // A link that ended, or a number no code reaches: the plain field, with the email asked for in plain words.
    if ('link' in to && r.status !== 429) {
      setVia(null)
      setNote(r.status === 410 ? t('auth.linkEnded') : t('auth.linkSendFailed'))
      return
    }
    showToast(r.data.error || t('auth.somethingWrong'), 'error')
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault()
    if (!/^\d{6}$/.test(otp)) return setErrors({ otp: t('auth.enterCode') })
    if (fresh && !accepted) return askTerms()
    setErrors({})
    const r = await post('/api/ecom/auth/verify-otp', { email, otp, name: mode === 'signup' ? name : undefined, acceptTerms: accepted })
    if (!r.ok) return showToast(r.data.error || t('auth.invalidOtp'), 'error')
    if (r.data.needTerms) return setFresh({ email })
    done('email')
  }

  async function createWithGoogle(e: React.FormEvent) {
    e.preventDefault()
    if (!accepted) return askTerms()
    const r = await post('/api/ecom/auth/google', { accessToken: fresh?.accessToken, acceptTerms: true })
    if (r.ok) return done('google')
    showToast(r.data.error || t('auth.googleFailed'), 'error')
    // Google's token has run out: back to its button.
    if (r.status === 401) backToStart()
  }

  const backToStart = (message?: string) => {
    setErrors({})
    setOtp('')
    setSent(null)
    setFresh(null)
    setStep('start')
    if (message) {
      setVia(null)
      setNote(message)
    }
  }

  return (
    <div className="w-full max-w-sm mx-auto md:[--ecom-control-h:2.75rem]">
      {!framed && (
        <>
          <h1 className="font-display font-black text-3xl sm:text-4xl text-foreground text-center sm:text-start">
            <Slash />
            {mode === 'signin' ? t('auth.welcomeBack') : showcase ? t('auth.showcaseTitle') : t('auth.createTitle')}
          </h1>
          <p className="text-sm text-foreground-muted mt-2 text-center sm:text-start">
            {mode === 'signin' ? t('auth.signinSubtitle') : showcase ? t('auth.showcaseSubtitle', { days: SHOWCASE_TRIAL_DAYS }) : t('auth.signupSubtitle')}
          </p>
        </>
      )}

      {step === 'phoneCode' && sent ? (
        <PhoneSteps mode={mode} name={name} to={sent.to} shown={sent.shown} accepted={accepted} onDone={() => done('phone')} onBack={backToStart} />
      ) : step === 'googleNew' && fresh ? (
        <form noValidate onSubmit={createWithGoogle} className="mt-6 space-y-4">
          <NewAccount email={fresh.email} checked={accepted} onChange={accept} error={errors.terms} inputRef={termsInput} />
          <button disabled={busy || leaving} className={PRIMARY}>
            {(busy || leaving) && <Spinner />}
            {busy || leaving ? t('auth.signingYouIn') : t('auth.createAccount')}
          </button>
          <button type="button" onClick={() => backToStart()} className={QUIET}>
            {t('auth.useAnother')}
          </button>
        </form>
      ) : step === 'emailCode' ? (
        <form noValidate onSubmit={verify} className="mt-6 space-y-4">
          <p className="text-sm text-foreground-secondary break-words">
            {t.rich('auth.codeSentTo', { to: email, b: chunks => <span className="font-medium">{chunks}</span> })}
          </p>
          <div>
            <input
              className={CODE_INPUT}
              inputMode="numeric"
              autoComplete="one-time-code"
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
          {fresh && <NewAccount email={fresh.email} checked={accepted} onChange={accept} error={errors.terms} inputRef={termsInput} />}
          <button disabled={busy || leaving} className={PRIMARY}>
            {(busy || leaving) && <Spinner />}
            {busy || leaving ? t('auth.signingYouIn') : mode === 'signup' || fresh ? t('auth.createAccount') : t('auth.signIn')}
          </button>
          <button type="button" onClick={() => backToStart()} className={QUIET}>
            {t('auth.useAnother')}
          </button>
        </form>
      ) : (
        <form noValidate onSubmit={start} className="mt-6 space-y-4">
          {note && (
            <p role="status" className="rounded-xl org-mist px-4 py-3 text-sm text-foreground">
              {note}
            </p>
          )}
          {mode === 'signup' && (
            <div>
              <Label htmlFor="owner-name">{t('auth.yourName')}</Label>
              <input
                id="owner-name"
                className={INPUT}
                autoComplete="name"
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
            <Label htmlFor="owner-id">{t('auth.identifierLabel')}</Label>
            {via ? (
              <input
                id="owner-id"
                className={`${INPUT} tracking-wider`}
                readOnly
                dir="ltr"
                value={via.masked}
                aria-label={t('auth.numberEnding', { last4: via.masked.slice(-4) })}
              />
            ) : (
              <input
                id="owner-id"
                className={INPUT}
                type="text"
                inputMode="email"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                placeholder={abroad ? 'you@business.com' : 'you@business.com · 98765 43210'}
                value={value}
                onChange={e => {
                  setValue(e.target.value)
                  setErrors(v => ({ ...v, value: undefined }))
                }}
                aria-invalid={!!errors.value || undefined}
                aria-describedby={errors.value ? 'owner-id-error' : undefined}
              />
            )}
            <FieldError id="owner-id-error" message={errors.value} />
          </div>
          {mode === 'signup' && <TermsBox checked={accepted} onChange={accept} error={errors.terms} inputRef={termsInput} />}
          <button disabled={busy} className={PRIMARY}>
            {busy && <Spinner />}
            {busy ? t('auth.sending') : via ? t('auth.sendCode') : t('auth.continue')}
          </button>
          {via && (
            <button
              type="button"
              onClick={() => {
                setVia(null)
                setNote(null)
              }}
              className={QUIET}
            >
              {t('auth.useAnother')}
            </button>
          )}
        </form>
      )}

      {step === 'start' && (
        <>
          <div className="my-6 flex items-center gap-3 text-xs text-foreground-muted">
            <span className="flex-1 h-px bg-border-default" /> {t('auth.or')} <span className="flex-1 h-px bg-border-default" />
          </div>
          <GoogleButton
            mode={mode}
            onboardQuery={onboardQuery}
            returnTo={returnTo}
            accepted={accepted}
            onAskTerms={askTerms}
            onNewAccount={(email, accessToken) => {
              setFresh({ email, accessToken })
              setStep('googleNew')
            }}
            onError={m => showToast(m, 'error')}
          />
        </>
      )}

      <p className="mt-6 text-center text-sm text-foreground-muted">
        {mode === 'signup' ? t('auth.haveAccount') : t('auth.newHere')}{' '}
        <a
          href={localize(authHref(mode === 'signup' ? '/signin' : '/signup', onboardQuery, returnTo))}
          className="org-accent-text font-semibold hover:underline inline-flex max-md:min-h-control items-center sm:inline"
        >
          {mode === 'signup' ? t('auth.signIn') : t('auth.getStarted')}
        </a>
      </p>
    </div>
  )
}
