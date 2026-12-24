import { useEffect, useRef, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'use-intl'
import {
  googleAuth,
  googleComplete,
  googleSignInIdToken,
  GOOGLE_WEB_CLIENT_ID,
  requestOtp,
  signup,
  verifyEmailOtp,
  type OtpChannel,
} from '../../src/api/auth'
import { referralLookup } from '../../src/api/account'
import { useStoreConfig } from '../../src/hooks/useStoreConfig'
import { showToast } from '../../src/stores/toastStore'
import { AuthScreen, GoogleRow, TermsNote } from '../../src/components/account/AuthScreen'
import { ChannelChips } from '../../src/components/account/ChannelChips'
import { DobInput, dobAccepted, isValidDob, PolicyConsent, useDobOptional } from '../../src/components/account/ui'
import { e164, phoneErrorKey, phoneOk } from '../../src/lib/storePhone'
import { useFeatureFlags, useLeaveAuth, useSignOut, useLeaveIfSignedIn } from '../../src/components/account/hooks'
import { finishSignIn, getPendingGoogle, setPendingGoogle } from '../../src/components/account/authFlow'
import PhoneVerifyModal from '../../src/components/account/PhoneVerifyModal'
import { Button, FieldError, Notice, OtpField, PhoneField, Text, TextButton, TextField, type FieldRef } from '../../src/ui'
import { useStoreIsIndia } from '../../src/stores/regionStore'

// Same flow as controller-service app/(auth)/signup/page.tsx (details → OTP → account; Google completes
// with phone + DOB), in the app's sheet.

export default function SignupScreen() {
  const router = useRouter()
  const tr = useTranslations('mobile.auth')
  const shared = useTranslations('mobile.accountShared')
  const common = useTranslations('common')
  const dobOptional = useDobOptional()
  useLeaveIfSignedIn()
  const params = useLocalSearchParams<{ email?: string; phone?: string; from?: string; google?: string }>()
  const fromLogin = params.from === 'login'
  const prefillEmail = params.email || ''
  const isGoogleMode = params.google === '1'
  const config = useStoreConfig()
  const storeName = config.identity.name || 'Jeffi Stores'
  const flags = useFeatureFlags()
  const signOut = useSignOut()
  const { data: invitedBy } = useQuery({ queryKey: ['referral-lookup'], queryFn: referralLookup, staleTime: 60_000 })

  const isIndia = useStoreIsIndia()
  // SMS and WhatsApp reach only Indian numbers for now: a store abroad sends the code by email, as the web does.
  const channels = (['email', 'sms', 'whatsapp'] as const).filter(
    c => c === 'email' || (isIndia && ((c === 'sms' && flags.smsEnabled) || (c === 'whatsapp' && flags.whatsappEnabled)))
  )

  const [step, setStep] = useState<'details' | 'otp'>('details')
  const [email, setEmail] = useState(prefillEmail)
  const [otp, setOtp] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [phone, setPhone] = useState((params.phone || '').replace(/\D/g, '').slice(-10))
  const [dob, setDob] = useState('')
  const [channel, setChannel] = useState<OtpChannel>('email')
  const [isLoading, setIsLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [error, setError] = useState('')
  const [shake, setShake] = useState(0)
  const [policyAccepted, setPolicyAccepted] = useState(false)
  const [phoneRequiresPolicy, setPhoneRequiresPolicy] = useState(false)
  const [phoneRequiresDob, setPhoneRequiresDob] = useState(false)
  const [showPhoneVerify, setShowPhoneVerify] = useState(false)
  const [googleMode, setGoogleMode] = useState(false)
  const [googleIdToken, setGoogleIdToken] = useState('')
  const otpInputRef = useRef<FieldRef>(null)
  const submittedOtpRef = useRef('')

  useEffect(() => {
    if (!isGoogleMode) return
    const pending = getPendingGoogle()
    if (!pending) {
      setError(tr('errors.googleExpired'))
      return
    }
    setGoogleIdToken(pending.idToken)
    setEmail(pending.profile.email || '')
    setFirstName(pending.profile.firstName || '')
    setLastName(pending.profile.lastName || '')
    setGoogleMode(true)
  }, [isGoogleMode])

  useEffect(() => {
    if (resendCooldown <= 0) return
    const id = setTimeout(() => setResendCooldown(c => c - 1), 1000)
    return () => clearTimeout(id)
  }, [resendCooldown])

  // Back to email when the phone needed for SMS/WhatsApp is cleared.
  useEffect(() => {
    if (phone.length === 0 && (channel === 'sms' || channel === 'whatsapp')) setChannel('email')
  }, [phone, channel])

  const done = useLeaveAuth()

  async function handleGoogle() {
    setError('')
    setGoogleLoading(true)
    try {
      const idToken = await googleSignInIdToken()
      if (!idToken) return
      const result = await googleAuth(idToken)
      if (result.newUser) {
        setGoogleIdToken(idToken)
        setEmail(result.profile.email || '')
        setFirstName(result.profile.firstName || '')
        setLastName(result.profile.lastName || '')
        setGoogleMode(true)
        setStep('details')
        return
      }
      const user = await finishSignIn(result.user, result.token)
      const needsPhone = !user.phone || !user.phoneVerified
      const needsPolicy = !!user.requiresPolicyAcceptance
      const needsDob = !user.dateOfBirth && !dobOptional
      if (needsPhone || needsPolicy || needsDob) {
        setPhoneRequiresPolicy(needsPolicy)
        setPhoneRequiresDob(needsDob)
        setPolicyAccepted(false)
        setShowPhoneVerify(true)
      } else done()
    } catch (err: any) {
      setError(err?.message || tr('errors.generic'))
    } finally {
      setGoogleLoading(false)
    }
  }

  async function handleGoogleSubmit() {
    setError('')
    if (!firstName.trim()) return setError(shared('errors.firstNameRequired'))
    if (!phoneOk(phone)) return setError(shared(phoneErrorKey()))
    if (!dobAccepted(dob)) return setError(shared('errors.invalidDob'))
    if (!policyAccepted) return setError(shared('errors.acceptPolicies'))
    setIsLoading(true)
    try {
      const result = await googleComplete({
        idToken: googleIdToken,
        firstName,
        lastName: lastName || undefined,
        phone: e164(phone),
        dateOfBirth: dob,
      })
      setPendingGoogle(null)
      await finishSignIn(result.user, result.token)
      setPhoneRequiresPolicy(false)
      setPhoneRequiresDob(false)
      setShowPhoneVerify(true)
    } catch (err: any) {
      setError(err?.message || tr('errors.generic'))
    } finally {
      setIsLoading(false)
    }
  }

  async function sendCode(isResend: boolean) {
    const res = await requestOtp({ email, isSignup: true, channel, ...(phoneOk(phone) ? { phone: e164(phone) } : {}) })
    if (!res.ok) {
      if (res.status === 429 && typeof res.data.retryAfter === 'number') {
        setResendCooldown(res.data.retryAfter)
        if (!isResend) setStep('otp')
      }
      throw new Error(res.data.error || (isResend ? tr('errors.resendFailed') : tr('errors.sendCodeFailed')))
    }
    return res.data
  }

  async function handleSendOTP() {
    setError('')
    if (!firstName.trim()) return setError(shared('errors.firstNameRequired'))
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError(common('validation.email'))
    if (phone.length > 0 && !phoneOk(phone)) return setError(shared(phoneErrorKey()))
    if (!dobAccepted(dob)) return setError(shared('errors.invalidDob'))
    setIsLoading(true)
    try {
      const data = await sendCode(false)
      setStep('otp')
      setResendCooldown(typeof data.nextCooldown === 'number' ? data.nextCooldown : 30)
    } catch (err: any) {
      setError(err?.message || tr('errors.generic'))
    } finally {
      setIsLoading(false)
    }
  }

  const submitVerifyAndSignup = async (otpValue: string) => {
    if (submittedOtpRef.current === otpValue) return
    if (!policyAccepted) return
    submittedOtpRef.current = otpValue
    setError('')
    setIsLoading(true)
    try {
      const verify = await verifyEmailOtp(email, otpValue)
      if (!verify.ok) throw new Error(verify.data.error || tr('errors.invalidCode'))
      const result = await signup({
        email,
        otp: otpValue,
        firstName,
        lastName: lastName || undefined,
        phone: phoneOk(phone) ? e164(phone) : undefined,
        dateOfBirth: dob,
      })
      await finishSignIn(result.user, result.token)
      done()
    } catch (err: any) {
      setError(err?.message || tr('errors.generic'))
      setShake(n => n + 1)
      setOtp('')
      submittedOtpRef.current = ''
      setTimeout(() => otpInputRef.current?.focus(), 0)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    if (step !== 'otp' || otp.length !== 6 || isLoading || !policyAccepted) return
    submitVerifyAndSignup(otp)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otp, step, isLoading, policyAccepted])

  const handleResendOTP = async () => {
    setError('')
    setOtp('')
    submittedOtpRef.current = ''
    setIsLoading(true)
    try {
      const data = await sendCode(true)
      setResendCooldown(typeof data.nextCooldown === 'number' ? data.nextCooldown : 60)
      showToast(tr('newCodeSent'), 'success')
      setTimeout(() => otpInputRef.current?.focus(), 0)
    } catch (err: any) {
      setError(err?.message || tr('errors.generic'))
    } finally {
      setIsLoading(false)
    }
  }

  const codeSent = () =>
    channel === 'email'
      ? tr('codeSent', { destination: email })
      : tr('codeSentPhone', { last4: phone.slice(-4), channel: channel === 'sms' ? 'SMS' : 'WhatsApp' })
  const title = step === 'otp' ? tr('enterCode') : googleMode ? tr('almostThere') : tr('signup.title')
  const subtitle = step === 'otp' ? codeSent() : googleMode ? tr('signup.googleSubtitle') : tr('signup.join', { store: storeName })
  const bold = (chunks: ReactNode) => <Text className="font-bold">{chunks}</Text>

  return (
    <AuthScreen title={title} subtitle={subtitle}>
      {step === 'details' && !!invitedBy && <Notice className="mb-4">{tr('signup.invited', { name: invitedBy, store: storeName })}</Notice>}
      {step === 'details' && googleMode && (
        <Notice className="mb-4">
          <Text className="text-sm leading-5 text-accent-800 dark:text-accent-200">
            {tr.rich('signup.noAccountConfirm', { email, b: bold })}
          </Text>
        </Notice>
      )}
      {step === 'details' && !googleMode && fromLogin && (!!prefillEmail || phone.length === 10) && (
        <Notice className="mb-4">
          <Text className="text-sm leading-5 text-accent-800 dark:text-accent-200">
            {tr.rich('signup.noAccountCreate', { identifier: prefillEmail || `+91 ${phone}`, b: bold })}
          </Text>
        </Notice>
      )}

      {step === 'details' && (
        <View className="gap-4">
          <View className="flex-row gap-3">
            <TextField
              label={tr('firstName')}
              containerClassName="flex-1"
              value={firstName}
              onChangeText={setFirstName}
              placeholder={tr('signup.firstPlaceholder')}
              autoCapitalize="words"
              autoComplete="given-name"
              autoFocus={!googleMode}
            />
            <TextField
              label={tr('lastName')}
              containerClassName="flex-1"
              value={lastName}
              onChangeText={setLastName}
              placeholder={tr('signup.lastPlaceholder')}
              autoCapitalize="words"
              autoComplete="family-name"
            />
          </View>
          <TextField
            label={tr('signup.email')}
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            editable={!googleMode}
          />
          <PhoneField
            label={googleMode ? tr('mobileNumber') : tr('mobileOptional')}
            value={phone}
            onChange={setPhone}
            placeholder={tr('mobileNumber')}
            keyboardType="number-pad"
            error={phone.length > 0 && !phoneOk(phone) ? shared(phoneErrorKey()) : null}
          />
          <DobInput
            label={dobOptional ? tr('dateOfBirthOptional') : tr('dateOfBirth')}
            value={dob}
            onChange={setDob}
            placeholder={tr('selectDob')}
            error={dob.length > 0 && !isValidDob(dob) ? shared('errors.invalidDob') : null}
          />

          {!googleMode && channels.length > 1 ? (
            <ChannelChips
              label={tr('signup.sendCodeOn')}
              options={channels}
              value={channel}
              onChange={setChannel}
              isDisabled={c => (c === 'sms' || c === 'whatsapp') && phone.length !== 10}
            />
          ) : null}
          {googleMode ? <PolicyConsent checked={policyAccepted} onChange={setPolicyAccepted} /> : null}

          <FieldError message={error} />
          {googleMode ? (
            <Button
              label={common('actions.continue')}
              loadingLabel={tr('signup.creating')}
              loading={isLoading}
              disabled={!phoneOk(phone) || !dobAccepted(dob) || !policyAccepted}
              onPress={handleGoogleSubmit}
            />
          ) : (
            <Button label={tr('signup.sendCode')} loadingLabel={tr('sendingCode')} loading={isLoading} onPress={handleSendOTP} />
          )}

          {!googleMode && !!GOOGLE_WEB_CLIENT_ID && <GoogleRow label={tr('signUpGoogle')} loading={googleLoading} onPress={handleGoogle} />}
          <TermsNote />
        </View>
      )}

      {step === 'otp' && (
        <View className="gap-5">
          <View>
            <OtpField value={otp} onChange={setOtp} inputRef={otpInputRef} shake={shake} />
            <FieldError message={error} />
          </View>
          <View className="flex-row items-center justify-between">
            <TextButton
              label={resendCooldown > 0 ? tr('resendIn', { seconds: resendCooldown }) : tr('resend')}
              tone={resendCooldown > 0 || isLoading ? 'muted' : 'accent'}
              onPress={() => {
                if (!isLoading && resendCooldown <= 0) handleResendOTP()
              }}
            />
            <TextButton
              label={tr('signup.changeDetails')}
              tone="muted"
              onPress={() => {
                setStep('details')
                setOtp('')
                setError('')
                submittedOtpRef.current = ''
              }}
            />
          </View>
          <PolicyConsent checked={policyAccepted} onChange={setPolicyAccepted} />
          <Button
            label={tr('signup.createAccount')}
            loadingLabel={tr('signup.creating')}
            loading={isLoading}
            disabled={otp.length !== 6 || !policyAccepted}
            onPress={() => otp.length === 6 && submitVerifyAndSignup(otp)}
          />
        </View>
      )}

      <Text className="mt-6 text-center text-sm text-foreground-secondary">
        {tr.rich('signup.haveAccount', {
          link: chunks => (
            <Text accessibilityRole="link" className="font-semibold text-accent-600 dark:text-accent-400" onPress={() => router.replace('/(auth)/login')}>
              {chunks}
            </Text>
          ),
        })}
      </Text>

      {showPhoneVerify && (
        <PhoneVerifyModal
          requiresPolicy={phoneRequiresPolicy}
          requiresDob={phoneRequiresDob}
          initialPhone={googleMode ? phone : ''}
          abandonOnCancel={googleMode}
          title={googleMode ? tr('signup.verifyMobile') : phoneRequiresPolicy || phoneRequiresDob ? tr('almostThere') : undefined}
          onVerified={() => {
            setShowPhoneVerify(false)
            done()
          }}
          onCancel={() => {
            setShowPhoneVerify(false)
            signOut()
          }}
        />
      )}
    </AuthScreen>
  )
}
