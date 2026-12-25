'use client'

import { useMessagingChannels } from '@/hooks/useStoreFlags'
import { Suspense, useState, useEffect, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { splitLocalePrefix, countryInfo } from '@jeffi/i18n'
import LocaleLink from '@/components/i18n/LocaleLink'
import LanguageSwitcher from '@/components/i18n/LanguageSwitcher'
import { useLocaleRouter, useLocalizedHref } from '@/components/i18n/LocaleRouting'
import { useAuth } from '@/contexts/AuthContext'
import { useCart } from '@/contexts/CartContext'
import { useToast } from '@/contexts/ToastContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { openGoogleOAuthPopup } from '@/lib/client/google-oauth-popup'
import { sameSitePath } from '@/lib/shared/same-site-path'
import { useLeaveTo } from '@/components/auth/useLeaveTo'
import PhoneVerifyModal from '@/components/visitor/PhoneVerifyModal'
import { StoreAuthSkeleton } from '@/components/visitor/skeletons/auth'
import SocialSignInButtons from '@/components/auth/SocialSignInButtons'
import { useSignInErrorText } from '@/components/auth/useSignInErrorText'
import { countryCodeFor } from '@/lib/shared/address-formats'
import { storedPhone, toE164 } from '@/lib/shared/phone'
import { isIndiaStore } from '@/lib/region/country-policy'
import { INDIA_REGION } from '@/lib/region/store-region'

export default function LoginClient({ embedded = false, bare = false }: { embedded?: boolean; bare?: boolean }) {
  return (
    <Suspense fallback={<StoreAuthSkeleton kind="login" />}>
      <LoginPage embedded={embedded} bare={bare} />
    </Suspense>
  )
}

/** `embedded`: inside a Site Builder page (beside a picture), so it does not fill the screen itself. `bare`: inside an
 *  AI design, whose own section carries the page's heading, so the card drops its "Welcome Back". */
function LoginPage({ embedded = false, bare = false }: { embedded?: boolean; bare?: boolean }) {
  const t = useTranslations('auth')
  const errorText = useSignInErrorText()
  const router = useLocaleRouter()
  const localize = useLocalizedHref()
  const searchParams = useSearchParams()
  const rawRedirect = sameSitePath(searchParams.get('redirect')) ?? '/'
  // A return URL may already carry a language prefix.
  const redirect = ['/login', '/signup'].some(p => splitLocalePrefix(rawRedirect).pathname.startsWith(p)) ? '/' : rawRedirect
  const { user, isLoading: authLoading, login, googleLoginWithAccessToken, logout } = useAuth()
  const { refreshCart } = useCart()
  const { showToast } = useToast()
  const config = useStoreConfig()
  // An Indian store keeps its 10-digit rule; any other reads a number as typed and sends E.164.
  const storeCountry = countryCodeFor(config.region?.country) ?? INDIA_REGION.country
  const abroad = !isIndiaStore({ country: storeCountry })
  const callingCode = countryInfo(storeCountry)?.callingCode ?? ''
  const { leaving, go } = useLeaveTo()
  // Which button started the sign-in, so that one keeps its spinner until the next page opens.
  const via = useRef<'google' | 'form' | null>(null)

  const [step, setStep] = useState<'email' | 'otp'>('email')
  const [identifier, setIdentifier] = useState('')
  const [email, setEmail] = useState('')
  const [loginPhone, setLoginPhone] = useState('')
  const [selectedChannel, setSelectedChannel] = useState<'email' | 'sms' | 'whatsapp'>('email')
  const [channel, setChannel] = useState<'email' | 'sms' | 'whatsapp'>('email')
  const [otp, setOtp] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [error, setError] = useState(errorText.oauth(searchParams.get('oauth_error')))
  const [policyAccepted, setPolicyAccepted] = useState(false)
  const [requiresPolicy, setRequiresPolicy] = useState(false)
  const otpInputRef = useRef<HTMLInputElement>(null)
  const submittedOtpRef = useRef<string>('')
  const [showPhoneModal, setShowPhoneModal] = useState(false)
  const [phoneRequiresPolicy, setPhoneRequiresPolicy] = useState(false)

  // Back from a provider sign-in (?oauth=done): the same phone / policy prompts as the Google flow.
  const oauthDone = searchParams.get('oauth') === 'done'
  const oauthChecked = useRef(false)

  useEffect(() => {
    if (authLoading || !user || showPhoneModal) return
    if (oauthDone && !oauthChecked.current) {
      oauthChecked.current = true
      const needsPolicy = !!user.requiresPolicyAcceptance
      if (!user.phone || !user.phoneVerified || needsPolicy) {
        setPhoneRequiresPolicy(needsPolicy)
        setShowPhoneModal(true)
        return
      }
    }
    go(redirect, 'replace')
  }, [user, authLoading, showPhoneModal, go, redirect, oauthDone])

  // Hash fallback: when the popup was blocked, the callback page redirects back
  // here with the access_token in the URL hash. Pick it up and complete sign-in.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const hash = window.location.hash.slice(1)
    if (!hash) return
    const params = new URLSearchParams(hash)
    const accessToken = params.get('access_token')
    const hashError = params.get('error')
    if (!accessToken && !hashError) return
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
    if (hashError || !accessToken) {
      setError(t('social.googleFailedRetry'))
      return
    }
    setError('')
    via.current = 'google'
    setGoogleLoading(true)
    googleLoginWithAccessToken(accessToken)
      .then(async result => {
        if (result.newUser) {
          goToGoogleSignup(accessToken, result.profile)
          return
        }
        await refreshCart()
        const loggedInUser = result.user
        const needsPhone = !loggedInUser?.phone || !loggedInUser?.phoneVerified
        const needsPolicy = !!loggedInUser?.requiresPolicyAcceptance
        if (needsPhone || needsPolicy) {
          setPhoneRequiresPolicy(needsPolicy)
          setShowPhoneModal(true)
        } else go(redirect)
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : t('social.googleFailed')))
      .finally(() => setGoogleLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = setTimeout(() => setResendCooldown(c => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [resendCooldown])

  async function handleGoogleButtonClick() {
    setError('')
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
    if (!clientId) {
      setError(t('social.googleNotConfigured'))
      return
    }
    via.current = 'google'
    setGoogleLoading(true)
    const result = await openGoogleOAuthPopup({ clientId, returnTo: localize('/login') })
    if (!result.accessToken) {
      if (result.error && result.error !== 'popup_closed') {
        setError(errorText.popup(result.error))
      }
      setGoogleLoading(false)
      return
    }
    try {
      const authResult = await googleLoginWithAccessToken(result.accessToken)
      if (authResult.newUser) {
        goToGoogleSignup(result.accessToken, authResult.profile)
        return
      }
      await refreshCart()
      const loggedInUser = authResult.user
      const needsPhone = !loggedInUser?.phone || !loggedInUser?.phoneVerified
      const needsPolicy = !!loggedInUser?.requiresPolicyAcceptance
      if (needsPhone || needsPolicy) {
        setPhoneRequiresPolicy(needsPolicy)
        setShowPhoneModal(true)
      } else {
        go(redirect)
      }
    } catch (err: any) {
      setError(err.message)
    } finally {
      setGoogleLoading(false)
    }
  }

  // Abroad a number may start with '+', and an email never counts as one.
  const identifierIsPhone = abroad ? /^[+\d]/.test(identifier.trim()) && !identifier.includes('@') : /^\d/.test(identifier.trim())

  // The token rides via sessionStorage, never the URL.
  function goToGoogleSignup(accessToken: string, profile: { email: string; firstName: string; lastName: string }) {
    try {
      sessionStorage.setItem('google_signup', JSON.stringify({ accessToken, profile }))
    } catch {}
    go(`/signup?google=1&from=login${redirect !== '/' ? `&redirect=${encodeURIComponent(redirect)}` : ''}`)
  }

  const handleSendOTP = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    const idTrimmed = identifier.trim()
    if (!idTrimmed) {
      setError(t('login.enterIdentifier'))
      return
    }
    // When identifying by phone, that same number receives the OTP; otherwise a
    // separate mobile number is needed for SMS/WhatsApp delivery.
    const deliveryPhone = abroad
      ? (storedPhone(identifierIsPhone ? idTrimmed : loginPhone, storeCountry) ?? '')
      : identifierIsPhone ? idTrimmed.replace(/\D/g, '') : loginPhone
    const phoneOk = abroad ? deliveryPhone !== '' : deliveryPhone.length === 10
    const invalidPhone = abroad ? t('phone.invalidPhoneIntl') : t('phone.invalidPhone')
    if (identifierIsPhone && !phoneOk) {
      setError(invalidPhone)
      return
    }
    if (!identifierIsPhone && selectedChannel !== 'email' && !phoneOk) {
      setError(invalidPhone)
      return
    }
    via.current = 'form'
    setIsLoading(true)
    setChannel(selectedChannel)
    try {
      const response = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          identifier: idTrimmed,
          phone: phoneOk ? (toE164(deliveryPhone, storeCountry) ?? undefined) : undefined,
          channel: selectedChannel,
          isSignup: false,
        }),
      })
      const data = await response.json()
      if (!response.ok) {
        if (response.status === 429 && typeof data.retryAfter === 'number') {
          setResendCooldown(data.retryAfter)
          setStep('otp')
          throw new Error(data.error || t('login.waitOtp'))
        }
        if (data.userNotFound) {
          if (identifierIsPhone) {
            router.push(`/signup?from=login${redirect !== '/' ? `&redirect=${encodeURIComponent(redirect)}` : ''}`)
          } else {
            router.push(
              `/signup?email=${encodeURIComponent(idTrimmed)}&from=login${redirect !== '/' ? `&redirect=${encodeURIComponent(redirect)}` : ''}`
            )
          }
          return
        }
        throw new Error(data.error || t('phone.sendFailed'))
      }
      setEmail(data.resolvedEmail || idTrimmed)
      if (identifierIsPhone) setLoginPhone(deliveryPhone)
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
      await login(email, otpValue, requiresPolicy ? policyAccepted : undefined)
      await refreshCart()
      // Save channel preference + phone (for SMS/WhatsApp) asynchronously — non-blocking. Abroad the account page sets it.
      if (!abroad) fetch('/api/user/update', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          notificationChannel: channel,
          ...(channel !== 'email' && loginPhone.length === 10 ? { phone: loginPhone } : {}),
        }),
      }).catch(() => {})
      go(redirect)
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
    if (step !== 'otp') return
    if (otp.length !== 6) return
    if (isLoading) return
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
      const response = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        // An Indian store sends its code and whatever digits are held, as it always has.
        body: JSON.stringify({ email, phone: abroad ? (toE164(loginPhone, storeCountry) ?? undefined) : `+${callingCode}${loginPhone}`, channel, isSignup: false }),
      })
      const data = await response.json()
      if (!response.ok) {
        if (response.status === 429 && typeof data.retryAfter === 'number') {
          setResendCooldown(data.retryAfter)
        }
        throw new Error(data.error || t('login.resendFailed'))
      }
      setResendCooldown(typeof data.nextCooldown === 'number' ? data.nextCooldown : 60)
      showToast(t('login.otpResent'), 'success')
      setTimeout(() => otpInputRef.current?.focus(), 0)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setIsLoading(false)
    }
  }

  // Off until Site Controls says otherwise, so a switched-off channel never flashes up.
  const { sms: smsEnabled, whatsapp: whatsappEnabled } = useMessagingChannels()

  const allChannelOptions = [
    {
      id: 'email' as const,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75"
          />
        </svg>
      ),
      label: t('login.channelEmail'),
      enabled: true,
    },
    {
      id: 'sms' as const,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M10.5 1.5H8.25A2.25 2.25 0 006 3.75v16.5a2.25 2.25 0 002.25 2.25h7.5A2.25 2.25 0 0018 20.25V3.75a2.25 2.25 0 00-2.25-2.25H13.5m-3 0V3h3V1.5m-3 0h3m-3 18h3"
          />
        </svg>
      ),
      label: 'SMS',
      enabled: smsEnabled,
    },
    {
      id: 'whatsapp' as const,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z"
          />
        </svg>
      ),
      label: 'WhatsApp',
      enabled: whatsappEnabled,
    },
  ]
  // SMS and WhatsApp reach only Indian numbers for now (isReachableBy), so a store abroad sends codes by email.
  const channelOptions = allChannelOptions.filter(o => o.enabled && (!abroad || o.id === 'email'))

  const googleBusy = googleLoading || (leaving && via.current === 'google')
  const formBusy = isLoading || (leaving && via.current === 'form')

  return (
    <div className={embedded ? `flex items-center justify-center sm:bg-surface sm:py-8 sm:px-6 ${bare ? '' : 'bg-surface py-8 px-4'}` : 'min-h-screen bg-surface flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8'}>
      <div className="max-w-md w-full">
        <div className="ui-card bg-surface-elevated rounded-lg shadow-lg p-4 sm:p-6 lg:p-8">
          {!bare && (
            <div className="text-center mb-8">
              <h2 className="ui-heading text-3xl font-bold text-foreground">{t('login.title')}</h2>
              <p className="mt-2 text-sm text-foreground-secondary">{t('login.subtitle', { name: config.identity.name })}</p>
            </div>
          )}

          {error && (
            <div role="alert" className="mb-6 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-4 py-3 rounded-lg">
              {error}
            </div>
          )}

          <SocialSignInButtons
            portal="store"
            redirect={redirect !== '/' ? redirect : undefined}
            onGooglePlatform={handleGoogleButtonClick}
            googleBusy={googleBusy}
          >
            <div className="relative mb-6">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-border-default" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="px-3 bg-surface-elevated text-foreground-muted">{t('login.divider')}</span>
              </div>
            </div>
          </SocialSignInButtons>

          {step === 'email' && (
            <form onSubmit={handleSendOTP} className="space-y-5">
              <div>
                <label htmlFor="identifier" className="block text-sm font-medium text-foreground-secondary mb-2">
                  {t('login.identifierLabel')}
                </label>
                <input
                  id="identifier"
                  type="text"
                  required
                  value={identifier}
                  autoComplete="username"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  onChange={e => setIdentifier(e.target.value)}
                  className="ui-input w-full px-4 py-3 border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                  placeholder={abroad ? t('login.identifierPlaceholderIntl') : t('login.identifierPlaceholder')}
                />
              </div>

              {/* Inline channel selector */}
              <div>
                <p className="text-sm font-medium text-foreground-secondary mb-2">{t('login.sendVia')}</p>
                <div className="flex flex-wrap gap-2">
                  {channelOptions.map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSelectedChannel(opt.id)}
                      aria-pressed={selectedChannel === opt.id}
                      className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border-2 text-sm font-medium transition-colors ${
                        selectedChannel === opt.id
                          ? 'border-accent-500 bg-accent-50 dark:bg-accent-950/20 text-accent-600 dark:text-accent-400'
                          : 'border-border-secondary bg-surface text-foreground-secondary hover:border-accent-400 hover:text-foreground'
                      }`}
                    >
                      <span className="shrink-0">{opt.icon}</span>
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Conditional phone input — only when identifying by email and delivering via SMS/WhatsApp */}
              {!identifierIsPhone && (selectedChannel === 'sms' || selectedChannel === 'whatsapp') && (
                <div>
                  <label htmlFor="login-phone" className="block text-sm font-medium text-foreground-secondary mb-2">
                    {t('login.mobileLabel')}
                  </label>
                  <div className="flex">
                    <span className="ui-addon inline-flex items-center px-4 py-3 border border-e-0 border-border-secondary rounded-s-lg bg-surface-secondary text-foreground-secondary text-sm font-medium">
                      +91
                    </span>
                    <input
                      id="login-phone"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel-national"
                      aria-invalid={loginPhone.length > 0 && loginPhone.length !== 10}
                      aria-describedby={loginPhone.length > 0 && loginPhone.length !== 10 ? 'login-phone-error' : undefined}
                      value={loginPhone}
                      onChange={e => {
                        const d = e.target.value.replace(/\D/g, '')
                        setLoginPhone(storedPhone(d, storeCountry) ?? d.slice(0, 10))
                      }}
                      className="ui-input w-full px-4 py-3 border border-border-secondary rounded-e-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                      placeholder={t('login.mobilePlaceholder')}
                      autoFocus
                    />
                  </div>
                  {loginPhone.length > 0 && loginPhone.length !== 10 && (
                    <p id="login-phone-error" role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{t('phone.invalidPhone')}</p>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={formBusy}
                className="ui-btn w-full bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
              >
                {formBusy ? (
                  <>
                    <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full me-2" />
                    {t('login.sendingOtp')}
                  </>
                ) : (
                  t('login.continue')
                )}
              </button>
            </form>
          )}

          {step === 'otp' && (
            <form onSubmit={handleLogin} className="space-y-6">
              <div className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4 mb-4">
                <p className="text-sm text-blue-800 dark:text-blue-300 [overflow-wrap:anywhere]">
                  {channel === 'email' && t.rich('login.sentCode', { destination: email, b: chunks => <strong>{chunks}</strong> })}
                  {channel === 'sms' &&
                    t.rich('login.sentSms', { last4: loginPhone.slice(-4), b: chunks => <strong>{chunks}</strong> })}
                  {channel === 'whatsapp' &&
                    t.rich('login.sentWhatsapp', { last4: loginPhone.slice(-4), b: chunks => <strong>{chunks}</strong> })}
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
                  className={`ui-input w-full px-4 py-3 border rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-accent-500 text-center text-2xl tracking-widest transition-all ${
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
                    setStep('email')
                    setOtp('')
                    submittedOtpRef.current = ''
                  }}
                  className="relative hit-44 text-foreground-secondary hover:text-foreground"
                >
                  {t('login.changeChannel')}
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
              )}
              <button
                type="submit"
                disabled={otp.length !== 6 || formBusy || (requiresPolicy && !policyAccepted)}
                className="ui-btn w-full bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
              >
                {formBusy ? (
                  <>
                    <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full me-2" />
                    {t('login.loggingIn')}
                  </>
                ) : (
                  t('login.submit')
                )}
              </button>
            </form>
          )}

          <div className="mt-6 text-center text-sm text-foreground-secondary">
            {t.rich('login.noAccount', {
              link: chunks => (
                <LocaleLink
                  href={`/signup${redirect !== '/' ? `?redirect=${encodeURIComponent(redirect)}` : ''}`}
                  className="relative hit-44 text-accent-600 dark:text-accent-400 hover:text-accent-700 font-medium"
                >
                  {chunks}
                </LocaleLink>
              ),
            })}
          </div>
        </div>
        <LanguageSwitcher showLabel className="mt-4 flex justify-center" />
      </div>

      {showPhoneModal && (
        <PhoneVerifyModal
          requiresPolicy={phoneRequiresPolicy}
          title={phoneRequiresPolicy ? t('login.almostThere') : undefined}
          onVerified={() => {
            setShowPhoneModal(false)
            go(redirect)
          }}
          onCancel={() => {
            setShowPhoneModal(false)
            logout()
          }}
        />
      )}
    </div>
  )
}
