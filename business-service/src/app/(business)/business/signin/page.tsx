'use client'

import { Suspense, useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/contexts/AuthContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { openGoogleOAuthPopup } from '@/lib/client/google-oauth-popup'
import SocialSignInButtons from '@/components/auth/SocialSignInButtons'
import { OAUTH_ERRORS } from '@/lib/auth/social/types'
import { bp, businessReturnPath } from '@/lib/shared/business-path'
import AuthSplitShell, { AUTH_THEMES } from '@/components/auth/AuthSplitShell'
import LanguageSwitcher from '@/components/i18n/LanguageSwitcher'
import { useLeaveTo } from '@/components/auth/useLeaveTo'
import { BusinessAuthSkeleton } from '@/components/visitor/skeletons/auth'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { indianMobileDigits, storedPhone, toE164 } from '@/lib/shared/phone'
import PhoneInput from '@/components/shared/PhoneInput'

// AUTH_POINTS.business, translated.
const POINTS = ['rates', 'rfq', 'support', 'history'] as const

export default function BusinessSignInWrapper() {
  return (
    <Suspense fallback={<BusinessAuthSkeleton kind="signin" />}>
      <BusinessSignInPage />
    </Suspense>
  )
}

function BusinessSignInPage() {
  const t = useTranslations('business.signin')
  const tc = useTranslations('common')
  const router = useRouter()
  const searchParams = useSearchParams()
  const { user, isLoading: authLoading } = useAuth()
  const config = useStoreConfig()
  const tAbroad = useTranslations('business.abroad')
  const tAuth = useTranslations('auth')
  const isIndia = useStoreIsIndia()
  const country = config.region?.country ?? 'IN'
  // India keeps its 10-digit field; elsewhere any number valid in the store's country or with a country code.
  const phoneOk = (raw: string) => (isIndia ? raw.length === 10 : toE164(raw, country) !== null)
  const badPhoneText = () => (isIndia ? t('errors.mobile') : tAbroad('invalidPhone'))
  // Policy pages live on the store's storefront, not the business host.
  const legal = `${config.storefrontOrigin ?? ''}/legal`
  const { leaving, go } = useLeaveTo()
  // Which button started the sign-in, so that one keeps its spinner until the next page opens.
  const via = useRef<'google' | 'form' | null>(null)

  // Where the visitor was headed; checkout and account pages send ?redirect=, middleware ?callbackUrl=.
  const returnTo = businessReturnPath(searchParams.get('callbackUrl') ?? searchParams.get('redirect'))

  const [step, setStep] = useState<'email' | 'otp'>('email')
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)
  // i18n-keys: business.signin.oauth.*
  const [error, setError] = useState(() => {
    const code = searchParams.get('oauth_error')
    return code ? t(`oauth.${Object.prototype.hasOwnProperty.call(OAUTH_ERRORS, code) ? code : 'failed'}`) : ''
  })
  const [policyAccepted, setPolicyAccepted] = useState(false)
  const [requiresPolicy, setRequiresPolicy] = useState(false)
  const otpInputRef = useRef<HTMLInputElement>(null)
  const submittedOtpRef = useRef<string>('')
  const [showPhoneModal, setShowPhoneModal] = useState(false)
  const [phone, setPhone] = useState('')
  const [phoneSaving, setPhoneSaving] = useState(false)
  const [phoneError, setPhoneError] = useState('')
  const [phonePolicyAccepted, setPhonePolicyAccepted] = useState(false)
  const [phoneRequiresPolicy, setPhoneRequiresPolicy] = useState(false)

  // Back from a provider sign-in (?oauth=done): the same phone / policy prompts as the Google flow.
  const oauthDone = searchParams.get('oauth') === 'done'
  const oauthChecked = useRef(false)

  useEffect(() => {
    if (authLoading || !user?.isBusiness) return
    if (user.approvalStatus === 'pending') {
      go(bp('/business/pending'), 'replace')
      return
    }
    if (user.approvalStatus !== 'approved' || showPhoneModal) return
    if (oauthDone && !oauthChecked.current) {
      oauthChecked.current = true
      const needsPolicy = !!user.requiresPolicyAcceptance
      if (!user.phone || needsPolicy) {
        setPhoneRequiresPolicy(needsPolicy)
        setPhonePolicyAccepted(false)
        setShowPhoneModal(true)
        return
      }
    }
    go(returnTo, 'replace')
  }, [user, authLoading, go, returnTo, oauthDone, showPhoneModal])

  const rejectedParam = searchParams.get('rejected')
  const noticeParam = searchParams.get('notice')

  useEffect(() => {
    const emailParam = searchParams.get('email')
    if (emailParam) setEmail(decodeURIComponent(emailParam))
  }, [])

  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = setTimeout(() => setResendCooldown(c => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [resendCooldown])

  // The token rides via sessionStorage, never the URL.
  function goToBusinessGoogleSignup(
    accessToken: string,
    profile: { email: string; firstName: string; lastName: string }
  ) {
    try {
      sessionStorage.setItem('business_google_signup', JSON.stringify({ accessToken, profile }))
    } catch {}
    router.push(`${bp('/business/signup')}?google=1`)
  }

  // Hash fallback: popup blocked → callback redirects back here with access_token in hash.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const hash = window.location.hash.slice(1)
    if (!hash) return
    const params = new URLSearchParams(hash)
    const accessToken = params.get('access_token')
    if (!accessToken) return
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
    setError('')
    via.current = 'google'
    setGoogleLoading(true)
    fetch('/api/business/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ accessToken }),
    })
      .then(async res => {
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || t('errors.google'))
        if (data.newUser) {
          goToBusinessGoogleSignup(accessToken, data.profile)
          return
        }
        if (data.approvalStatus === 'pending') {
          go(bp('/business/pending'))
          return
        }
        go(returnTo, 'hard')
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : t('errors.google')))
      .finally(() => setGoogleLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleSendOTP = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    via.current = 'form'
    setIsLoading(true)
    try {
      const res = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        // By email only: a business account has no verified mobile number to send a code to.
        body: JSON.stringify({ email, isSignup: false, userType: 'business' }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (res.status === 429 && typeof data.retryAfter === 'number') {
          setResendCooldown(data.retryAfter)
          setStep('otp')
          throw new Error(data.error || t('errors.waitOtp'))
        }
        if (data.userNotFound) {
          router.push(`${bp('/business/signup')}?email=${encodeURIComponent(email)}`)
          return
        }
        throw new Error(data.error || t('errors.sendOtp'))
      }
      setStep('otp')
      setRequiresPolicy(!!data.requiresPolicyAcceptance)
      setPolicyAccepted(false)
      setResendCooldown(typeof data.nextCooldown === 'number' ? data.nextCooldown : 30)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setIsLoading(false)
    }
  }

  const submitLogin = async (otpValue: string) => {
    if (submittedOtpRef.current === otpValue) return
    if (requiresPolicy && !policyAccepted) return
    submittedOtpRef.current = otpValue
    setError('')
    via.current = 'form'
    setIsLoading(true)
    try {
      const res = await fetch('/api/business/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, otp: otpValue, policiesAccepted: requiresPolicy ? policyAccepted : undefined }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (data.notBusinessAccount) {
          router.push(`${bp('/business/signup')}?email=${encodeURIComponent(email)}`)
          return
        }
        throw new Error(data.error || t('errors.login'))
      }

      if (data.approvalStatus === 'pending') {
        go(bp('/business/pending'))
        return
      }
      if (data.approvalStatus === 'rejected') {
        setError(t('errors.notApproved'))
        setOtp('')
        submittedOtpRef.current = ''
        return
      }
      // Redirect to business portal
      go(returnTo, 'hard')
    } catch (err: any) {
      setError(err.message)
      setOtp('')
      submittedOtpRef.current = ''
      setTimeout(() => otpInputRef.current?.focus(), 0)
    } finally {
      setIsLoading(false)
    }
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (otp.length === 6) await submitLogin(otp)
  }

  useEffect(() => {
    if (step !== 'otp' || otp.length !== 6 || isLoading) return
    if (requiresPolicy && !policyAccepted) return
    submitLogin(otp)
  }, [otp, step, isLoading, requiresPolicy, policyAccepted])

  const handleResendOTP = async () => {
    setError('')
    setOtp('')
    submittedOtpRef.current = ''
    via.current = 'form'
    setIsLoading(true)
    try {
      const res = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, isSignup: false, userType: 'business' }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (res.status === 429 && typeof data.retryAfter === 'number') setResendCooldown(data.retryAfter)
        throw new Error(data.error || t('errors.resendOtp'))
      }
      setResendCooldown(typeof data.nextCooldown === 'number' ? data.nextCooldown : 60)
      setTimeout(() => otpInputRef.current?.focus(), 0)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setIsLoading(false)
    }
  }

  async function handleGoogleSignIn() {
    setError('')
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
    if (!clientId) {
      setError(t('errors.googleNotConfigured'))
      return
    }
    via.current = 'google'
    setGoogleLoading(true)
    const result = await openGoogleOAuthPopup({ clientId, returnTo: bp('/business/signin') })
    if (!result.accessToken) {
      if (result.error && result.error !== 'popup_closed') setError(result.error)
      setGoogleLoading(false)
      return
    }
    try {
      const res = await fetch('/api/business/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ accessToken: result.accessToken }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('errors.google'))

      if (data.newUser) {
        goToBusinessGoogleSignup(result.accessToken, data.profile)
        return
      }
      if (data.approvalStatus === 'pending') {
        go(bp('/business/pending'))
        return
      }
      // Fetch business profile to know if policy acceptance is needed
      let needsPolicy = false
      try {
        const meRes = await fetch('/api/business/me', {
          credentials: 'include',
          headers: { 'X-Auth-Portal': 'business' },
        })
        if (meRes.ok) {
          const meData = await meRes.json()
          needsPolicy = !!meData?.user?.requiresPolicyAcceptance
        }
      } catch {}
      const needsPhone = !data.phone
      if (needsPhone || needsPolicy) {
        setPhoneRequiresPolicy(needsPolicy)
        setPhonePolicyAccepted(false)
        setShowPhoneModal(true)
        return
      }
      go(returnTo, 'hard')
    } catch (err: any) {
      setError(err.message)
    } finally {
      setGoogleLoading(false)
    }
  }

  const handleSavePhone = async (e: React.FormEvent) => {
    e.preventDefault()
    setPhoneError('')
    if (!phone || !phoneOk(phone)) {
      setPhoneError(badPhoneText())
      return
    }
    if (phoneRequiresPolicy && !phonePolicyAccepted) {
      setPhoneError(t('errors.acceptPolicies'))
      return
    }
    setPhoneSaving(true)
    try {
      const res = await fetch('/api/user/update', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Auth-Portal': 'business' },
        credentials: 'include',
        body: JSON.stringify({ phone: isIndia ? phone : storedPhone(phone, country) }),
      })
      if (!res.ok) {
        const d = await res.json()
        throw new Error(d.error || t('errors.savePhone'))
      }
      if (phoneRequiresPolicy && phonePolicyAccepted) {
        await fetch('/api/user/accept-policies', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Auth-Portal': 'business' },
          credentials: 'include',
          body: JSON.stringify({}),
        }).catch(() => {})
      }
      go(returnTo, 'hard')
    } catch (err: any) {
      setPhoneError(err.message)
    } finally {
      setPhoneSaving(false)
    }
  }

  const googleBusy = googleLoading || (leaving && via.current === 'google')
  const formBusy = isLoading || (leaving && via.current === 'form')

  const agreement = t.rich('agree', {
    privacy: chunks => (
      <a href={`${legal}/privacy-policy`} target="_blank" rel="noopener" className="text-accent-500 hover:underline font-medium">
        {chunks}
      </a>
    ),
    terms: chunks => (
      <a href={`${legal}/terms-and-conditions`} target="_blank" rel="noopener" className="text-accent-500 hover:underline font-medium">
        {chunks}
      </a>
    ),
  })

  return (
    <>
      <AuthSplitShell
        brandName={config.identity.name}
        logoUrl={config.identity.logoUrl}
        headline={t('shell.headline')}
        sub={t('shell.sub')}
        points={POINTS.map(point => (!isIndia && point === 'history' ? tAbroad('signin.history') : t(`points.${point}`)))}
        footnote={t('shell.footnote')}
        theme={AUTH_THEMES.business}
        corner={
          <>
          <span className="hidden sm:inline-flex items-center text-sm text-foreground-secondary bg-surface/90 backdrop-blur px-3 py-2 rounded-lg border border-border-default">
            {t('corner.prompt')}
          </span>
          <Link
            href={bp('/business/signup')}
            className="ui-btn inline-flex items-center px-4 py-2 max-md:min-h-control rounded-lg bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold transition-colors shadow-sm"
          >
            {t('corner.action')}
          </Link>
          </>
        }
      >
            <div className="mb-8">
              <Link
                href="/"
                className="text-sm text-foreground-muted hover:text-foreground mb-4 -ms-1 px-1 min-h-11 inline-flex items-center gap-1"
              >
                {t('backToStore')}
              </Link>
              <h1 className="ui-heading text-3xl font-bold text-foreground">{t('title')}</h1>
              <p className="text-sm text-foreground-secondary mt-2">
                {t('intro', { store: config.identity.name })}
              </p>
            </div>

            {rejectedParam && (
              <div className="mb-5 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-4 py-3 rounded-lg text-sm">
                {t('errors.notApproved')}
              </div>
            )}

            {noticeParam === 'already_registered' && (
              <div className="mb-5 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 px-4 py-3 rounded-lg text-sm">
                {t('alreadyRegistered')}
              </div>
            )}

            {error && (
              <div className="mb-5 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-4 py-3 rounded-lg text-sm">
                {error}
              </div>
            )}

            <SocialSignInButtons
              portal="business"
              redirect={returnTo !== bp('/business') ? returnTo : undefined}
              onGooglePlatform={handleGoogleSignIn}
              googleBusy={googleBusy}
              className="mb-5"
            >
              <div className="relative mb-5">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-border-default" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="px-3 bg-surface text-foreground-muted">{t('orEmail')}</span>
                </div>
              </div>
            </SocialSignInButtons>

            {step === 'email' && (
              <form onSubmit={handleSendOTP} className="space-y-5">
                <div>
                  <label className="block text-sm font-medium text-foreground-secondary mb-1.5">{t('email.label')}</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    className="ui-input w-full px-4 py-3 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                    // i18n-ignore: example address
                    placeholder="you@company.com"
                  />
                </div>

                <button
                  type="submit"
                  disabled={formBusy}
                  className="ui-btn w-full bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold transition-colors disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center"
                >
                  {formBusy ? (
                    <>
                      <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full me-2" />
                      {t('email.sending')}
                    </>
                  ) : (
                    tc('actions.continue')
                  )}
                </button>
              </form>
            )}

            {step === 'otp' && (
              <form onSubmit={handleLogin} className="space-y-5">
                <div className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
                  <p className="text-sm text-blue-800 dark:text-blue-300">
                    {t.rich('otp.sentEmail', { email, b: chunks => <strong>{chunks}</strong> })}
                  </p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-foreground-secondary mb-1.5">
                    {t('otp.code')}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={otp}
                    ref={otpInputRef}
                    onChange={e => setOtp(e.target.value.replace(/\D/g, ''))}
                    className={`ui-input w-full px-4 py-3 max-md:h-control border rounded-lg bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-accent-500 text-center text-2xl tracking-widest ${
                      otp.length === 6
                        ? 'border-green-500 ring-2 ring-green-200 dark:ring-green-900/40'
                        : 'border-border-secondary'
                    }`}
                    placeholder="000000"
                    autoFocus
                    inputMode="numeric"
                    autoComplete="one-time-code"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-4 text-sm">
                  <button
                    type="button"
                    onClick={handleResendOTP}
                    disabled={formBusy || resendCooldown > 0}
                    className="min-h-11 text-accent-600 dark:text-accent-400 hover:text-accent-700 font-medium disabled:opacity-50"
                  >
                    {resendCooldown > 0 ? t('otp.resendIn', { seconds: resendCooldown }) : t('otp.resend')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStep('email')
                      setOtp('')
                      submittedOtpRef.current = ''
                    }}
                    className="min-h-11 text-foreground-secondary hover:text-foreground"
                  >
                    {t('otp.changeEmail')}
                  </button>
                </div>
                {requiresPolicy && (
                  <label className="flex items-start gap-2 text-sm text-foreground-secondary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={policyAccepted}
                      onChange={e => setPolicyAccepted(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-accent-500 cursor-pointer"
                    />
                    <span>{agreement}</span>
                  </label>
                )}
                <button
                  type="submit"
                  disabled={otp.length !== 6 || formBusy || (requiresPolicy && !policyAccepted)}
                  className="ui-btn w-full bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold transition-colors disabled:opacity-60 flex items-center justify-center"
                >
                  {formBusy ? (
                    <>
                      <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full me-2" />
                      {t('otp.signingIn')}
                    </>
                  ) : (
                    t('otp.submit')
                  )}
                </button>
              </form>
            )}

            <p className="mt-6 text-sm text-center text-foreground-secondary">
              {t.rich('footer', {
                link: chunks => (
                  <Link
                    href={bp('/business/signup')}
                    className="text-accent-600 dark:text-accent-400 hover:text-accent-700 font-medium"
                  >
                    {chunks}
                  </Link>
                ),
              })}
            </p>
            <LanguageSwitcher showLabel className="mt-4 flex justify-center" />
      </AuthSplitShell>

      {showPhoneModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
          <div role="dialog" aria-modal="true" aria-labelledby="phone-modal-b-title" className="ui-raised bg-surface rounded-xl shadow-xl w-full max-w-sm max-h-[90dvh] overflow-y-auto p-5 sm:p-6">
            <h2 id="phone-modal-b-title" className="ui-heading text-lg font-semibold text-foreground mb-1">
              {phoneRequiresPolicy ? t('phoneModal.titlePolicies') : t('phoneModal.title')}
            </h2>
            <p className="text-sm text-foreground-secondary mb-5">
              {phoneRequiresPolicy ? t('phoneModal.bodyPolicies') : t('phoneModal.body')}
            </p>
            {phoneError && <p className="mb-3 text-sm text-red-600 dark:text-red-400">{phoneError}</p>}
            <form onSubmit={handleSavePhone} className="space-y-4">
              <div>
                <label htmlFor="phone-modal-b" className="block text-sm font-medium text-foreground-secondary mb-2">
                  {t('mobile.label')}
                </label>
                {isIndia ? (
                <div className="flex items-center border border-border-secondary rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-accent-500 focus-within:border-accent-500">
                    <span className="px-3 py-3 bg-surface-secondary text-foreground-secondary text-sm border-e border-border-secondary">
                      +91
                    </span>
                  <input
                    id="phone-modal-b"
                    type="tel"
                    inputMode="numeric"
                    value={phone}
                    onChange={e => setPhone(indianMobileDigits(e.target.value))}
                    placeholder={t('mobile.placeholder')}
                    autoFocus
                    className="flex-1 px-3 py-3 bg-transparent text-foreground placeholder:text-foreground-muted focus:outline-none text-sm"
                  />
                </div>
                ) : (
                  <PhoneInput id="phone-modal-b" value={phone} onChange={setPhone} defaultCountry={country} autoFocus showExample countryLabel={tAuth('phone.countryCode')} />
                )}
                {phone.length > 0 && !phoneOk(phone) && (
                  <p className="mt-1 text-xs text-red-500">{badPhoneText()}</p>
                )}
              </div>
              {phoneRequiresPolicy && (
                <label className="flex items-start gap-2 text-sm text-foreground-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={phonePolicyAccepted}
                    onChange={e => setPhonePolicyAccepted(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-accent-500 cursor-pointer"
                  />
                  <span>{agreement}</span>
                </label>
              )}
              <button
                type="submit"
                disabled={phoneSaving || !phoneOk(phone) || (phoneRequiresPolicy && !phonePolicyAccepted)}
                className="ui-btn w-full bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 max-md:min-h-control max-md:py-2 rounded-lg font-semibold transition-colors disabled:opacity-60 flex items-center justify-center text-sm"
              >
                {phoneSaving ? (
                  <>
                    <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full me-2" />
                    {t('phoneModal.saving')}
                  </>
                ) : (
                  tc('actions.continue')
                )}
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
