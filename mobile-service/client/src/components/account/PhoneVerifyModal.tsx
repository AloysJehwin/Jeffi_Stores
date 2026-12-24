import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'
import { abandonSignup, acceptPolicies, phoneSendOtp, phoneVerifyOtp, updateProfile } from '../../api/account'
import { refreshUser } from './hooks'
import { DobInput, dobAccepted, PolicyConsent, useDobOptional } from './ui'
import { Button, Label, ModalSheet, Notice, OtpField, PhoneField, SheetHeader, Text, TextButton } from '../../ui'
import { toE164 } from '../../lib/phone'
import { phoneErrorKey, phoneOk } from '../../lib/storePhone'
import { useStoreRegion } from '../../stores/regionStore'

// Mirror of controller-service components/visitor/PhoneVerifyModal.tsx, as a sheet. It's a required
// step, so only "Cancel" (or the back button) closes it.

export default function PhoneVerifyModal({
  requiresPolicy = false,
  requiresDob = false,
  title,
  initialPhone = '',
  abandonOnCancel = false,
  onVerified,
  onCancel,
}: {
  requiresPolicy?: boolean
  requiresDob?: boolean
  title?: string
  initialPhone?: string
  abandonOnCancel?: boolean
  onVerified: () => void
  onCancel: () => void
}) {
  const tr = useTranslations('mobile.phoneVerify')
  const shared = useTranslations('mobile.accountShared')
  const region = useStoreRegion()
  const abroad = !region.isIndia
  const dobOptional = useDobOptional()
  const [stage, setStage] = useState<'phone' | 'otp'>('phone')
  // A store abroad holds the number as E.164; an Indian store its 10 digits.
  const [phone, setPhone] = useState(abroad ? (toE164(initialPhone, region.country) ?? '') : initialPhone.replace(/\D/g, '').slice(-10))
  const [otp, setOtp] = useState('')
  const [dob, setDob] = useState('')
  const [policyAccepted, setPolicyAccepted] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [cooldown, setCooldown] = useState(0)
  const [sentVia, setSentVia] = useState<'whatsapp' | 'sms' | 'email'>('whatsapp')

  useEffect(() => {
    if (cooldown <= 0) return
    const id = setTimeout(() => setCooldown(c => c - 1), 1000)
    return () => clearTimeout(id)
  }, [cooldown])

  async function handleCancel() {
    if (abandonOnCancel) await abandonSignup()
    onCancel()
  }

  async function sendOtp() {
    setError('')
    if (!phoneOk(phone)) return setError(shared(phoneErrorKey()))
    if (requiresPolicy && !policyAccepted) return setError(shared('errors.acceptPolicies'))
    if (requiresDob && !dobAccepted(dob)) return setError(shared('errors.invalidDob'))
    setLoading(true)
    try {
      const res = await phoneSendOtp(phone)
      if (!res.ok) {
        if (res.status === 429 && typeof res.data.retryAfter === 'number') setCooldown(res.data.retryAfter)
        throw new Error(res.data.error || shared('errors.sendOtpFailed'))
      }
      setSentVia(res.data.channel === 'sms' || res.data.channel === 'email' ? res.data.channel : 'whatsapp')
      setStage('otp')
      setCooldown(typeof res.data.nextCooldown === 'number' ? res.data.nextCooldown : 30)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  async function verifyOtp() {
    setError('')
    if (otp.length !== 6) return setError(tr('errors.otpLength'))
    setLoading(true)
    try {
      const res = await phoneVerifyOtp(phone, otp)
      if (!res.ok) throw new Error(res.data.error || tr('errors.verifyFailed'))
      if (requiresPolicy && policyAccepted) await acceptPolicies()
      if (requiresDob && dob) await updateProfile({ dateOfBirth: dob }).catch((e: Error) => {
        throw new Error(e.message || tr('errors.dobFailed'))
      })
      await refreshUser()
      onVerified()
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const subtitle = () => {
    if (stage !== 'otp') return requiresPolicy ? tr('subtitleAddPolicy') : tr('subtitleAdd')
    // Abroad the number already carries its code.
    if (abroad) return sentVia === 'email' ? tr('intl.subtitleEmail', { phone }) : sentVia === 'whatsapp' ? tr('intl.subtitleWhatsapp', { phone }) : tr('intl.subtitleSms', { phone })
    if (sentVia === 'email') return tr('subtitleEmail', { phone })
    return sentVia === 'whatsapp' ? tr('subtitleWhatsapp', { phone }) : tr('subtitleSms', { phone })
  }

  return (
    <ModalSheet open onClose={handleCancel} dismissible={false}>
      <SheetHeader title={title || (stage === 'otp' ? tr('verifyTitle') : tr('addTitle'))} subtitle={subtitle()} />

      {!!error && (
        <Notice tone="danger" className="mb-4">
          {error}
        </Notice>
      )}

      {stage === 'phone' ? (
        <View className="gap-4">
          <PhoneField
            label={tr('mobileNumber')}
            required
            value={phone}
            onChange={setPhone}
            autoFocus
            error={phone.length > 0 && !phoneOk(phone) ? shared(phoneErrorKey()) : null}
          />
          {requiresDob && (
            <DobInput label={dobOptional ? tr('intl.dateOfBirthOptional') : tr('dateOfBirth')} required={!dobOptional} value={dob} onChange={setDob} />
          )}
          {requiresPolicy && <PolicyConsent checked={policyAccepted} onChange={setPolicyAccepted} />}
          <Button
            label={tr('sendOtp')}
            loadingLabel={tr('sending')}
            loading={loading}
            disabled={!phoneOk(phone) || (requiresPolicy && !policyAccepted) || (requiresDob && !dobAccepted(dob))}
            onPress={sendOtp}
          />
        </View>
      ) : (
        <View className="gap-4">
          <View>
            <Label required>{tr('enterOtp')}</Label>
            <OtpField value={otp} onChange={setOtp} />
          </View>
          <Button label={tr('verify')} loadingLabel={tr('verifying')} loading={loading} disabled={otp.length !== 6} onPress={verifyOtp} />
          <View className="flex-row items-center justify-between gap-3">
            {cooldown > 0 || loading ? (
              <Text className="py-1 text-sm text-foreground-muted">{cooldown > 0 ? tr('resendIn', { seconds: cooldown }) : tr('resend')}</Text>
            ) : (
              <TextButton label={tr('resend')} onPress={sendOtp} />
            )}
            <TextButton
              label={tr('changeNumber')}
              tone="muted"
              onPress={() => {
                setStage('phone')
                setOtp('')
                setError('')
              }}
            />
          </View>
        </View>
      )}

      <View className="mt-3">
        <Button label={tr('cancel')} variant="ghost" size="md" disabled={loading} onPress={handleCancel} />
      </View>
    </ModalSheet>
  )
}
