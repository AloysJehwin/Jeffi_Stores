import { useEffect, useRef, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useTranslations } from 'use-intl'
import { loginWithOtp, requestOtp, type OtpChannel } from '../../src/api/auth'
import { updateProfile } from '../../src/api/account'
import { businessLogin } from '../../src/api/business'
import { showToast } from '../../src/stores/toastStore'
import { useStoreIsIndia } from '../../src/stores/regionStore'
import { AuthScreen } from '../../src/components/account/AuthScreen'
import { Button, FieldError, OtpField, Text, TextButton, type FieldRef } from '../../src/ui'
import { PolicyConsent } from '../../src/components/account/ui'
import { finishSignIn } from '../../src/components/account/authFlow'
import { useLeaveAuth } from '../../src/components/account/hooks'

// The code step of controller-service app/(auth)/login/page.tsx, and of the business sign-in (portal=business).

export default function OtpScreen() {
  const router = useRouter()
  const tr = useTranslations('mobile.auth')
  const done = useLeaveAuth()
  const india = useStoreIsIndia()
  const params = useLocalSearchParams<{
    email: string
    channel?: string
    phone?: string
    portal?: string
    requiresPolicy?: string
    cooldown?: string
    error?: string
  }>()
  const business = params.portal === 'business'
  const email = params.email
  const channel = (params.channel as OtpChannel) || 'email'
  const loginPhone = params.phone || ''
  const requiresPolicy = params.requiresPolicy === '1'

  const [otp, setOtp] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState(params.error || '')
  const [shake, setShake] = useState(0)
  const [policyAccepted, setPolicyAccepted] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(Number(params.cooldown) || 0)
  const inputRef = useRef<FieldRef>(null)
  const submittedRef = useRef('')

  useEffect(() => {
    if (resendCooldown <= 0) return
    const id = setTimeout(() => setResendCooldown(c => c - 1), 1000)
    return () => clearTimeout(id)
  }, [resendCooldown])

  const submitLogin = async (otpValue: string) => {
    if (submittedRef.current === otpValue) return
    if (requiresPolicy && !policyAccepted) return
    submittedRef.current = otpValue
    setError('')
    setIsLoading(true)
    try {
      if (business) {
        await submitBusinessLogin(otpValue)
        return
      }
      const result = await loginWithOtp(email, otpValue, requiresPolicy ? { policiesAccepted: policyAccepted } : {})
      if (result.isNewUser) {
        router.replace({ pathname: '/(auth)/signup', params: { email, from: 'login' } })
        return
      }
      if (!result.user) throw new Error(tr('errors.loginFailed'))
      await finishSignIn(result.user, result.token)
      // Channel preference (+ phone for SMS/WhatsApp), non-blocking like the web. Abroad the shop's account page sets it.
      if (india) updateProfile({
        notificationChannel: channel,
        ...(channel !== 'email' && loginPhone.length === 10 ? { phone: loginPhone } : {}),
      }).catch(() => {})
      done()
    } catch (err: any) {
      setError(err?.message || tr('errors.invalidCodeRetry'))
      setShake(n => n + 1)
      setOtp('')
      submittedRef.current = ''
      setTimeout(() => inputRef.current?.focus(), 0)
    } finally {
      setIsLoading(false)
    }
  }

  // /api/business/login: an unknown email applies, a pending or rejected one gets no session.
  const submitBusinessLogin = async (otpValue: string) => {
    const res = await businessLogin({ email, otp: otpValue, policiesAccepted: requiresPolicy ? policyAccepted : undefined })
    const data = res.data
    if (!res.ok) {
      if (data.notBusinessAccount) {
        router.replace({ pathname: '/(auth)/business-signup', params: { email } })
        return
      }
      throw new Error(data.error || tr('errors.loginFailed'))
    }
    if (data.approvalStatus === 'rejected') throw new Error(tr('errors.businessRejected'))
    if (data.approvalStatus !== 'approved' || !data.user || !data.token) {
      router.replace({ pathname: '/business/pending', params: { status: 'pending' } })
      return
    }
    await finishSignIn(data.user, data.token, 'business')
    updateProfile({ notificationChannel: channel }).catch(() => {})
    done()
  }

  useEffect(() => {
    if (otp.length !== 6 || isLoading) return
    if (requiresPolicy && !policyAccepted) return
    submitLogin(otp)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otp, isLoading, requiresPolicy, policyAccepted])

  const handleResend = async () => {
    setError('')
    setOtp('')
    submittedRef.current = ''
    setIsLoading(true)
    try {
      const res = await requestOtp({
        email,
        phone: loginPhone ? `+91${loginPhone}` : undefined,
        channel,
        isSignup: false,
        ...(business ? { userType: 'business' as const } : {}),
      })
      if (!res.ok) {
        if (res.status === 429 && typeof res.data.retryAfter === 'number') setResendCooldown(res.data.retryAfter)
        throw new Error(res.data.error || tr('errors.resendFailed'))
      }
      setResendCooldown(typeof res.data.nextCooldown === 'number' ? res.data.nextCooldown : 60)
      showToast(tr('newCodeSent'), 'success')
      setTimeout(() => inputRef.current?.focus(), 0)
    } catch (err: any) {
      setError(err?.message || tr('errors.resendFailed'))
    } finally {
      setIsLoading(false)
    }
  }

  const subtitle =
    channel === 'email'
      ? tr('codeSent', { destination: email })
      : tr('codeSentPhone', { last4: loginPhone.slice(-4), channel: channel === 'sms' ? 'SMS' : 'WhatsApp' })

  const link = (chunks: ReactNode) => (
    <Text
      accessibilityRole="link"
      className="font-semibold text-accent-600 dark:text-accent-400"
      onPress={() => router.replace(business ? '/(auth)/business-signup' : '/(auth)/signup')}
    >
      {chunks}
    </Text>
  )

  return (
    <AuthScreen title={tr('enterCode')} subtitle={subtitle}>
      <View className="gap-5">
        <View>
          <OtpField value={otp} onChange={setOtp} inputRef={inputRef} shake={shake} />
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
          <TextButton label={channel === 'email' ? tr('changeEmail') : tr('changeNumber')} tone="muted" onPress={() => router.back()} />
        </View>

        {requiresPolicy && <PolicyConsent checked={policyAccepted} onChange={setPolicyAccepted} />}

        <Button
          label={tr('verify')}
          loadingLabel={tr('verifying')}
          loading={isLoading}
          disabled={otp.length !== 6 || (requiresPolicy && !policyAccepted)}
          onPress={() => otp.length === 6 && submitLogin(otp)}
        />

        <Text className="text-center text-sm text-foreground-secondary">
          {business ? tr.rich('otp.newHereBusiness', { link }) : tr.rich('otp.newHere', { link })}
        </Text>
      </View>
    </AuthScreen>
  )
}
