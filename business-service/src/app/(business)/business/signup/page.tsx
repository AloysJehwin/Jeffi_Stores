'use client'

import { Suspense, useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { gstinInput, isGstin } from '@jeffi/gst/src/gstin'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { openGoogleOAuthPopup, consumeGoogleRedirect, type GoogleOAuthResult } from '@/lib/client/google-oauth-popup'
import SocialSignInButtons from '@/components/auth/SocialSignInButtons'
import OAuthEmailField from '@/components/auth/OAuthEmailField'
import { isSocialProvider, OAUTH_ERRORS } from '@/lib/auth/social/types'
import AdminSelect from '@/components/admin/AdminSelect'
import { bp } from '@/lib/shared/business-path'
import DatePicker from '@/components/ui/DatePicker'
import AuthSplitShell, { AUTH_THEMES } from '@/components/auth/AuthSplitShell'
import LanguageSwitcher from '@/components/i18n/LanguageSwitcher'
import { useLeaveTo } from '@/components/auth/useLeaveTo'
import PhoneVerifyModal from '@/components/visitor/PhoneVerifyModal'
import { isValidDob } from '@/lib/shared/format'
import { birthDateOptional } from '@/lib/auth/signup-dob'
import { BusinessAuthSkeleton } from '@/components/visitor/skeletons/auth'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { IntlAddressFields } from '@/components/shared/AccountAddressForm'
import { addressFormat, countryNameFor } from '@/lib/shared/address-formats'
import { localityLine } from '@/lib/site/address-lines'
import { indianMobileDigits, toE164 } from '@/lib/shared/phone'
import PhoneInput from '@/components/shared/PhoneInput'

// AUTH_POINTS.business, translated.
const POINTS = ['rates', 'rfq', 'support', 'history'] as const

export default function BusinessSignUpWrapper() {
  return (
    <Suspense fallback={<BusinessAuthSkeleton kind="signup" />}>
      <BusinessSignUpPage />
    </Suspense>
  )
}

function BusinessSignUpPage() {
  const t = useTranslations('business.signup')
  // The sign-in page's wording where both screens say the same thing.
  const ts = useTranslations('business.signin')
  const router = useRouter()
  const searchParams = useSearchParams()
  const config = useStoreConfig()
  const tAbroad = useTranslations('business.abroad')
  const tAuth = useTranslations('auth')
  const tAddress = useTranslations('ui.address')
  const tFormat = useTranslations('account.addressFormat')
  const isIndia = useStoreIsIndia()
  const country = config.region?.country ?? 'IN'
  // Policy pages live on the store's storefront, not the business host.
  const legal = `${config.storefrontOrigin ?? ''}/legal`
  const { leaving, go } = useLeaveTo()
  // Which button started the sign-in, so that one keeps its spinner until the next page opens.
  const via = useRef<'google' | 'form' | null>(null)

  const [step, setStep] = useState<'email' | 'otp' | 'details'>('email')
  const [email, setEmail] = useState(searchParams.get('email') || '')
  const [otp, setOtp] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)
  // i18n-keys: business.signin.oauth.*
  const [error, setError] = useState(() => {
    const code = searchParams.get('oauth_error')
    return code ? ts(`oauth.${Object.prototype.hasOwnProperty.call(OAUTH_ERRORS, code) ? code : 'failed'}`) : ''
  })
  const [policyAccepted, setPolicyAccepted] = useState(false)
  const otpInputRef = useRef<HTMLInputElement>(null)
  const submittedOtpRef = useRef<string>('')

  const isGoogleParam = searchParams.get('google') === '1'
  const [isGoogleFlow, setIsGoogleFlow] = useState(isGoogleParam)
  const [googleAccessToken, setGoogleAccessToken] = useState('')
  const googleHydratedRef = useRef(false)
  const [showPhoneVerify, setShowPhoneVerify] = useState(false)

  // Business details
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [phone, setPhone] = useState('')
  const [dob, setDob] = useState('')
  const dobOptional = birthDateOptional(country)
  const [companyName, setCompanyName] = useState('')
  const [gstNumber, setGstNumber] = useState('')
  const [gstLeft, setGstLeft] = useState(false)
  const gstRef = useRef<HTMLInputElement>(null)
  const gstWrong = isIndia && !!gstNumber && !isGstin(gstNumber)
  const showGstError = gstWrong && gstLeft
  const [industry, setIndustry] = useState('')

  // Back from a provider sign-in with no business account yet (?oauth=<provider>): the details step
  // finishes the sign-up. needsEmail = the provider shared no verified address.
  const oauthParam = searchParams.get('oauth')
  const [oauthPending, setOauthPending] = useState<{ needsEmail: boolean } | null>(null)
  const [oauthEmailVerified, setOauthEmailVerified] = useState(false)
  const oauthHydratedRef = useRef(false)

  useEffect(() => {
    if (!isSocialProvider(oauthParam) || oauthHydratedRef.current) return
    oauthHydratedRef.current = true
    fetch('/api/auth/oauth/pending', { credentials: 'include' })
      .then(r => r.json())
      .then(d => {
        const pending = d?.pending
        if (!pending || pending.portal !== 'business') {
          setError(t('errors.sessionExpired'))
          return
        }
        setEmail(pending.profile?.email || '')
        setFirstName(pending.profile?.firstName || '')
        setLastName(pending.profile?.lastName || '')
        setOauthPending({ needsEmail: !!pending.needsEmail })
        setIsGoogleFlow(true)
        setStep('details')
      })
      .catch(() => setError(t('errors.sessionExpired')))
  }, [oauthParam, t])

  // Not removed here: Strict Mode runs this effect twice in dev. Cleared once the account is created.
  useEffect(() => {
    if (!isGoogleParam || googleHydratedRef.current) return
    googleHydratedRef.current = true
    try {
      const raw = sessionStorage.getItem('business_google_signup')
      if (!raw) {
        setError(t('errors.googleSessionExpired'))
        setIsGoogleFlow(false)
        return
      }
      const { accessToken, profile } = JSON.parse(raw)
      setGoogleAccessToken(accessToken)
      setEmail(profile.email || '')
      setFirstName(profile.firstName || '')
      setLastName(profile.lastName || '')
      setIsGoogleFlow(true)
      setStep('details')
    } catch {
      setError(t('errors.googleSessionExpired'))
      setIsGoogleFlow(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Structured address
  const [addressLine1, setAddressLine1] = useState('')
  const [addressLine2, setAddressLine2] = useState('')
  const [pinCode, setPinCode] = useState('')
  const [pinLookupState, setPinLookupState] = useState<'idle' | 'loading' | 'found' | 'error'>('idle')
  const [localities, setLocalities] = useState<string[]>([])
  const [locality, setLocality] = useState('')
  const [landmark, setLandmark] = useState('')
  const [city, setCity] = useState('')
  const [addrState, setAddrState] = useState('')
  const pinDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = setTimeout(() => setResendCooldown(c => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [resendCooldown])

  const handlePinChange = (val: string) => {
    const digits = val.replace(/\D/g, '').slice(0, 6)
    setPinCode(digits)
    if (digits.length < 6) {
      setPinLookupState('idle')
      setLocalities([])
      setLocality('')
      setCity('')
      setAddrState('')
      return
    }
    if (pinDebounceRef.current) clearTimeout(pinDebounceRef.current)
    pinDebounceRef.current = setTimeout(async () => {
      setPinLookupState('loading')
      try {
        const res = await fetch(`/api/pincode/${digits}`)
        if (!res.ok) throw new Error()
        const data = await res.json()
        setCity(data.district || '')
        setAddrState(data.state || '')
        const offices: string[] = (data.postOffices || []).filter(Boolean)
        setLocalities(offices)
        setLocality(offices[0] || '')
        setPinLookupState('found')
      } catch {
        setPinLookupState('error')
        setCity('')
        setAddrState('')
        setLocalities([])
        setLocality('')
      }
    }, 400)
  }

  const buildBusinessAddress = () =>
    (isIndia
      ? [addressLine1, locality, landmark, city, addrState, pinCode]
      : [addressLine1, addressLine2, localityLine({ city, state: addrState, postal_code: pinCode, country_code: country }), countryNameFor(country)]
    )
      .map(s => s.trim())
      .filter(Boolean)
      .join(', ')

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
        body: JSON.stringify({ email, isSignup: true, userType: 'business' }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (res.status === 429 && typeof data.retryAfter === 'number') {
          setResendCooldown(data.retryAfter)
          setStep('otp')
          throw new Error(data.error || ts('errors.waitOtp'))
        }
        if (data.userExists) {
          router.push(`${bp('/business/signin')}?email=${encodeURIComponent(email)}`)
          return
        }
        throw new Error(data.error || ts('errors.sendOtp'))
      }
      setStep('otp')
      setResendCooldown(typeof data.nextCooldown === 'number' ? data.nextCooldown : 30)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setIsLoading(false)
    }
  }

  const handleVerifyOTP = async (otpValue: string) => {
    if (submittedOtpRef.current === otpValue) return
    if (!policyAccepted) return
    submittedOtpRef.current = otpValue
    setError('')
    via.current = 'form'
    setIsLoading(true)
    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, otp: otpValue }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('errors.invalidOtp'))
      setStep('details')
    } catch (err: any) {
      setError(err.message)
      setOtp('')
      submittedOtpRef.current = ''
      setTimeout(() => otpInputRef.current?.focus(), 0)
    } finally {
      setIsLoading(false)
    }
  }

  const handleOTPSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (otp.length === 6) await handleVerifyOTP(otp)
  }

  useEffect(() => {
    if (step !== 'otp' || otp.length !== 6 || isLoading) return
    if (!policyAccepted) return
    handleVerifyOTP(otp)
  }, [otp, step, isLoading, policyAccepted])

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
        body: JSON.stringify({ email, isSignup: true, userType: 'business' }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (res.status === 429 && typeof data.retryAfter === 'number') setResendCooldown(data.retryAfter)
        throw new Error(data.error || ts('errors.resendOtp'))
      }
      setResendCooldown(typeof data.nextCooldown === 'number' ? data.nextCooldown : 60)
      setTimeout(() => otpInputRef.current?.focus(), 0)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setIsLoading(false)
    }
  }

  // Back from Google in this tab: finish sign-up with the returned token.
  useEffect(() => {
    const r = consumeGoogleRedirect()
    if (r) handleGoogleSignUp(r)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleGoogleSignUp = async (returned?: GoogleOAuthResult) => {
    setError('')
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
    if (!clientId) {
      setError(ts('errors.googleNotConfigured'))
      return
    }
    via.current = 'google'
    setGoogleLoading(true)
    const result = returned ?? (await openGoogleOAuthPopup({ clientId, returnTo: bp('/business/signup') }))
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
      if (!res.ok) throw new Error(data.error || ts('errors.google'))
      if (data.newUser) {
        try {
          sessionStorage.setItem(
            'business_google_signup',
            JSON.stringify({ accessToken: result.accessToken, profile: data.profile })
          )
        } catch {}
        setGoogleAccessToken(result.accessToken)
        setEmail(data.profile.email || '')
        setFirstName(data.profile.firstName || '')
        setLastName(data.profile.lastName || '')
        setIsGoogleFlow(true)
        setStep('details')
        return
      }
      if (data.approvalStatus === 'pending') {
        go(bp('/business/pending'))
        return
      }
      go(bp('/business'), 'hard')
    } catch (err: any) {
      setError(err.message)
    } finally {
      setGoogleLoading(false)
    }
  }

  const handleDetailsSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (isIndia && pinCode.length !== 6) {
      setError(t('errors.pinCode'))
      return
    }
    if (isIndia && (!city.trim() || !addrState.trim())) {
      setError(t('errors.pinLookup'))
      return
    }
    if (!companyName.trim()) {
      setError(t('errors.companyName'))
      return
    }
    // Outside India the tax ID is optional (sent empty when not given).
    if (isIndia && !gstNumber.trim()) {
      setError(t('errors.gstNumber'))
      return
    }
    if (gstWrong) {
      setGstLeft(true)
      gstRef.current?.focus()
      return
    }
    if (!industry.trim()) {
      setError(t('errors.industry'))
      return
    }
    if (!firstName.trim()) {
      setError(t('errors.firstName'))
      return
    }
    if (isIndia ? phone.length !== 10 : toE164(phone, country) === null) {
      setError(isIndia ? ts('errors.mobile') : tAbroad('invalidPhone'))
      return
    }
    if (dob ? !isValidDob(dob) : !dobOptional) {
      setError(t('errors.dob'))
      return
    }
    if (oauthPending?.needsEmail && !oauthEmailVerified) {
      setError(t('errors.verifyEmail'))
      return
    }
    const businessAddress = buildBusinessAddress()
    via.current = 'form'
    setIsLoading(true)
    try {
      if (isGoogleFlow) {
        const res = await fetch(oauthPending ? '/api/auth/oauth/complete' : '/api/business/google/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            ...(oauthPending ? (oauthPending.needsEmail ? { email: email.trim() } : {}) : { accessToken: googleAccessToken }),
            firstName,
            lastName,
            phone: isIndia ? `+91${phone}` : toE164(phone, country),
            dateOfBirth: dob,
            companyName,
            gstNumber,
            businessAddress,
            industry,
          }),
        })
        const data = await res.json()
        if (!res.ok) {
          if (res.status === 409) {
            router.push(`${bp('/business/signin')}?email=${encodeURIComponent(email)}&notice=already_registered`)
            return
          }
          throw new Error(data.error || t('errors.signup'))
        }
        try {
          sessionStorage.removeItem('business_google_signup')
        } catch {}
        setShowPhoneVerify(true)
        return
      }

      const res = await fetch('/api/business/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email,
          otp,
          firstName,
          lastName,
          phone: isIndia ? phone : toE164(phone, country),
          dateOfBirth: dob,
          companyName,
          gstNumber,
          businessAddress,
          industry,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (res.status === 400 && data.error?.includes('already exists')) {
          router.push(`${bp('/business/signin')}?email=${encodeURIComponent(email)}&notice=already_registered`)
          return
        }
        throw new Error(data.error || t('errors.signup'))
      }
      go(bp('/business/pending'))
    } catch (err: any) {
      setError(err.message)
    } finally {
      setIsLoading(false)
    }
  }

  // Values are saved as they are; only the labels are translated.
  const industries = [
    { value: 'Manufacturing', label: t('industries.manufacturing') },
    { value: 'Construction', label: t('industries.construction') },
    { value: 'Solar & Renewable Energy', label: t('industries.solar') },
    { value: 'Electronics & Electrical', label: t('industries.electronics') },
    { value: 'Retail & Distribution', label: t('industries.retail') },
    { value: 'Engineering & Fabrication', label: t('industries.engineering') },
    { value: 'Agriculture', label: t('industries.agriculture') },
    { value: 'Education', label: t('industries.education') },
    { value: 'Government', label: t('industries.government') },
    { value: 'Healthcare', label: t('industries.healthcare') },
    { value: 'IT & Technology', label: t('industries.it') },
    { value: 'Other', label: t('industries.other') },
  ]

  const inputCls =
    'ui-input w-full px-3 py-2.5 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground text-sm focus:ring-2 focus:ring-accent-500 focus:border-accent-500'

  const googleBusy = googleLoading || (leaving && via.current === 'google')
  const formBusy = isLoading || (leaving && via.current === 'form')

  return (
    <>
      <AuthSplitShell
        brandName={config.identity.name}
        logoUrl={config.identity.logoUrl}
        headline={t('shell.headline')}
        sub={isIndia ? t('shell.sub') : tAbroad('signup.shellSub')}
        points={POINTS.map(point => (!isIndia && point === 'history' ? tAbroad('signin.history') : ts(`points.${point}`)))}
        footnote={t('shell.footnote')}
        theme={AUTH_THEMES.business}
        corner={
          <>
          <span className="hidden sm:inline-flex items-center text-sm text-foreground-secondary bg-surface/90 backdrop-blur px-3 py-2 rounded-lg border border-border-default">
            {t('corner.prompt')}
          </span>
          <Link
            href={bp('/business/signin')}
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
                {ts('backToStore')}
              </Link>
              <h1 className="ui-heading text-3xl font-bold text-foreground">
                {step === 'details' ? t('details.title') : t('title')}
              </h1>
              <p className="text-sm text-foreground-secondary mt-2">
                {step === 'details' ? t('details.intro') : t('intro')}
              </p>
            </div>

            {error && (
              <div className="mb-5 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-4 py-3 rounded-lg text-sm">
                {error}
              </div>
            )}

            {/* Step: Email */}
            {step === 'email' && (
              <>
                <SocialSignInButtons
                  portal="business"
                  busyLabel={t('pleaseWait')}
                  onGooglePlatform={() => handleGoogleSignUp()}
                  googleBusy={googleBusy}
                  className="mb-5"
                >
                  <div className="relative mb-5">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-border-default" />
                    </div>
                    <div className="relative flex justify-center text-xs">
                      <span className="px-3 bg-surface text-foreground-muted">{ts('orEmail')}</span>
                    </div>
                  </div>
                </SocialSignInButtons>
                <form onSubmit={handleSendOTP} className="space-y-5">
                  <div>
                    <label className="block text-sm font-medium text-foreground-secondary mb-1.5">{ts('email.label')}</label>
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
                        {ts('email.sending')}
                      </>
                    ) : (
                      t('sendCode')
                    )}
                  </button>
                </form>
                <p className="mt-6 text-sm text-center text-foreground-secondary">
                  {t.rich('haveAccount', {
                    link: chunks => (
                      <Link
                        href={bp('/business/signin')}
                        className="text-accent-600 dark:text-accent-400 hover:text-accent-700 font-medium"
                      >
                        {chunks}
                      </Link>
                    ),
                  })}
                </p>
              </>
            )}

            {/* Step: OTP */}
            {step === 'otp' && (
              <form onSubmit={handleOTPSubmit} className="space-y-5">
                <div className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
                  <p className="text-sm text-blue-800 dark:text-blue-300">
                    {ts.rich('otp.sentEmail', { email, b: chunks => <strong>{chunks}</strong> })}
                  </p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-foreground-secondary mb-1.5">
                    {ts('otp.code')}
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
                    className="min-h-11 text-accent-600 dark:text-accent-400 font-medium disabled:opacity-50"
                  >
                    {resendCooldown > 0 ? ts('otp.resendIn', { seconds: resendCooldown }) : ts('otp.resend')}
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
                    {t('changeEmail')}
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
                    {ts.rich('agree', {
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
                    })}
                  </span>
                </label>
                <button
                  type="submit"
                  disabled={otp.length !== 6 || formBusy || !policyAccepted}
                  className="ui-btn w-full bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold transition-colors disabled:opacity-60 flex items-center justify-center"
                >
                  {formBusy ? (
                    <>
                      <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full me-2" />
                      {t('verifying')}
                    </>
                  ) : (
                    t('verifyEmail')
                  )}
                </button>
              </form>
            )}

            {/* Step: Business Details */}
            {step === 'details' && (
              <form onSubmit={handleDetailsSubmit} className="space-y-4">
                {isGoogleFlow && oauthPending?.needsEmail && (
                  <OAuthEmailField
                    email={email}
                    onEmail={setEmail}
                    verified={oauthEmailVerified}
                    onVerified={setOauthEmailVerified}
                    userType="business"
                  />
                )}
                {isGoogleFlow && !oauthPending?.needsEmail && (
                  <div>
                    <label className="block text-xs font-medium text-foreground-secondary mb-1">{ts('channels.email')}</label>
                    <input
                      type="email"
                      value={email}
                      readOnly
                      disabled
                      className={`${inputCls} bg-surface-secondary text-foreground-muted cursor-not-allowed`}
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('details.firstName')}</label>
                    <input
                      type="text"
                      required
                      value={firstName}
                      onChange={e => setFirstName(e.target.value)}
                      className={inputCls}
                      placeholder={t('details.firstPlaceholder')}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('details.lastName')}</label>
                    <input
                      type="text"
                      value={lastName}
                      onChange={e => setLastName(e.target.value)}
                      className={inputCls}
                      placeholder={t('details.lastPlaceholder')}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('details.mobile')}</label>
                  {isIndia ? (
                  <div className="flex">
                      <span className="ui-addon inline-flex items-center px-3 py-2.5 max-md:py-0 border border-e-0 border-border-secondary rounded-s-lg bg-surface-secondary text-foreground-secondary text-sm">
                        +91
                      </span>
                    <input
                      type="tel"
                      inputMode="numeric"
                      value={phone}
                      onChange={e => setPhone(indianMobileDigits(e.target.value))}
                      className="ui-input w-full px-3 py-2.5 max-md:h-control border border-border-secondary rounded-e-lg bg-surface text-foreground text-sm focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                      placeholder="00000 00000"
                    />
                  </div>
                  ) : (
                    <PhoneInput value={phone} onChange={setPhone} defaultCountry={country} showExample countryLabel={tAuth('phone.countryCode')} />
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-foreground-secondary mb-1">{dobOptional ? tAuth('phone.dobOptional') : t('details.dob')}</label>
                  <DatePicker
                    value={dob}
                    onChange={setDob}
                    max={new Date().toISOString().slice(0, 10)}
                    placeholder={t('details.dobPlaceholder')}
                    className="w-full"
                  />
                  {dob.length > 0 && !isValidDob(dob) && (
                    <p className="mt-1 text-xs text-red-500">{t('errors.dob')}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('details.companyName')}</label>
                  <input
                    type="text"
                    required
                    value={companyName}
                    onChange={e => setCompanyName(e.target.value)}
                    className={inputCls}
                    placeholder={isIndia ? t('details.companyPlaceholder') : tAbroad('signup.companyPlaceholder')}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-foreground-secondary mb-1">
                    {isIndia ? t('details.gstNumber') : tAbroad('signup.taxId')}
                  </label>
                  <input
                    ref={gstRef}
                    type="text"
                    required={isIndia}
                    value={gstNumber}
                    onChange={e => setGstNumber(isIndia ? gstinInput(e.target.value) : e.target.value.toUpperCase())}
                    onBlur={() => setGstLeft(true)}
                    maxLength={isIndia ? undefined : 50}
                    aria-invalid={showGstError}
                    aria-describedby={showGstError ? 'b-signup-gst-error' : undefined}
                    className={`${inputCls} font-mono tracking-wider`}
                    // i18n-ignore: example GSTIN
                    placeholder={isIndia ? '22AAAAA0000A1Z5' : tAbroad('signup.taxIdPlaceholder')}
                  />
                  {showGstError && (
                    <p id="b-signup-gst-error" role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {tAuth('errors.business.gstinInvalid')}
                    </p>
                  )}
                </div>

                {/* Structured address: India's PIN lookup, else the country's own fields */}
                {isIndia ? (
                <>
                <div>
                  <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('details.pinCode')}</label>
                  <div className="relative">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={pinCode}
                      onChange={e => handlePinChange(e.target.value)}
                      className={`${inputCls} pe-8`}
                      placeholder={t('details.pinPlaceholder')}
                    />
                    {pinLookupState === 'loading' && (
                      <div className="absolute end-2.5 top-1/2 -translate-y-1/2">
                        <div className="w-4 h-4 border-2 border-accent-500 border-t-transparent rounded-full animate-spin" />
                      </div>
                    )}
                    {pinLookupState === 'found' && (
                      <div className="absolute end-2.5 top-1/2 -translate-y-1/2 text-green-500">
                        <svg
                          className="w-4 h-4"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={2.5}
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      </div>
                    )}
                    {pinLookupState === 'error' && (
                      <div className="absolute end-2.5 top-1/2 -translate-y-1/2 text-red-400">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </div>
                    )}
                  </div>
                  {pinLookupState === 'error' && (
                    <p className="mt-1 text-xs text-red-500">
                      {t('details.pinNotFound')}
                    </p>
                  )}
                </div>

                {(pinLookupState === 'found' || pinLookupState === 'error') && (
                  <div>
                    <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('details.locality')}</label>
                    {localities.length > 0 ? (
                      <AdminSelect
                        value={locality}
                        onChange={setLocality}
                        placeholder={t('details.selectLocality')}
                        options={localities.map(l => ({ value: l, label: l }))}
                        sm
                      />
                    ) : (
                      <input
                        type="text"
                        value={locality}
                        onChange={e => setLocality(e.target.value)}
                        className={inputCls}
                        placeholder={t('details.localityPlaceholder')}
                      />
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-foreground-secondary mb-1">
                    {t('details.landmark')} <span className="text-foreground-muted">{t('details.optional')}</span>
                  </label>
                  <input
                    type="text"
                    value={landmark}
                    onChange={e => setLandmark(e.target.value)}
                    className={inputCls}
                    placeholder={t('details.landmarkPlaceholder')}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('details.city')}</label>
                    <input
                      type="text"
                      required
                      value={city}
                      onChange={e => setCity(e.target.value)}
                      readOnly={pinLookupState === 'found'}
                      className={`${inputCls} ${pinLookupState === 'found' ? 'bg-surface-secondary text-foreground-secondary' : ''}`}
                      placeholder={t('details.cityPlaceholder')}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('details.state')}</label>
                    <input
                      type="text"
                      required
                      value={addrState}
                      onChange={e => setAddrState(e.target.value)}
                      readOnly={pinLookupState === 'found'}
                      className={`${inputCls} ${pinLookupState === 'found' ? 'bg-surface-secondary text-foreground-secondary' : ''}`}
                      placeholder={t('details.statePlaceholder')}
                    />
                  </div>
                </div>
                </>
                ) : (
                  <>
                    <div>
                      <label htmlFor="b-signup-line1" className="block text-xs font-medium text-foreground-secondary mb-1">
                        {tAddress('form.line1')}
                      </label>
                      <input
                        id="b-signup-line1"
                        type="text"
                        required
                        autoComplete="address-line1"
                        value={addressLine1}
                        onChange={e => setAddressLine1(e.target.value)}
                        className={inputCls}
                        placeholder={tFormat('line1Placeholder')}
                      />
                    </div>
                    <IntlAddressFields
                      idPrefix="b-signup-"
                      format={addressFormat(country)}
                      value={{ address_line2: addressLine2, city, state: addrState, postal_code: pinCode }}
                      onChange={patch => {
                        if (patch.address_line2 !== undefined) setAddressLine2(patch.address_line2)
                        if (patch.city !== undefined) setCity(patch.city)
                        if (patch.state !== undefined) setAddrState(patch.state)
                        if (patch.postal_code !== undefined) setPinCode(patch.postal_code)
                      }}
                    />
                  </>
                )}

                <div>
                  <AdminSelect
                    label={t('details.industry')}
                    required
                    value={industry}
                    onChange={setIndustry}
                    placeholder={t('details.selectIndustry')}
                    options={industries}
                    sm
                  />
                </div>

                <button
                  type="submit"
                  disabled={formBusy}
                  className="ui-btn w-full bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold transition-colors disabled:opacity-60 flex items-center justify-center mt-2"
                >
                  {formBusy ? (
                    <>
                      <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full me-2" />
                      {t('details.submitting')}
                    </>
                  ) : (
                    t('details.submit')
                  )}
                </button>

                <p className="text-xs text-foreground-muted text-center">
                  {t('details.reviewNote')}
                </p>
              </form>
            )}
            <LanguageSwitcher showLabel className="mt-4 flex justify-center" />
      </AuthSplitShell>

      {showPhoneVerify && (
        <PhoneVerifyModal
          initialPhone={phone}
          abandonOnCancel
          title={t('verifyPhone')}
          onVerified={() => {
            setShowPhoneVerify(false)
            go(bp('/business/pending'))
          }}
          onCancel={() => {
            setShowPhoneVerify(false)
            router.push(bp('/business/signin'))
          }}
        />
      )}
    </>
  )
}
