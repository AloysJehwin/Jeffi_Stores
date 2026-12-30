import { useEffect, useRef, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useTranslations } from 'use-intl'
import { googleSignInIdToken, GOOGLE_WEB_CLIENT_ID, requestOtp, verifyEmailOtp } from '../../src/api/auth'
import { lookupPincode } from '../../src/api/addresses'
import { businessGoogle, businessGoogleComplete, businessSignup, type BusinessDetails } from '../../src/api/business'
import { errorCode } from '../../src/api/client'
import { useStoreConfig } from '../../src/hooks/useStoreConfig'
import { showToast } from '../../src/stores/toastStore'
import { useAuthStore } from '../../src/stores/authStore'
import { AuthScreen, GoogleRow, TermsNote } from '../../src/components/account/AuthScreen'
import { DobInput, dobAccepted, isValidDob, PolicyConsent, useDobOptional } from '../../src/components/account/ui'
import { IntlAddressFields, intlAddressReady } from '../../src/components/account/AddressSheet'
import { addressFormat } from '../../../../infra/shared/store-core/src/lib/shared/address-formats'
import { countryLine, localityLine } from '../../src/lib/addressLines'
import { e164, phoneErrorKey, phoneOk } from '../../src/lib/storePhone'
import { useStoreRegion } from '../../src/stores/regionStore'
import { useLeaveIfSignedIn } from '../../src/components/account/hooks'
import { finishSignIn, getPendingGoogle, setPendingGoogle } from '../../src/components/account/authFlow'
import PhoneVerifyModal from '../../src/components/account/PhoneVerifyModal'
import { Button, FieldError, Notice, OtpField, PhoneField, SelectField, Text, TextButton, TextField, type FieldRef } from '../../src/ui'

// Same flow as controller-service app/(business)/business/signup/page.tsx: email → OTP → business details
// (Google skips to the details). The account starts pending; an admin approves it.

// `value` goes to the API as is; `key` picks the label shown. i18n-keys: mobile.auth.industries.*
const INDUSTRIES = [
  { value: 'Manufacturing', key: 'manufacturing' },
  { value: 'Construction', key: 'construction' },
  { value: 'Solar & Renewable Energy', key: 'solar' },
  { value: 'Electronics & Electrical', key: 'electronics' },
  { value: 'Retail & Distribution', key: 'retail' },
  { value: 'Engineering & Fabrication', key: 'engineering' },
  { value: 'Agriculture', key: 'agriculture' },
  { value: 'Education', key: 'education' },
  { value: 'Government', key: 'government' },
  { value: 'Healthcare', key: 'healthcare' },
  { value: 'IT & Technology', key: 'it' },
  { value: 'Other', key: 'other' },
]

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/

type Step = 'email' | 'otp' | 'details'

export default function BusinessSignupScreen() {
  const router = useRouter()
  const tr = useTranslations('mobile.auth')
  const shared = useTranslations('mobile.accountShared')
  const common = useTranslations('common')
  useLeaveIfSignedIn('business')
  const params = useLocalSearchParams<{ email?: string; google?: string }>()
  const storeName = useStoreConfig().identity.name || 'Jeffi Stores'
  // Abroad: an optional tax ID for the GSTIN, the country's own address fields, a whole number; Europe may skip the birth date.
  const { country, isIndia } = useStoreRegion()
  const ti = useTranslations('mobile.addresses.intl')
  const dobOptional = useDobOptional()

  const [step, setStep] = useState<Step>('email')
  const [email, setEmail] = useState(params.email || '')
  const [otp, setOtp] = useState('')
  const [policyAccepted, setPolicyAccepted] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [shake, setShake] = useState(0)
  const [isLoading, setIsLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [error, setError] = useState('')
  const [googleIdToken, setGoogleIdToken] = useState('')
  const [showPhoneVerify, setShowPhoneVerify] = useState(false)
  const otpRef = useRef<FieldRef>(null)
  const submittedOtp = useRef('')

  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [phone, setPhone] = useState('')
  const [dob, setDob] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [gstNumber, setGstNumber] = useState('')
  const [industry, setIndustry] = useState('')
  const [addressLine1, setAddressLine1] = useState('')
  const [addressLine2, setAddressLine2] = useState('')
  const [landmark, setLandmark] = useState('')
  const [pinCode, setPinCode] = useState('')
  const [pinState, setPinState] = useState<'idle' | 'loading' | 'found' | 'error'>('idle')
  const [localities, setLocalities] = useState<string[]>([])
  const [locality, setLocality] = useState('')
  const [city, setCity] = useState('')
  const [addrState, setAddrState] = useState('')
  const pinTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (params.google !== '1') return
    const pending = getPendingGoogle()
    if (!pending) return setError(tr('errors.googleExpired'))
    setGoogleIdToken(pending.idToken)
    setEmail(pending.profile.email || '')
    setFirstName(pending.profile.firstName || '')
    setLastName(pending.profile.lastName || '')
    setStep('details')
  }, [params.google])

  useEffect(() => {
    if (resendCooldown <= 0) return
    const id = setTimeout(() => setResendCooldown(c => c - 1), 1000)
    return () => clearTimeout(id)
  }, [resendCooldown])

  const toPending = () => router.replace({ pathname: '/business/pending', params: { status: 'pending', applied: '1' } })
  const alreadyRegistered = () =>
    router.replace({ pathname: '/(auth)/business-login', params: { email, notice: 'already_registered' } })

  function handlePin(val: string) {
    const digits = val.replace(/\D/g, '').slice(0, 6)
    setPinCode(digits)
    if (pinTimer.current) clearTimeout(pinTimer.current)
    if (digits.length < 6) {
      setPinState('idle')
      setLocalities([])
      setLocality('')
      setCity('')
      setAddrState('')
      return
    }
    pinTimer.current = setTimeout(async () => {
      setPinState('loading')
      try {
        const data = await lookupPincode(digits)
        const offices = (data.postOffices || []).filter(Boolean)
        setCity(data.district || '')
        setAddrState(data.state || '')
        setLocalities(offices)
        setLocality(offices[0] || '')
        setPinState('found')
      } catch {
        setPinState('error')
        setLocalities([])
        setLocality('')
      }
    }, 400)
  }

  async function sendCode(isResend: boolean) {
    const res = await requestOtp({ email: email.trim(), channel: 'email', isSignup: true, userType: 'business' })
    if (!res.ok) {
      if (res.status === 429 && typeof res.data.retryAfter === 'number') {
        setResendCooldown(res.data.retryAfter)
        if (!isResend) setStep('otp')
      }
      if (res.data.userExists) {
        alreadyRegistered()
        return null
      }
      throw new Error(res.data.error || (isResend ? tr('errors.resendFailed') : tr('errors.sendCodeFailed')))
    }
    return res.data
  }

  async function handleSendOtp() {
    setError('')
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError(common('validation.email'))
    setIsLoading(true)
    try {
      const data = await sendCode(false)
      if (!data) return
      setStep('otp')
      setResendCooldown(typeof data.nextCooldown === 'number' ? data.nextCooldown : 30)
    } catch (err: any) {
      setError(err?.message || tr('errors.sendCodeFailed'))
    } finally {
      setIsLoading(false)
    }
  }

  async function handleResend() {
    setError('')
    setOtp('')
    submittedOtp.current = ''
    setIsLoading(true)
    try {
      const data = await sendCode(true)
      if (!data) return
      setResendCooldown(typeof data.nextCooldown === 'number' ? data.nextCooldown : 60)
      showToast(tr('newCodeSent'), 'success')
      setTimeout(() => otpRef.current?.focus(), 0)
    } catch (err: any) {
      setError(err?.message || tr('errors.resendFailed'))
    } finally {
      setIsLoading(false)
    }
  }

  async function verifyOtp(value: string) {
    if (submittedOtp.current === value || !policyAccepted) return
    submittedOtp.current = value
    setError('')
    setIsLoading(true)
    try {
      const res = await verifyEmailOtp(email.trim(), value)
      if (!res.ok) throw new Error(res.data.error || tr('errors.invalidCode'))
      setStep('details')
    } catch (err: any) {
      setError(err?.message || tr('errors.invalidCodeRetry'))
      setShake(n => n + 1)
      setOtp('')
      submittedOtp.current = ''
      setTimeout(() => otpRef.current?.focus(), 0)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    if (step !== 'otp' || otp.length !== 6 || isLoading || !policyAccepted) return
    verifyOtp(otp)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otp, step, isLoading, policyAccepted])

  async function handleGoogle() {
    setError('')
    setGoogleLoading(true)
    try {
      const idToken = await googleSignInIdToken()
      if (!idToken) return
      const res = await businessGoogle(idToken)
      if (!res.ok) throw new Error(res.data.error || tr('errors.googleFailed'))
      const data = res.data
      if (data.newUser && data.profile) {
        setGoogleIdToken(idToken)
        setEmail(data.profile.email || '')
        setFirstName(data.profile.firstName || '')
        setLastName(data.profile.lastName || '')
        setStep('details')
        return
      }
      // Already applied with this Google account.
      if (data.approvalStatus !== 'approved' || !data.user || !data.token) {
        router.replace({ pathname: '/business/pending', params: { status: data.approvalStatus || 'pending' } })
        return
      }
      await finishSignIn(data.user, data.token, 'business')
      router.replace('/(tabs)')
    } catch (err: any) {
      setError(err?.message || tr('errors.googleFailed'))
    } finally {
      setGoogleLoading(false)
    }
  }

  async function handleDetails() {
    setError('')
    const gst = gstNumber.trim().toUpperCase()
    if (!firstName.trim()) return setError(shared('errors.firstNameRequired'))
    if (!phoneOk(phone)) return setError(shared(phoneErrorKey()))
    if (!dobAccepted(dob)) return setError(shared('errors.invalidDob'))
    if (!companyName.trim()) return setError(tr('business.errors.companyRequired'))
    if (isIndia && !GSTIN.test(gst)) return setError(tr('business.errors.gstRequired'))
    if (!industry) return setError(tr('business.errors.industryRequired'))
    if (!addressLine1.trim()) return setError(tr('business.errors.addressRequired'))
    if (isIndia && pinCode.length !== 6) return setError(tr('business.errors.pinInvalid'))
    if (isIndia && (!city.trim() || !addrState.trim())) return setError(tr('business.errors.cityState'))
    if (!isIndia && !intlAddressReady({ address_line1: addressLine1, address_line2: addressLine2, city, state: addrState, postal_code: pinCode }, country)) {
      return setError(tr('business.errors.addressRequired'))
    }
    if (googleIdToken && !policyAccepted) return setError(shared('errors.acceptPolicies'))

    const details: BusinessDetails = {
      firstName: firstName.trim(),
      lastName: lastName.trim() || undefined,
      phone: isIndia ? (googleIdToken ? `+91${phone}` : phone) : e164(phone),
      dateOfBirth: dob,
      companyName: companyName.trim(),
      gstNumber: gst,
      businessAddress: (isIndia
        ? [addressLine1, locality, landmark, city, addrState, pinCode]
        : [addressLine1, addressLine2, localityLine({ city, state: addrState, postal_code: pinCode }, country), countryLine(country)]
      )
        .map(s => s.trim())
        .filter(Boolean)
        .join(', '),
      industry,
    }
    setIsLoading(true)
    try {
      if (googleIdToken) {
        const res = await businessGoogleComplete({ ...details, idToken: googleIdToken })
        if (!res.ok) {
          if (errorCode(res.data) === 'ACCOUNT_EXISTS' || res.status === 409) return alreadyRegistered()
          throw new Error(res.data.error || tr('errors.signUpFailed'))
        }
        setPendingGoogle(null)
        // The web confirms the new number before showing the pending page; that needs the new session.
        if (res.data.user && res.data.token) {
          await finishSignIn(res.data.user, res.data.token, 'business')
          setShowPhoneVerify(true)
        } else toPending()
        return
      }
      const res = await businessSignup({ ...details, email: email.trim() })
      if (!res.ok) {
        // The server's code, else a 409 as on the Google path; the message itself is in the shopper's language.
        if (errorCode(res.data) === 'ACCOUNT_EXISTS' || res.status === 409) return alreadyRegistered()
        throw new Error(res.data.error || tr('errors.signUpFailed'))
      }
      toPending()
    } catch (err: any) {
      setError(err?.message || tr('errors.signUpFailed'))
    } finally {
      setIsLoading(false)
    }
  }

  // A pending application has nothing to use yet; its session ends once the phone is confirmed.
  async function finishGoogle() {
    setShowPhoneVerify(false)
    await useAuthStore.getState().clearAuth()
    toPending()
  }

  const title = step === 'otp' ? tr('enterCode') : step === 'details' ? tr('business.detailsTitle') : tr('business.applyTitle')
  const subtitle =
    step === 'otp'
      ? tr('codeSent', { destination: email.trim() })
      : step === 'details'
        ? tr('business.detailsSubtitle')
        : tr('business.applySubtitle', { store: storeName })
  const industries = INDUSTRIES.map(i => ({ value: i.value, label: tr(`industries.${i.key}`) }))

  return (
    <AuthScreen title={title} subtitle={subtitle}>
      {step === 'email' && (
        <View className="gap-4">
          <TextField
            label={tr('business.email')}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            placeholder="you@company.com"
            autoFocus={!params.email}
            returnKeyType="done"
            onSubmitEditing={handleSendOtp}
          />
          <FieldError message={error} />
          <Button label={common('actions.continue')} loadingLabel={tr('sendingCode')} loading={isLoading} onPress={handleSendOtp} />
          {!!GOOGLE_WEB_CLIENT_ID && <GoogleRow label={tr('signUpGoogle')} loading={googleLoading} onPress={handleGoogle} />}
          <Text className="text-center text-sm text-foreground-secondary">
            {tr.rich('business.alreadyApplied', {
              link: chunks => (
                <Text
                  accessibilityRole="link"
                  className="font-semibold text-accent-600 dark:text-accent-400"
                  onPress={() => router.replace({ pathname: '/(auth)/business-login', params: email.trim() ? { email: email.trim() } : {} })}
                >
                  {chunks}
                </Text>
              ),
            })}
          </Text>
          <TermsNote />
        </View>
      )}

      {step === 'otp' && (
        <View className="gap-5">
          <View>
            <OtpField value={otp} onChange={setOtp} inputRef={otpRef} shake={shake} />
            <FieldError message={error} />
          </View>
          <View className="flex-row items-center justify-between">
            <TextButton
              label={resendCooldown > 0 ? tr('resendIn', { seconds: resendCooldown }) : tr('resend')}
              tone={resendCooldown > 0 || isLoading ? 'muted' : 'accent'}
              onPress={() => {
                if (!isLoading && resendCooldown <= 0) handleResend()
              }}
            />
            <TextButton
              label={tr('changeEmail')}
              tone="muted"
              onPress={() => {
                setOtp('')
                setError('')
                setStep('email')
              }}
            />
          </View>
          <PolicyConsent checked={policyAccepted} onChange={setPolicyAccepted} />
          <Button
            label={tr('verify')}
            loadingLabel={tr('verifying')}
            loading={isLoading}
            disabled={otp.length !== 6 || !policyAccepted}
            onPress={() => otp.length === 6 && verifyOtp(otp)}
          />
        </View>
      )}

      {step === 'details' && (
        <View className="gap-4">
          {!!googleIdToken && (
            <Notice>
              <Text className="text-sm leading-5 text-accent-800 dark:text-accent-200">
                {tr.rich('business.noBusinessAccount', { email, b: (chunks: ReactNode) => <Text className="font-bold">{chunks}</Text> })}
              </Text>
            </Notice>
          )}
          <View className="flex-row gap-3">
            <TextField label={tr('firstName')} required containerClassName="flex-1" value={firstName} onChangeText={setFirstName} autoCapitalize="words" autoComplete="given-name" />
            <TextField label={tr('lastName')} containerClassName="flex-1" value={lastName} onChangeText={setLastName} autoCapitalize="words" autoComplete="family-name" />
          </View>
          <PhoneField
            label={tr('mobileNumber')}
            required
            value={phone}
            onChange={setPhone}
            placeholder={tr('mobileNumber')}
            keyboardType="number-pad"
            error={phone.length > 0 && !phoneOk(phone) ? shared(phoneErrorKey()) : null}
          />
          <DobInput
            label={dobOptional ? tr('dateOfBirthOptional') : tr('dateOfBirth')}
            required={!dobOptional}
            value={dob}
            onChange={setDob}
            placeholder={tr('selectDob')}
            error={dob.length > 0 && !isValidDob(dob) ? shared('errors.invalidDob') : null}
          />
          <TextField label={tr('business.companyName')} required value={companyName} onChangeText={setCompanyName} autoCapitalize="words" autoComplete="organization" />
          {isIndia ? (
          <TextField
            label={tr('business.gstNumber')}
            required
            value={gstNumber}
            onChangeText={v => setGstNumber(v.toUpperCase().replace(/\s/g, ''))}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={15}
            placeholder="22AAAAA0000A1Z5"
            error={gstNumber.length === 15 && !GSTIN.test(gstNumber) ? tr('business.gstInvalid') : null}
          />
          ) : (
            <TextField
              label={tr('business.taxId')}
              value={gstNumber}
              onChangeText={setGstNumber}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={50}
              placeholder={tr('business.taxIdPlaceholder')}
            />
          )}
          <SelectField label={tr('business.industry')} required value={industry} options={industries} onChange={setIndustry} placeholder={tr('business.selectIndustry')} sheetTitle={tr('business.industry')} />
          <TextField
            label={tr('business.address')}
            required
            value={addressLine1}
            onChangeText={setAddressLine1}
            placeholder={isIndia ? tr('business.addressPlaceholder') : ti('line1Placeholder')}
            autoComplete="street-address"
          />
          {isIndia ? (
            <>
          <View className="flex-row gap-3">
            <TextField
              label={tr('business.pinCode')}
              required
              containerClassName="flex-1"
              value={pinCode}
              onChangeText={handlePin}
              keyboardType="number-pad"
              maxLength={6}
              helper={pinState === 'loading' ? tr('business.lookingUp') : undefined}
              error={pinState === 'error' ? tr('business.pinNotFound') : null}
            />
            <TextField label={tr('business.landmark')} containerClassName="flex-1" value={landmark} onChangeText={setLandmark} />
          </View>
          {localities.length > 1 && (
            <SelectField label={tr('business.locality')} value={locality} options={localities.map(l => ({ value: l, label: l }))} onChange={setLocality} sheetTitle={tr('business.locality')} />
          )}
          <View className="flex-row gap-3">
            <TextField label={tr('business.city')} required containerClassName="flex-1" value={city} onChangeText={setCity} editable={pinState !== 'found' || !city} />
            <TextField label={tr('business.state')} required containerClassName="flex-1" value={addrState} onChangeText={setAddrState} editable={pinState !== 'found' || !addrState} />
          </View>
            </>
          ) : (
            <IntlAddressFields
              format={addressFormat(country)}
              value={{ address_line2: addressLine2, city, state: addrState, postal_code: pinCode }}
              onChange={patch => {
                if (patch.address_line2 !== undefined) setAddressLine2(patch.address_line2)
                if (patch.city !== undefined) setCity(patch.city)
                if (patch.state !== undefined) setAddrState(patch.state)
                if (patch.postal_code !== undefined) setPinCode(patch.postal_code)
              }}
            />
          )}
          {!!googleIdToken && <PolicyConsent checked={policyAccepted} onChange={setPolicyAccepted} />}
          <FieldError message={error} />
          <Button label={tr('business.submit')} loadingLabel={tr('business.submitting')} loading={isLoading} onPress={handleDetails} />
        </View>
      )}

      {showPhoneVerify && <PhoneVerifyModal requiresPolicy={false} onVerified={finishGoogle} onCancel={finishGoogle} />}
    </AuthScreen>
  )
}
