import { useState } from 'react'
import { View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useTranslations } from 'use-intl'
import { googleSignInIdToken, GOOGLE_WEB_CLIENT_ID, requestOtp, type OtpChannel } from '../../src/api/auth'
import { businessGoogle } from '../../src/api/business'
import { AuthScreen, GoogleRow, TermsNote } from '../../src/components/account/AuthScreen'
import { ChannelChips } from '../../src/components/account/ChannelChips'
import { useFeatureFlags, useLeaveAuth, useLeaveIfSignedIn, useSignOut } from '../../src/components/account/hooks'
import { finishSignIn, setPendingGoogle } from '../../src/components/account/authFlow'
import PhoneVerifyModal from '../../src/components/account/PhoneVerifyModal'
import { Button, FieldError, Notice, PhoneField, Text, TextField } from '../../src/ui'
import { useStoreIsIndia } from '../../src/stores/regionStore'

// Same flow as controller-service app/(business)/business/signin/page.tsx: email (+ phone for SMS/WhatsApp) → OTP
// on the shared code screen; Google; an unknown email goes to the business application.

export default function BusinessLoginScreen() {
  const router = useRouter()
  const tr = useTranslations('mobile.auth')
  const shared = useTranslations('mobile.accountShared')
  const common = useTranslations('common')
  useLeaveIfSignedIn('business')
  const params = useLocalSearchParams<{ email?: string; notice?: string }>()
  const flags = useFeatureFlags()
  const signOut = useSignOut()
  const done = useLeaveAuth()

  const isIndia = useStoreIsIndia()
  // SMS and WhatsApp reach only Indian numbers for now: a store abroad sends the code by email, as the web does.
  const channels = (['email', 'sms', 'whatsapp'] as const).filter(
    c => c === 'email' || (isIndia && ((c === 'sms' && flags.smsEnabled) || (c === 'whatsapp' && flags.whatsappEnabled)))
  )

  const [email, setEmail] = useState(params.email || '')
  const [phone, setPhone] = useState('')
  const [channel, setChannel] = useState<OtpChannel>('email')
  const [isLoading, setIsLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [error, setError] = useState('')
  const [phoneModal, setPhoneModal] = useState<{ requiresPolicy: boolean } | null>(null)

  async function handleContinue() {
    setError('')
    const address = email.trim()
    if (!/^\S+@\S+\.\S+$/.test(address)) return setError(common('validation.email'))
    if (channel !== 'email' && phone.length !== 10) return setError(shared('errors.invalidMobile'))
    setIsLoading(true)
    try {
      const res = await requestOtp({
        email: address,
        ...(channel !== 'email' ? { phone: `+91${phone}` } : {}),
        channel,
        isSignup: false,
        userType: 'business',
      })
      const data = res.data
      if (!res.ok) {
        if (res.status === 429 && typeof data.retryAfter === 'number') {
          router.push({
            pathname: '/(auth)/otp',
            params: { email: address.toLowerCase(), channel, phone, portal: 'business', cooldown: String(data.retryAfter), error: data.error || '' },
          })
          return
        }
        if (data.userNotFound) {
          router.replace({ pathname: '/(auth)/business-signup', params: { email: address } })
          return
        }
        throw new Error(data.error || shared('errors.sendOtpFailed'))
      }
      router.push({
        pathname: '/(auth)/otp',
        params: {
          email: address,
          channel,
          phone: channel !== 'email' ? phone : '',
          portal: 'business',
          requiresPolicy: data.requiresPolicyAcceptance ? '1' : '0',
          cooldown: String(typeof data.nextCooldown === 'number' ? data.nextCooldown : 30),
        },
      })
    } catch (err: any) {
      setError(err?.message || shared('errors.sendOtpFailed'))
    } finally {
      setIsLoading(false)
    }
  }

  async function handleGoogle() {
    setError('')
    setGoogleLoading(true)
    try {
      const idToken = await googleSignInIdToken()
      if (!idToken) return
      const res = await businessGoogle(idToken)
      const data = res.data
      if (!res.ok) throw new Error(data.error || tr('errors.googleFailed'))
      if (data.newUser && data.profile) {
        setPendingGoogle({ idToken, profile: data.profile })
        router.replace({ pathname: '/(auth)/business-signup', params: { google: '1' } })
        return
      }
      if (data.approvalStatus !== 'approved' || !data.user || !data.token) {
        router.replace({ pathname: '/business/pending', params: { status: data.approvalStatus || 'pending' } })
        return
      }
      const user = await finishSignIn(data.user, data.token, 'business')
      const needsPolicy = !!user.requiresPolicyAcceptance
      if (!user.phone || needsPolicy) setPhoneModal({ requiresPolicy: needsPolicy })
      else done()
    } catch (err: any) {
      setError(err?.message || tr('errors.googleFailed'))
    } finally {
      setGoogleLoading(false)
    }
  }

  return (
    <AuthScreen title={tr('business.signInTitle')} subtitle={tr('business.signInSubtitle')}>
      {params.notice === 'already_registered' && (
        <Notice className="mb-4">{tr('business.alreadyRegistered')}</Notice>
      )}
      <View className="gap-4">
        <TextField
          label={tr('business.email')}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          placeholder="you@company.com"
          autoFocus={!params.email}
          returnKeyType="done"
          onSubmitEditing={handleContinue}
        />
        {channels.length > 1 && <ChannelChips label={tr('getCodeOn')} options={channels} value={channel} onChange={setChannel} />}
        {channel !== 'email' && (
          <PhoneField
            label={tr('business.registeredMobile')}
            value={phone}
            onChange={setPhone}
            placeholder={tr('mobileNumber')}
            keyboardType="number-pad"
            returnKeyType="done"
            onSubmitEditing={handleContinue}
          />
        )}

        <FieldError message={error} />
        <Button label={common('actions.continue')} loadingLabel={tr('sendingCode')} loading={isLoading} onPress={handleContinue} />

        {!!GOOGLE_WEB_CLIENT_ID && <GoogleRow label={tr('continueGoogle')} loading={googleLoading} onPress={handleGoogle} />}

        <Text className="text-center text-sm text-foreground-secondary">
          {tr.rich('business.newBusiness', {
            link: chunks => (
              <Text
                accessibilityRole="link"
                className="font-semibold text-accent-600 dark:text-accent-400"
                onPress={() => router.replace({ pathname: '/(auth)/business-signup', params: email.trim() ? { email: email.trim() } : {} })}
              >
                {chunks}
              </Text>
            ),
          })}
        </Text>
        <Text className="text-center text-sm text-foreground-secondary">
          {tr.rich('business.shopping', {
            link: chunks => (
              <Text accessibilityRole="link" className="font-semibold text-accent-600 dark:text-accent-400" onPress={() => router.replace('/(auth)/login')}>
                {chunks}
              </Text>
            ),
          })}
        </Text>
        <TermsNote />
      </View>

      {phoneModal && (
        <PhoneVerifyModal
          requiresPolicy={phoneModal.requiresPolicy}
          title={phoneModal.requiresPolicy ? tr('almostThere') : undefined}
          onVerified={() => {
            setPhoneModal(null)
            done()
          }}
          onCancel={() => {
            setPhoneModal(null)
            signOut()
          }}
        />
      )}
    </AuthScreen>
  )
}
