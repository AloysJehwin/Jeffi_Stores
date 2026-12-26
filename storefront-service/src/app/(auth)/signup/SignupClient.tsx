'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { splitLocalePrefix } from '@jeffi/i18n'
import LocaleLink from '@/components/i18n/LocaleLink'
import LanguageSwitcher from '@/components/i18n/LanguageSwitcher'
import { useLocalizedHref } from '@/components/i18n/LocaleRouting'
import { useAuth } from '@/contexts/AuthContext'
import { useCart } from '@/contexts/CartContext'
import { useToast } from '@/contexts/ToastContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { Suspense } from 'react'
import { openGoogleOAuthPopup } from '@/lib/client/google-oauth-popup'
import { sameSitePath } from '@/lib/shared/same-site-path'
import SocialSignInButtons from '@/components/auth/SocialSignInButtons'
import OAuthEmailField from '@/components/auth/OAuthEmailField'
import { SOCIAL_LABEL, isSocialProvider } from '@/lib/auth/social/types'
import { useSignInErrorText } from '@/components/auth/useSignInErrorText'
import PhoneVerifyModal from '@/components/visitor/PhoneVerifyModal'
import { useLeaveTo } from '@/components/auth/useLeaveTo'
import DatePicker from '@/components/ui/DatePicker'
import { isValidDob } from '@/lib/shared/format'
import { birthDateOptional } from '@/lib/auth/signup-dob'
import { StoreAuthSkeleton } from '@/components/visitor/skeletons/auth'
import { countryCodeFor } from '@/lib/shared/address-formats'
import { indianMobileDigits, toE164 } from '@/lib/shared/phone'
import PhoneInput from '@/components/shared/PhoneInput'
import { isIndiaStore } from '@/lib/region/country-policy'
import { INDIA_REGION } from '@/lib/region/store-region'

export default function SignupClient({ embedded = false, bare = false }: { embedded?: boolean; bare?: boolean }) {
  return (
    <Suspense fallback={<StoreAuthSkeleton kind="signup" />}>
      <SignupPage embedded={embedded} bare={bare} />
    </Suspense>
  )
}

/** `embedded`: inside a Site Builder page (beside a picture), so it does not fill the screen itself. `bare`: inside an
 *  AI design, whose own section carries the page's heading, so the card drops its "Create Account". */
function SignupPage({ embedded = false, bare = false }: { embedded?: boolean; bare?: boolean }) {
  const t = useTranslations('auth')
  const errorText = useSignInErrorText()
  const localize = useLocalizedHref()
  const router = useRouter()
  const searchParams = useSearchParams()
  const fromLogin = searchParams.get('from') === 'login'
  const prefillEmail = searchParams.get('email') || ''
  const isGoogleMode = searchParams.get('google') === '1'
  const rawRedirectTo = sameSitePath(searchParams.get('redirect')) ?? '/'

  // Set when the visitor arrived through a friend's referral link (/r/<code>).
  const [invitedBy, setInvitedBy] = useState<string | null>(null)
  useEffect(() => {
    fetch('/api/referrals/lookup')
      .then(r => r.json())
      .then(d => setInvitedBy(typeof d.firstName === 'string' && d.firstName ? d.firstName : null))
      .catch(() => {})
  }, [])

  // An Indian store keeps its 10-digit field; any other picks the number's country (PhoneInput). Both send E.164.
  const storeCountry = countryCodeFor(useStoreConfig().region?.country) ?? INDIA_REGION.country
  const abroad = !isIndiaStore({ country: storeCountry })
  // A return URL may already carry a language prefix.
  const redirectTo = ['/login', '/signup'].some(p => splitLocalePrefix(rawRedirectTo).pathname.startsWith(p)) ? '/' : rawRedirectTo

  const { signup, googleLoginWithAccessToken, googleSignupComplete, logout, refreshUser } = useAuth()
  const { refreshCart } = useCart()
  const { showToast } = useToast()
  const config = useStoreConfig()
  const { leaving, go } = useLeaveTo()
  // Which button started the sign-in, so that one keeps its spinner until the next page opens.
  const via = useRef<'google' | 'form' | null>(null)

  const [step, setStep] = useState<'details' | 'otp'>('details')
  const [email, setEmail] = useState(prefillEmail)
  const [otp, setOtp] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [phone, setPhone] = useState('')
  const [dob, setDob] = useState('')
  const dobOptional = birthDateOptional(storeCountry)
  const dobOk = dob ? isValidDob(dob) : dobOptional
  const [isLoading, setIsLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [error, setError] = useState(errorText.oauth(searchParams.get('oauth_error')))
  const [policyAccepted, setPolicyAccepted] = useState(false)
  const [phoneRequiresPolicy, setPhoneRequiresPolicy] = useState(false)
  const [phoneRequiresDob, setPhoneRequiresDob] = useState(false)
  const [showPhoneVerify, setShowPhoneVerify] = useState(false)
  const otpInputRef = useRef<HTMLInputElement>(null)
  const submittedOtpRef = useRef<string>('')
  const phoneE164 = toE164(phone, storeCountry)
  const phoneOk = abroad ? phoneE164 !== null : phone.length === 10
  const invalidPhone = abroad ? t('phone.invalidPhoneIntl') : t('phone.invalidPhone')

  const [googleMode, setGoogleMode] = useState(isGoogleMode)
  const [googleAccessToken, setGoogleAccessToken] = useState('')
  const googleHydratedRef = useRef(false)

  // Back from a provider sign-in with no account yet (?oauth=<provider>): the same details form
  // finishes the sign-up. needsEmail = the provider shared no verified address.
  const oauthParam = searchParams.get('oauth')
  const [oauthPending, setOauthPending] = useState<{ label: string; needsEmail: boolean } | null>(null)
  const [oauthEmailVerified, setOauthEmailVerified] = useState(false)
  const oauthHydratedRef = useRef(false)

  useEffect(() => {
    if (!isSocialProvider(oauthParam) || oauthHydratedRef.current) return
    oauthHydratedRef.current = true
    fetch('/api/auth/oauth/pending', { credentials: 'include' })
      .then(r => r.json())
      .then(d => {
        const pending = d?.pending
        const provider: unknown = pending?.provider
        if (!pending || pending.portal !== 'store' || !isSocialProvider(provider)) {
          setError(t('signup.sessionExpired'))
          return
        }
        setEmail(pending.profile?.email || '')
        setFirstName(pending.profile?.firstName || '')
        setLastName(pending.profile?.lastName || '')
        setOauthPending({ label: SOCIAL_LABEL[provider], needsEmail: !!pending.needsEmail })
        setGoogleMode(true)
      })
      .catch(() => setError(t('signup.sessionExpired')))
  }, [oauthParam])

  useEffect(() => {
    if (!isGoogleMode || googleHydratedRef.current) return
    googleHydratedRef.current = true
    // Not removed here: Strict Mode runs this effect twice in dev. Cleared once the account is created.
    try {
      const raw = sessionStorage.getItem('google_signup')
      if (!raw) {
        setError(t('signup.googleSessionExpired'))
        setGoogleMode(false)
        return
      }
      const { accessToken, profile } = JSON.parse(raw)
      setGoogleAccessToken(accessToken)
      setEmail(profile.email || '')
      setFirstName(profile.firstName || '')
      setLastName(profile.lastName || '')
      setGoogleMode(true)
    } catch {
      setError(t('signup.googleSessionExpired'))
      setGoogleMode(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = setTimeout(() => setResendCooldown(c => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [resendCooldown])

  async function handleGoogleResult(accessToken: string) {
    const result = await googleLoginWithAccessToken(accessToken)
    if (result.newUser) {
      setGoogleAccessToken(accessToken)
      setEmail(result.profile.email || '')
      setFirstName(result.profile.firstName || '')
      setLastName(result.profile.lastName || '')
      setGoogleMode(true)
      setStep('details')
      return
    }
    await refreshCart()
    const loggedInUser = result.user
    const needsPhone = !loggedInUser?.phone || !loggedInUser?.phoneVerified
    const needsPolicy = !!loggedInUser?.requiresPolicyAcceptance
    const needsDob = !loggedInUser?.dateOfBirth && !dobOptional
    if (needsPhone || needsPolicy || needsDob) {
      setPhoneRequiresPolicy(needsPolicy)
      setPhoneRequiresDob(needsDob)
      setPolicyAccepted(false)
      setShowPhoneVerify(true)
    } else {
      go(redirectTo)
    }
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
    handleGoogleResult(accessToken)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : t('social.googleFailed')))
      .finally(() => setGoogleLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function handleGoogleButtonClick() {
    setError('')
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
    if (!clientId) {
      setError(t('social.googleNotConfigured'))
      return
    }
    via.current = 'google'
    setGoogleLoading(true)
    const result = await openGoogleOAuthPopup({ clientId, returnTo: localize('/signup') })
    if (!result.accessToken) {
      if (result.error && result.error !== 'popup_closed') {
        setError(errorText.popup(result.error))
      }
      setGoogleLoading(false)
      return
    }
    try {
      await handleGoogleResult(result.accessToken)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('signup.errorGeneric'))
    } finally {
      setGoogleLoading(false)
    }
  }

  const handleGoogleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!firstName.trim()) {
      setError(t('signup.firstNameRequired'))
      return
    }
    if (!phoneOk || !phoneE164) {
      setError(invalidPhone)
      return
    }
    if (!dobOk) {
      setError(t('phone.invalidDob'))
      return
    }
    if (!policyAccepted) {
      setError(t('phone.acceptRequired'))
      return
    }
    if (oauthPending?.needsEmail && !oauthEmailVerified) {
      setError(t('signup.verifyEmailFirst'))
      return
    }
    via.current = 'form'
    setIsLoading(true)
    try {
      if (oauthPending) {
        const res = await fetch('/api/auth/oauth/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            firstName,
            lastName: lastName || undefined,
            phone: phoneE164,
            dateOfBirth: dob,
            ...(oauthPending.needsEmail ? { email: email.trim() } : {}),
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || t('signup.createFailed'))
        await refreshUser()
      } else {
        await googleSignupComplete({
          accessToken: googleAccessToken,
          firstName,
          lastName: lastName || undefined,
          phone: phoneE164,
          dateOfBirth: dob,
        })
      }
      try {
        sessionStorage.removeItem('google_signup')
      } catch {}
      await refreshCart()
      setPhoneRequiresPolicy(false)
      setPhoneRequiresDob(false)
      setShowPhoneVerify(true)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('signup.errorGeneric'))
    } finally {
      setIsLoading(false)
    }
  }

  // Step 1: collect all details then send OTP
  const handleSendOTP = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!firstName.trim()) {
      setError(t('signup.firstNameRequired'))
      return
    }
    if (phone.length > 0 && !phoneOk) {
      setError(invalidPhone)
      return
    }
    if (!dobOk) {
      setError(t('phone.invalidDob'))
      return
    }
    via.current = 'form'
    setIsLoading(true)
    try {
      const response = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, isSignup: true }),
      })
      const data = await response.json()
      if (!response.ok) {
        if (response.status === 429 && typeof data.retryAfter === 'number') {
          setResendCooldown(data.retryAfter)
          setStep('otp')
          throw new Error(data.error || t('login.waitOtp'))
        }
        throw new Error(data.error || t('phone.sendFailed'))
      }
      setStep('otp')
      setResendCooldown(typeof data.nextCooldown === 'number' ? data.nextCooldown : 30)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('signup.errorGeneric'))
    } finally {
      setIsLoading(false)
    }
  }

  // Step 2: verify OTP then create account
  const submitVerifyAndSignup = async (otpValue: string) => {
    if (submittedOtpRef.current === otpValue) return
    if (!policyAccepted) return
    submittedOtpRef.current = otpValue
    setError('')
    via.current = 'form'
    setIsLoading(true)
    try {
      const verifyResponse = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, otp: otpValue }),
      })
      const verifyData = await verifyResponse.json()
      if (!verifyResponse.ok) throw new Error(verifyData.error || t('signup.invalidOtp'))

      // OTP verified — create account
      await signup({
        email,
        otp: otpValue,
        firstName,
        lastName: lastName || undefined,
        phone: (phoneOk && phoneE164) || undefined,
        dateOfBirth: dob,
      })
      await refreshCart()
      go(redirectTo)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('signup.errorGeneric'))
      setOtp('')
      submittedOtpRef.current = ''
      setTimeout(() => otpInputRef.current?.focus(), 0)
    } finally {
      setIsLoading(false)
    }
  }

  const handleVerifyOTP = async (e: React.FormEvent) => {
    e.preventDefault()
    if (otp.length === 6) await submitVerifyAndSignup(otp)
  }

  useEffect(() => {
    if (step !== 'otp') return
    if (otp.length !== 6) return
    if (isLoading) return
    if (!policyAccepted) return
    submitVerifyAndSignup(otp)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otp, step, isLoading, policyAccepted])

  const handleResendOTP = async () => {
    setError('')
    setOtp('')
    submittedOtpRef.current = ''
    via.current = 'form'
    setIsLoading(true)
    try {
      const response = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, isSignup: true }),
      })
      const data = await response.json()
      if (!response.ok) {
        if (response.status === 429 && typeof data.retryAfter === 'number') {
          setResendCooldown(data.retryAfter)
        }
        throw new Error(data.error || t('login.resendFailed'))
      }
      setResendCooldown(typeof data.nextCooldown === 'number' ? data.nextCooldown : 60)
      showToast(t('signup.otpSent'), 'success')
      setTimeout(() => otpInputRef.current?.focus(), 0)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('signup.errorGeneric'))
    } finally {
      setIsLoading(false)
    }
  }

  const googleBusy = googleLoading || (leaving && via.current === 'google')
  const formBusy = isLoading || (leaving && via.current === 'form')

  return (
    <div className={embedded ? `flex items-center justify-center sm:bg-surface sm:py-8 sm:px-6 ${bare ? '' : 'bg-surface py-8 px-4'}` : 'min-h-screen bg-surface flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8'}>
      <div className="max-w-md w-full">
        <div className="ui-card bg-surface-elevated rounded-lg shadow-lg p-4 sm:p-6 lg:p-8">
          {!bare && (
            <div className="text-center mb-8">
              <h2 className="ui-heading text-3xl font-bold text-foreground">{t('signup.title')}</h2>
              <p className="mt-2 text-sm text-foreground-secondary">{t('signup.subtitle', { name: config.identity.name })}</p>
            </div>
          )}

          {invitedBy && (
            <div className="mb-6 rounded-lg border border-accent-200 dark:border-accent-800 bg-accent-50 dark:bg-accent-950/20 p-3 text-center text-sm text-accent-700 dark:text-accent-300">
              {t('signup.invitedBy', { inviter: invitedBy, name: config.identity.name })}
            </div>
          )}

          {googleMode && step === 'details' && (
            <div className="mb-6 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
              <p className="text-sm text-blue-800 dark:text-blue-300 [overflow-wrap:anywhere]">
                {oauthPending?.needsEmail
                  ? t('signup.noVerifiedEmail', { provider: oauthPending.label })
                  : t.rich('signup.noAccountSocial', { email, b: chunks => <strong>{chunks}</strong> })}
              </p>
            </div>
          )}

          {fromLogin && !googleMode && step === 'details' && (
            <div className="mb-6 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
              <p className="text-sm text-blue-800 dark:text-blue-300 [overflow-wrap:anywhere]">
                {t.rich('signup.noAccountFromLogin', { email: prefillEmail, b: chunks => <strong>{chunks}</strong> })}
              </p>
            </div>
          )}

          {error && (
            <div role="alert" className="mb-6 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-4 py-3 rounded-lg">
              {error}
            </div>
          )}

          {/* Sign-in providers, on the details step only */}
          {step === 'details' && !googleMode && (
            <SocialSignInButtons
              portal="store"
              redirect={redirectTo !== '/' ? redirectTo : undefined}
              verb="Sign up with"
              busyLabel={t('social.signingUp')}
              onGooglePlatform={handleGoogleButtonClick}
              googleBusy={googleBusy}
            >
              <div className="relative mb-6">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-border-default" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="px-3 bg-surface-elevated text-foreground-muted">{t('signup.divider')}</span>
                </div>
              </div>
            </SocialSignInButtons>
          )}

          {/* Step 1: collect all details */}
          {step === 'details' && !googleMode && (
            <form onSubmit={handleSendOTP} className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="firstName" className="block text-sm font-medium text-foreground-secondary mb-2">
                    {t('signup.firstName')}
                  </label>
                  <input
                    id="firstName"
                    type="text"
                    autoComplete="given-name"
                    required
                    value={firstName}
                    onChange={e => setFirstName(e.target.value)}
                    className="ui-input w-full px-4 py-3 max-md:h-control max-md:py-0 border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                    placeholder={t('signup.firstNameExample')}
                    autoFocus
                  />
                </div>
                <div>
                  <label htmlFor="lastName" className="block text-sm font-medium text-foreground-secondary mb-2">
                    {t('signup.lastName')}
                  </label>
                  <input
                    id="lastName"
                    type="text"
                    autoComplete="family-name"
                    value={lastName}
                    onChange={e => setLastName(e.target.value)}
                    className="ui-input w-full px-4 py-3 max-md:h-control max-md:py-0 border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                    placeholder={t('signup.lastNameExample')}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="email" className="block text-sm font-medium text-foreground-secondary mb-2">
                  {t('oauthEmail.label')}
                </label>
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  className="ui-input w-full px-4 py-3 max-md:h-control max-md:py-0 border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                  // i18n-ignore: an example address
                  placeholder="your@email.com"
                />
              </div>

              <div>
                <label htmlFor="phone" className="block text-sm font-medium text-foreground-secondary mb-2">
                  {t('phone.mobileLabel')}
                </label>
                {abroad ? (
                  <PhoneInput id="phone" value={phone} onChange={setPhone} defaultCountry={storeCountry} required showExample countryLabel={t('phone.countryCode')} />
                ) : (
                <div className="flex">
                  <span className="ui-addon inline-flex items-center px-4 py-3 max-md:py-0 border border-e-0 border-border-secondary rounded-s-lg bg-surface-secondary text-foreground-secondary text-sm font-medium">
                    +91
                  </span>
                  <input
                    id="phone"
                    type="tel"
                    autoComplete="tel-national"
                    inputMode="numeric"
                    value={phone}
                    required
                    onChange={e => setPhone(indianMobileDigits(e.target.value))}
                    className="ui-input w-full px-4 py-3 max-md:h-control max-md:py-0 border border-border-secondary rounded-e-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                    placeholder="00000 00000"
                  />
                </div>
                )}
                {phone.length > 0 && !phoneOk && (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">{invalidPhone}</p>
                )}
              </div>

              <div>
                <label htmlFor="dob" className="block text-sm font-medium text-foreground-secondary mb-2">
                  {t(dobOptional ? 'phone.dobOptional' : 'phone.dobLabel')}
                </label>
                <DatePicker
                  value={dob}
                  onChange={setDob}
                  max={new Date().toISOString().slice(0, 10)}
                  // i18n-ignore: a date format
                  placeholder="dd/mm/yyyy"
                  className="w-full"
                  triggerClassName="ui-input min-h-12 px-4 py-3 max-md:min-h-control max-md:py-2.5 border border-border-secondary rounded-lg bg-surface focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                />
                {dob.length > 0 && !isValidDob(dob) && (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">{t('phone.invalidDob')}</p>
                )}
              </div>

              <button
                type="submit"
                disabled={formBusy}
                className="ui-btn w-full bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 max-md:min-h-control max-md:py-1.5 max-md:leading-tight rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
              >
                {formBusy ? (
                  <>
                    <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full me-2" />
                    {t('login.sendingOtp')}
                  </>
                ) : (
                  t('signup.sendCode')
                )}
              </button>
            </form>
          )}

          {step === 'details' && googleMode && (
            <form onSubmit={handleGoogleSubmit} className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="g-firstName" className="block text-sm font-medium text-foreground-secondary mb-2">
                    {t('signup.firstName')}
                  </label>
                  <input
                    id="g-firstName"
                    type="text"
                    autoComplete="given-name"
                    required
                    value={firstName}
                    onChange={e => setFirstName(e.target.value)}
                    className="ui-input w-full px-4 py-3 max-md:h-control max-md:py-0 border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                    placeholder={t('signup.firstNameExample')}
                  />
                </div>
                <div>
                  <label htmlFor="g-lastName" className="block text-sm font-medium text-foreground-secondary mb-2">
                    {t('signup.lastName')}
                  </label>
                  <input
                    id="g-lastName"
                    type="text"
                    autoComplete="family-name"
                    value={lastName}
                    onChange={e => setLastName(e.target.value)}
                    className="ui-input w-full px-4 py-3 max-md:h-control max-md:py-0 border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                    placeholder={t('signup.lastNameExample')}
                  />
                </div>
              </div>

              {oauthPending?.needsEmail ? (
                <OAuthEmailField
                  email={email}
                  onEmail={setEmail}
                  verified={oauthEmailVerified}
                  onVerified={setOauthEmailVerified}
                />
              ) : (
                <div>
                  <label htmlFor="g-email" className="block text-sm font-medium text-foreground-secondary mb-2">
                    {t('signup.emailReadonly')}
                  </label>
                  <input
                    id="g-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    readOnly
                    disabled
                    className="ui-input w-full px-4 py-3 max-md:h-control max-md:py-0 border border-border-secondary rounded-lg bg-surface-secondary text-foreground-muted cursor-not-allowed"
                  />
                </div>
              )}

              <div>
                <label htmlFor="g-phone" className="block text-sm font-medium text-foreground-secondary mb-2">
                  {t('phone.mobileLabel')}
                </label>
                {abroad ? (
                  <PhoneInput id="g-phone" value={phone} onChange={setPhone} defaultCountry={storeCountry} required showExample countryLabel={t('phone.countryCode')} />
                ) : (
                <div className="flex">
                  <span className="ui-addon inline-flex items-center px-4 py-3 max-md:py-0 border border-e-0 border-border-secondary rounded-s-lg bg-surface-secondary text-foreground-secondary text-sm font-medium">
                    +91
                  </span>
                  <input
                    id="g-phone"
                    type="tel"
                    autoComplete="tel-national"
                    inputMode="numeric"
                    value={phone}
                    required
                    onChange={e => setPhone(indianMobileDigits(e.target.value))}
                    className="ui-input w-full px-4 py-3 max-md:h-control max-md:py-0 border border-border-secondary rounded-e-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                    placeholder="00000 00000"
                  />
                </div>
                )}
                {phone.length > 0 && !phoneOk && (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">{invalidPhone}</p>
                )}
              </div>

              <div>
                <label htmlFor="g-dob" className="block text-sm font-medium text-foreground-secondary mb-2">
                  {t(dobOptional ? 'phone.dobOptional' : 'phone.dobLabel')}
                </label>
                <DatePicker
                  value={dob}
                  onChange={setDob}
                  max={new Date().toISOString().slice(0, 10)}
                  // i18n-ignore: a date format
                  placeholder="dd/mm/yyyy"
                  className="w-full"
                  triggerClassName="ui-input min-h-12 px-4 py-3 max-md:min-h-control max-md:py-2.5 border border-border-secondary rounded-lg bg-surface focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                />
                {dob.length > 0 && !isValidDob(dob) && (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">{t('phone.invalidDob')}</p>
                )}
              </div>

              <label className="flex items-start gap-2 text-sm text-foreground-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={policyAccepted}
                  onChange={e => setPolicyAccepted(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-accent-500 cursor-pointer"
                />
                <span>
                  {t.rich('phone.agree', {
                    privacy: chunks => (
                      <a
                        href={localize('/legal/privacy-policy')}
                        target="_blank"
                        rel="noopener"
                        className="text-accent-500 hover:underline font-medium"
                      >
                        {chunks}
                      </a>
                    ),
                    terms: chunks => (
                      <a
                        href={localize('/legal/terms-and-conditions')}
                        target="_blank"
                        rel="noopener"
                        className="text-accent-500 hover:underline font-medium"
                      >
                        {chunks}
                      </a>
                    ),
                  })}
                </span>
              </label>

              <button
                type="submit"
                disabled={formBusy || !phoneOk || !dobOk || !policyAccepted}
                className="ui-btn w-full bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 max-md:min-h-control max-md:py-1.5 max-md:leading-tight rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
              >
                {formBusy ? (
                  <>
                    <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full me-2" />
                    {t('signup.creating')}
                  </>
                ) : (
                  t('login.continue')
                )}
              </button>
            </form>
          )}

          {/* Step 2: verify OTP + create account */}
          {step === 'otp' && (
            <form onSubmit={handleVerifyOTP} className="space-y-6">
              <div className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4 mb-4">
                <p className="text-sm text-blue-800 dark:text-blue-300 [overflow-wrap:anywhere]">
                  {t.rich('login.sentCode', { destination: email, b: chunks => <strong>{chunks}</strong> })}
                </p>
              </div>
              <div>
                <label htmlFor="otp" className="block text-sm font-medium text-foreground-secondary mb-2">
                  {t('login.codeLabel')}
                </label>
                <input
                  id="otp"
                  type="text"
                  required
                  value={otp}
                  ref={otpInputRef}
                  onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className={`ui-input w-full px-4 py-3 max-md:h-control max-md:py-0 border rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-accent-500 text-center text-2xl tracking-widest transition-all ${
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
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 text-sm">
                <button
                  type="button"
                  onClick={handleResendOTP}
                  disabled={formBusy || resendCooldown > 0}
                  className="relative hit-44 text-accent-600 dark:text-accent-400 hover:text-accent-700 font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {resendCooldown > 0 ? t('login.resendIn', { seconds: resendCooldown }) : t('login.resendCode')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStep('details')
                    setOtp('')
                    submittedOtpRef.current = ''
                  }}
                  className="relative hit-44 text-foreground-secondary hover:text-foreground"
                >
                  {t('signup.changeDetails')}
                </button>
              </div>
              <label className="flex items-start gap-2 text-sm text-foreground-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={policyAccepted}
                  onChange={e => setPolicyAccepted(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-accent-500 cursor-pointer"
                />
                <span>
                  {t.rich('phone.agree', {
                    privacy: chunks => (
                      <a
                        href={localize('/legal/privacy-policy')}
                        target="_blank"
                        rel="noopener"
                        className="text-accent-500 hover:underline font-medium"
                      >
                        {chunks}
                      </a>
                    ),
                    terms: chunks => (
                      <a
                        href={localize('/legal/terms-and-conditions')}
                        target="_blank"
                        rel="noopener"
                        className="text-accent-500 hover:underline font-medium"
                      >
                        {chunks}
                      </a>
                    ),
                  })}
                </span>
              </label>
              <button
                type="submit"
                disabled={otp.length !== 6 || formBusy || !policyAccepted}
                className="ui-btn w-full bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 max-md:min-h-control max-md:py-1.5 max-md:leading-tight rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
              >
                {formBusy ? (
                  <>
                    <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full me-2" />
                    {t('signup.creating')}
                  </>
                ) : (
                  t('signup.verifyCreate')
                )}
              </button>
            </form>
          )}

          <div className="mt-6 text-center text-sm text-foreground-secondary">
            {t.rich('signup.haveAccount', {
              link: chunks => (
                <LocaleLink href="/login" className="relative hit-44 text-accent-600 dark:text-accent-400 hover:text-accent-700 font-medium">
                  {chunks}
                </LocaleLink>
              ),
            })}
          </div>
        </div>
        <LanguageSwitcher showLabel className="mt-4 flex justify-center" />
      </div>

      {showPhoneVerify && (
        <PhoneVerifyModal
          requiresPolicy={phoneRequiresPolicy}
          requiresDob={phoneRequiresDob}
          initialPhone={googleMode ? phone : ''}
          abandonOnCancel={googleMode}
          title={
            googleMode
              ? t('signup.verifyMobileTitle')
              : phoneRequiresPolicy || phoneRequiresDob
                ? t('login.almostThere')
                : undefined
          }
          onVerified={() => {
            setShowPhoneVerify(false)
            go(redirectTo)
          }}
          onCancel={() => {
            setShowPhoneVerify(false)
            logout()
          }}
        />
      )}
    </div>
  )
}
