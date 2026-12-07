'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import PreferredLanguageField from '@/components/i18n/PreferredLanguageField'
import { Card, Row } from '../_components/Card'
import { fieldInput, primaryBtn, secondaryBtn, ghostBtn } from '../../onboard/ui'

async function post(url: string, body?: object): Promise<{ ok: boolean; data: any }> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) }).catch(() => null)
  if (!res) return { ok: false, data: { network: true } }
  return { ok: res.ok, data: await res.json().catch(() => ({})) }
}

function Status({ ok }: { ok: boolean }) {
  const t = useTranslations('controller.ecom')
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${ok ? 'org-sage org-sage-text' : 'bg-surface-secondary text-foreground-muted'}`}>{ok ? t('account.verified') : t('account.notVerified')}</span>
}

export default function AccountClient(props: { email: string; emailVerified: boolean; phone: string | null; phoneVerified: boolean }) {
  const t = useTranslations('controller.ecom')
  const tc = useTranslations('common')
  const { showToast } = useToast()
  const [phone, setPhone] = useState(props.phone)
  const [phoneVerified, setPhoneVerified] = useState(props.phoneVerified)
  const [emailVerified, setEmailVerified] = useState(props.emailVerified)
  const [phoneStep, setPhoneStep] = useState<null | 'number' | 'code'>(null)
  const [emailStep, setEmailStep] = useState<null | 'code'>(null)
  const [newPhone, setNewPhone] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    try { await fn() } finally { setBusy(false) }
  }
  const fail = (d: any) => showToast(d?.network ? t('account.networkError') : d?.error || t('account.somethingWrong'), 'error')

  const sendPhone = () => run(async () => {
    const r = await post('/api/ecom/account/phone/send-otp', { phone: newPhone })
    if (r.ok) { setCode(''); setPhoneStep('code') } else fail(r.data)
  })
  const verifyPhone = () => run(async () => {
    const r = await post('/api/ecom/account/phone/verify-otp', { phone: newPhone, code })
    if (r.ok) { setPhone(r.data.phone); setPhoneVerified(true); setPhoneStep(null); setCode(''); showToast(t('account.mobileVerified'), 'success') } else fail(r.data)
  })
  const sendEmail = () => run(async () => {
    const r = await post('/api/ecom/account/email/send-otp')
    if (!r.ok) return fail(r.data)
    if (r.data.emailVerified) setEmailVerified(true)
    else { setCode(''); setEmailStep('code') }
  })
  const verifyEmail = () => run(async () => {
    const r = await post('/api/ecom/account/email/verify-otp', { code })
    if (r.ok) { setEmailVerified(true); setEmailStep(null); setCode(''); showToast(t('account.emailVerified'), 'success') } else fail(r.data)
  })

  const codeField = (
    <input className={`${fieldInput} tracking-[0.4em] text-center`} inputMode="numeric" maxLength={6} placeholder="••••••" aria-label={t('account.codeAria')} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
  )

  return (
    <div className="space-y-6 max-w-xl">
      <Card title={t('account.mobile')}>
        <div className="space-y-4">
          <Row label={phone ?? t('account.noNumber')} value={phone ? <Status ok={phoneVerified} /> : null} />
          {phoneStep === null && (
            <button type="button" className={secondaryBtn} onClick={() => { setNewPhone(''); setPhoneStep('number') }}>
              {phone ? t('account.changeNumber') : t('account.addNumber')}
            </button>
          )}
          {phoneStep === 'number' && (
            <div className="space-y-3">
              <input className={fieldInput} type="tel" inputMode="tel" placeholder={t('account.mobilePlaceholder')} aria-label={t('account.mobile')} value={newPhone} onChange={e => setNewPhone(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primaryBtn} disabled={busy || !newPhone.trim()} onClick={sendPhone}>{busy ? t('account.sending') : t('account.sendCode')}</button>
                <button type="button" className={ghostBtn} onClick={() => setPhoneStep(null)}>{t('account.cancel')}</button>
              </div>
            </div>
          )}
          {phoneStep === 'code' && (
            <div className="space-y-3">
              <p className="text-sm text-foreground-secondary">{t('account.codeSent', { to: newPhone })}</p>
              {codeField}
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primaryBtn} disabled={busy || code.length !== 6} onClick={verifyPhone}>{busy ? t('account.checking') : t('account.verify')}</button>
                <button type="button" className={ghostBtn} onClick={() => setPhoneStep('number')}>{t('account.back')}</button>
              </div>
            </div>
          )}
        </div>
      </Card>

      <Card title={t('account.email')}>
        <div className="space-y-4">
          <Row label={props.email} value={<Status ok={emailVerified} />} />
          {!emailVerified && emailStep === null && (
            <button type="button" className={secondaryBtn} disabled={busy} onClick={sendEmail}>{busy ? t('account.sending') : t('account.verifyEmail')}</button>
          )}
          {emailStep === 'code' && (
            <div className="space-y-3">
              <p className="text-sm text-foreground-secondary">{t('account.codeSent', { to: props.email })}</p>
              {codeField}
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primaryBtn} disabled={busy || code.length !== 6} onClick={verifyEmail}>{busy ? t('account.checking') : t('account.verify')}</button>
                <button type="button" className={ghostBtn} onClick={() => setEmailStep(null)}>{t('account.cancel')}</button>
              </div>
            </div>
          )}
        </div>
      </Card>

      <Card title={tc('language')}>
        <PreferredLanguageField />
      </Card>
    </div>
  )
}
