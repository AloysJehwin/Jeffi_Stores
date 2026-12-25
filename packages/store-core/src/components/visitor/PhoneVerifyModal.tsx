'use client'

import { useState, useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useLocalizedHref } from '@/components/i18n/LocaleRouting'
import { useAuth } from '@/contexts/AuthContext'
import DatePicker from '@/components/ui/DatePicker'
import { isValidDob } from '@/lib/shared/format'
import { useDialogA11y } from '@/lib/a11y/use-dialog'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import PhoneInput from '@/components/shared/PhoneInput'
import { countryCodeFor } from '@/lib/shared/address-formats'
import { isValidPhone, toE164 } from '@/lib/shared/phone'
import { isIndiaStore } from '@/lib/region/country-policy'
import { INDIA_REGION } from '@/lib/region/store-region'

// A pasted number may carry +91, spaces or dashes: keep the ten digits.
const tenDigits = (v: string) => {
  const d = v.replace(/\D/g, '')
  return d.length > 10 ? (d.length === 12 && d.startsWith('91') ? d.slice(2) : d.slice(0, 10)) : d
}

interface PhoneVerifyModalProps {
  requiresPolicy?: boolean
  requiresDob?: boolean
  title?: string
  initialPhone?: string
  abandonOnCancel?: boolean
  onVerified: () => void
  onCancel: () => void
}

export default function PhoneVerifyModal({
  requiresPolicy = false,
  requiresDob = false,
  title,
  initialPhone = '',
  abandonOnCancel = false,
  onVerified,
  onCancel,
}: PhoneVerifyModalProps) {
  const t = useTranslations('auth')
  const localize = useLocalizedHref()
  const { refreshUser } = useAuth()
  // An Indian store keeps its 10-digit field; any other takes E.164 with a country picker.
  const storeCountry = countryCodeFor(useStoreConfig().region?.country) ?? INDIA_REGION.country
  const abroad = !isIndiaStore({ country: storeCountry })
  const [stage, setStage] = useState<'phone' | 'otp'>('phone')
  const [phone, setPhone] = useState(abroad ? (toE164(initialPhone, storeCountry) ?? '') : initialPhone.replace(/\D/g, '').slice(-10))
  const phoneOk = abroad ? isValidPhone(phone) : phone.length === 10
  const invalidPhone = abroad ? t('phone.invalidPhoneIntl') : t('phone.invalidPhone')
  const [otp, setOtp] = useState('')
  const [dob, setDob] = useState('')
  const [policyAccepted, setPolicyAccepted] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [cooldown, setCooldown] = useState(0)
  // Where the code went: WhatsApp, else SMS, else the account's email (Site Controls decides).
  const [sentVia, setSentVia] = useState<'whatsapp' | 'sms' | 'email'>('whatsapp')

  const panelRef = useRef<HTMLDivElement>(null)
  // No Esc here: leaving is "Cancel & sign out", a choice that must be made on purpose.
  useDialogA11y(true, panelRef)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setTimeout(() => setCooldown(c => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])

  async function handleCancel() {
    if (abandonOnCancel) {
      try {
        await fetch('/api/auth/abandon-signup', { method: 'POST', credentials: 'include' })
      } catch {}
    }
    onCancel()
  }

  async function sendOtp(e?: React.FormEvent) {
    e?.preventDefault()
    setError('')
    if (!phoneOk) {
      setError(invalidPhone)
      return
    }
    if (requiresPolicy && !policyAccepted) {
      setError(t('phone.acceptRequired'))
      return
    }
    if (requiresDob && !isValidDob(dob)) {
      setError(t('phone.invalidDob'))
      return
    }
    setLoading(true)
    try {
      const res = await fetch('/api/auth/phone/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ phone }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (res.status === 429 && typeof data.retryAfter === 'number') setCooldown(data.retryAfter)
        throw new Error(data.error || t('phone.sendFailed'))
      }
      if (data.channel === 'sms' || data.channel === 'email') setSentVia(data.channel)
      else setSentVia('whatsapp')
      setStage('otp')
      setCooldown(typeof data.nextCooldown === 'number' ? data.nextCooldown : 30)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  async function verifyOtp(e?: React.FormEvent) {
    e?.preventDefault()
    setError('')
    if (otp.length !== 6) {
      setError(t('phone.otpLength'))
      return
    }
    setLoading(true)
    try {
      const res = await fetch('/api/auth/phone/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ phone, otp }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('phone.verifyFailed'))

      if (requiresPolicy && policyAccepted) {
        await fetch('/api/user/accept-policies', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({}),
        }).catch(() => {})
      }

      if (requiresDob) {
        const dobRes = await fetch('/api/user/update', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ dateOfBirth: dob }),
        })
        if (!dobRes.ok) {
          const dobData = await dobRes.json().catch(() => ({}))
          throw new Error(dobData.error || t('phone.dobSaveFailed'))
        }
      }

      await refreshUser()
      onVerified()
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="pv-title" aria-describedby="pv-desc" className="ui-raised bg-surface-elevated rounded-lg shadow-xl p-6 max-md:p-4 w-full max-w-sm max-h-[90dvh] overflow-y-auto overscroll-contain">
        <h3 id="pv-title" className="ui-heading text-lg font-semibold text-foreground mb-2">
          {title || (stage === 'otp' ? t('phone.titleVerify') : t('phone.titleAdd'))}
        </h3>
        <p id="pv-desc" className="text-sm text-foreground-secondary mb-6">
          {stage === 'otp'
            ? sentVia === 'email'
              ? abroad ? t('phone.codeEmailIntl', { phone }) : t('phone.codeEmail', { phone })
              : sentVia === 'whatsapp'
                ? abroad ? t('phone.codeWhatsappIntl', { phone }) : t('phone.codeWhatsapp', { phone })
                : abroad ? t('phone.codeSmsIntl', { phone }) : t('phone.codeSms', { phone })
            : requiresPolicy
              ? t('phone.addPolicy')
              : t('phone.add')}
        </p>

        {error && (
          <div role="alert" id="pv-error" className="mb-4 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-3 py-2 rounded-lg text-sm">
            {error}
          </div>
        )}

        {stage === 'phone' ? (
          <form onSubmit={sendOtp} className="space-y-4">
            <div>
              <label htmlFor="pv-phone" className="block text-sm font-medium text-foreground-secondary mb-2">
                {t('phone.mobileLabel')}
              </label>
              {abroad ? (
                <PhoneInput
                  id="pv-phone"
                  value={phone}
                  onChange={setPhone}
                  defaultCountry={storeCountry}
                  required
                  autoFocus
                  showExample
                  countryLabel={t('phone.countryCode')}
                  describedBy={phone.length > 0 && !phoneOk ? 'pv-phone-error' : undefined}
                />
              ) : (
              <div className="flex">
                <span className="ui-addon inline-flex items-center px-4 py-3 border border-e-0 border-border-secondary rounded-s-lg bg-surface-secondary text-foreground-secondary text-sm font-medium">
                  +91
                </span>
                <input
                  id="pv-phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  aria-invalid={phone.length > 0 && phone.length !== 10}
                  aria-describedby={phone.length > 0 && phone.length !== 10 ? 'pv-phone-error' : undefined}
                  value={phone}
                  required
                  autoFocus
                  onChange={e => setPhone(tenDigits(e.target.value))}
                  className="ui-input w-full px-4 py-3 border border-border-secondary rounded-e-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                  placeholder="00000 00000"
                />
              </div>
              )}
              {phone.length > 0 && !phoneOk && (
                <p id="pv-phone-error" role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{invalidPhone}</p>
              )}
            </div>

            {requiresDob && (
              <div>
                <label htmlFor="pv-dob" className="block text-sm font-medium text-foreground-secondary mb-2">
                  {t('phone.dobLabel')}
                </label>
                <DatePicker
                  value={dob}
                  onChange={setDob}
                  max={new Date().toISOString().slice(0, 10)}
                  // i18n-ignore: a date format
                  placeholder="dd/mm/yyyy"
                  className="w-full"
                  aria-label={t('phone.dobLabel')}
                  triggerClassName="ui-input h-control max-sm:h-12 px-4 border border-border-secondary rounded-lg bg-surface focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                />
                {dob.length > 0 && !isValidDob(dob) && (
                  <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{t('phone.invalidDob')}</p>
                )}
              </div>
            )}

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
                        className="text-accent-600 hover:underline font-medium"
                      >
                        {chunks}
                      </a>
                    ),
                    terms: chunks => (
                      <a
                        href={localize('/legal/terms-and-conditions')}
                        target="_blank"
                        rel="noopener"
                        className="text-accent-600 hover:underline font-medium"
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
              disabled={
                loading ||
                !phoneOk ||
                (requiresPolicy && !policyAccepted) ||
                (requiresDob && !isValidDob(dob))
              }
              className="ui-btn w-full bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 max-md:min-h-control max-md:py-2 rounded-lg font-semibold transition-colors disabled:bg-accent-300 disabled:cursor-not-allowed flex items-center justify-center"
            >
              {loading ? (
                <>
                  <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full me-2" />
                  {t('phone.sending')}
                </>
              ) : (
                t('phone.sendOtp')
              )}
            </button>
          </form>
        ) : (
          <form onSubmit={verifyOtp} className="space-y-4">
            <div>
              <label htmlFor="pv-otp" className="block text-sm font-medium text-foreground-secondary mb-2">
                {t('phone.otpLabel')}
              </label>
              <input
                id="pv-otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                enterKeyHint="done"
                value={otp}
                required
                autoFocus
                onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="ui-input w-full px-4 py-3 tracking-[0.5em] text-center border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                placeholder="000000"
              />
            </div>

            <button
              type="submit"
              disabled={loading || otp.length !== 6}
              className="ui-btn w-full bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 max-md:min-h-control max-md:py-2 rounded-lg font-semibold transition-colors disabled:bg-accent-300 disabled:cursor-not-allowed flex items-center justify-center"
            >
              {loading ? (
                <>
                  <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full me-2" />
                  {t('phone.verifying')}
                </>
              ) : (
                t('phone.verifyContinue')
              )}
            </button>

            <button
              type="button"
              onClick={() => cooldown === 0 && sendOtp()}
              disabled={cooldown > 0 || loading}
              className="w-full min-h-11 md:min-h-0 text-sm text-accent-600 hover:underline disabled:text-foreground-muted disabled:no-underline disabled:cursor-not-allowed"
            >
              {cooldown > 0 ? t('phone.resendIn', { seconds: cooldown }) : t('phone.resend')}
            </button>

            <button
              type="button"
              onClick={() => {
                setStage('phone')
                setOtp('')
                setError('')
              }}
              className="w-full min-h-11 md:min-h-0 text-sm text-foreground-muted hover:text-foreground"
            >
              {t('phone.changeNumber')}
            </button>
          </form>
        )}

        <button
          type="button"
          onClick={handleCancel}
          disabled={loading}
          className="w-full mt-4 min-h-11 md:min-h-0 text-sm text-foreground-muted hover:text-foreground"
        >
          {t('phone.cancelSignOut')}
        </button>
      </div>
    </div>
  )
}
