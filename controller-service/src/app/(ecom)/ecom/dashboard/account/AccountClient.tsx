'use client'

import { useState } from 'react'
import { useToast } from '@/contexts/ToastContext'
import { Card, Row } from '../_components/Card'
import { fieldInput, primaryBtn, secondaryBtn, ghostBtn } from '../../onboard/ui'

async function post(url: string, body?: object): Promise<{ ok: boolean; data: any }> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) }).catch(() => null)
  if (!res) return { ok: false, data: { error: 'Network error' } }
  return { ok: res.ok, data: await res.json().catch(() => ({})) }
}

function Status({ ok }: { ok: boolean }) {
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${ok ? 'org-sage org-sage-text' : 'bg-surface-secondary text-foreground-muted'}`}>{ok ? 'Verified' : 'Not verified'}</span>
}

export default function AccountClient(props: { email: string; emailVerified: boolean; phone: string | null; phoneVerified: boolean }) {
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
  const fail = (d: any) => showToast(d?.error || 'Something went wrong', 'error')

  const sendPhone = () => run(async () => {
    const r = await post('/api/ecom/account/phone/send-otp', { phone: newPhone })
    if (r.ok) { setCode(''); setPhoneStep('code') } else fail(r.data)
  })
  const verifyPhone = () => run(async () => {
    const r = await post('/api/ecom/account/phone/verify-otp', { phone: newPhone, code })
    if (r.ok) { setPhone(r.data.phone); setPhoneVerified(true); setPhoneStep(null); setCode(''); showToast('Mobile number verified', 'success') } else fail(r.data)
  })
  const sendEmail = () => run(async () => {
    const r = await post('/api/ecom/account/email/send-otp')
    if (!r.ok) return fail(r.data)
    if (r.data.emailVerified) setEmailVerified(true)
    else { setCode(''); setEmailStep('code') }
  })
  const verifyEmail = () => run(async () => {
    const r = await post('/api/ecom/account/email/verify-otp', { code })
    if (r.ok) { setEmailVerified(true); setEmailStep(null); setCode(''); showToast('Email verified', 'success') } else fail(r.data)
  })

  const codeField = (
    <input className={`${fieldInput} tracking-[0.4em] text-center`} inputMode="numeric" maxLength={6} placeholder="••••••" aria-label="6-digit code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
  )

  return (
    <div className="space-y-6 max-w-xl">
      <Card title="Mobile number">
        <div className="space-y-4">
          <Row label={phone ?? 'No number added'} value={phone ? <Status ok={phoneVerified} /> : null} />
          {phoneStep === null && (
            <button type="button" className={secondaryBtn} onClick={() => { setNewPhone(''); setPhoneStep('number') }}>
              {phone ? 'Change number' : 'Add number'}
            </button>
          )}
          {phoneStep === 'number' && (
            <div className="space-y-3">
              <input className={fieldInput} type="tel" inputMode="tel" placeholder="10-digit mobile number" aria-label="Mobile number" value={newPhone} onChange={e => setNewPhone(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primaryBtn} disabled={busy || !newPhone.trim()} onClick={sendPhone}>{busy ? 'Sending…' : 'Send code'}</button>
                <button type="button" className={ghostBtn} onClick={() => setPhoneStep(null)}>Cancel</button>
              </div>
            </div>
          )}
          {phoneStep === 'code' && (
            <div className="space-y-3">
              <p className="text-sm text-foreground-secondary">Enter the code sent to {newPhone}.</p>
              {codeField}
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primaryBtn} disabled={busy || code.length !== 6} onClick={verifyPhone}>{busy ? 'Checking…' : 'Verify'}</button>
                <button type="button" className={ghostBtn} onClick={() => setPhoneStep('number')}>Back</button>
              </div>
            </div>
          )}
        </div>
      </Card>

      <Card title="Email">
        <div className="space-y-4">
          <Row label={props.email} value={<Status ok={emailVerified} />} />
          {!emailVerified && emailStep === null && (
            <button type="button" className={secondaryBtn} disabled={busy} onClick={sendEmail}>{busy ? 'Sending…' : 'Verify email'}</button>
          )}
          {emailStep === 'code' && (
            <div className="space-y-3">
              <p className="text-sm text-foreground-secondary">Enter the code sent to {props.email}.</p>
              {codeField}
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primaryBtn} disabled={busy || code.length !== 6} onClick={verifyEmail}>{busy ? 'Checking…' : 'Verify'}</button>
                <button type="button" className={ghostBtn} onClick={() => setEmailStep(null)}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      </Card>
    </div>
  )
}
