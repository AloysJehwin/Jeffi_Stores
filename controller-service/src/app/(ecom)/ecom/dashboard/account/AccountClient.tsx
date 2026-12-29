'use client'

import { useState, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ltrText } from '@jeffi/i18n'
import { motion, useReducedMotion } from 'motion/react'
import { Languages, Mail, MessageCircle, Smartphone } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import PreferredLanguageField from '@/components/i18n/PreferredLanguageField'
import { Card } from '../_components/Card'
import { fieldInput, primaryBtn, secondaryBtn, ghostBtn } from '../../onboard/ui'
import { Reveal, Zari } from '../../_ui/motion'
import Toggle from '../../_ui/Toggle'
import { foreignNumber } from '@controller/lib/region/signup-countries'
import Ltr from '@/components/ui/Ltr'

async function post(url: string, body?: object): Promise<{ ok: boolean; data: any }> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) }).catch(() => null)
  if (!res) return { ok: false, data: { network: true } }
  return { ok: res.ok, data: await res.json().catch(() => ({})) }
}

function Status({ ok }: { ok: boolean }) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  return (
    <motion.span key={String(ok)} initial={reduce ? false : { opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.3 }}
      className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${ok ? 'org-sage org-sage-text' : 'bg-surface-secondary text-foreground-muted'}`}>
      {ok ? t('account.verified') : t('account.notVerified')}
    </motion.span>
  )
}

/** A sign-in contact and where it stands; wraps under a long address. */
function Contact({ value, status }: { value: string; status: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className="min-w-0 font-medium text-foreground [overflow-wrap:anywhere]">{value}</span>
      {status}
    </div>
  )
}

function Hero({ email, done }: { email: string; done: number }) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  return (
    <Reveal className="org-band-burgundy relative overflow-hidden rounded-2xl max-md:rounded-xl p-5 max-md:p-4 sm:p-6">
      <span aria-hidden className="pointer-events-none absolute -end-6 -top-8 h-28 w-28 rounded-full" style={{ background: 'rgb(201 162 78 / 0.22)' }} />
      <div className="relative flex items-center gap-4">
        <span aria-hidden className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full font-display text-2xl font-black" style={{ background: 'var(--org-gold)', color: 'var(--org-band)' }}>
          {email.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0">
          <div className="text-xs">{t('account.hero.signedInAs')}</div>
          <div className="break-all font-display text-lg font-black"><Ltr>{email}</Ltr></div>
        </div>
      </div>
      <Zari className="relative mt-4" />
      <div className="relative mt-3 flex flex-wrap items-center gap-3 text-sm">
        <span aria-hidden className="flex min-w-[8rem] flex-1 gap-1.5">
          {[0, 1].map(i => (
            <span key={i} className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ background: 'rgb(243 228 204 / 0.2)' }}>
              {i < done && (
                <motion.span className="block h-full origin-left rtl:origin-right" style={{ background: 'var(--org-gold)' }} initial={reduce ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.7, delay: 0.3 + i * 0.2, ease: [0.2, 0.7, 0.2, 1] }} />
              )}
            </span>
          ))}
        </span>
        <span>{t('account.hero.progress', { done: String(done), total: '2' })}</span>
      </div>
    </Reveal>
  )
}

export default function AccountClient(props: { email: string; emailVerified: boolean; phone: string | null; phoneVerified: boolean; abroad?: boolean; whatsappNews?: string | null }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const tc = useTranslations('common')
  const { showToast } = useToast()
  const [phone, setPhone] = useState(props.phone)
  const [phoneVerified, setPhoneVerified] = useState(props.phoneVerified)
  const [emailVerified, setEmailVerified] = useState(props.emailVerified)
  const [news, setNews] = useState(props.whatsappNews ?? null)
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
    if (foreignNumber(newPhone)) return void showToast(t('auth.indiaOnly'), 'error')
    const r = await post('/api/ecom/account/phone/send-otp', { phone: newPhone })
    if (r.ok) { setCode(''); setPhoneStep('code') } else fail(r.data)
  })
  const verifyPhone = () => run(async () => {
    const r = await post('/api/ecom/account/phone/verify-otp', { phone: newPhone, code })
    if (r.ok) { if (news === phone) setNews(news && r.data.phone); setPhone(r.data.phone); setPhoneVerified(true); setPhoneStep(null); setCode(''); showToast(t('account.mobileVerified'), 'success') } else fail(r.data)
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

  const turnNews = (on: boolean) => run(async () => {
    const r = await post('/api/ecom/account/whatsapp', { on })
    if (!r.ok) return fail(r.data)
    setNews(r.data.phone)
    showToast(t(on ? 'account.whatsapp.on' : 'account.whatsapp.off'), 'success')
  })

  const codeField = (
    <input className={`${fieldInput} tracking-[0.4em] text-center`} inputMode="numeric" maxLength={6} placeholder="••••••" aria-label={t('account.codeAria')} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
  )

  // Only a number they have proven: news goes nowhere else.
  const newsTo = news ?? (phoneVerified ? phone : null)

  return (
    <div className="space-y-6 max-md:space-y-4 max-w-xl">
      <Hero email={props.email} done={Number(emailVerified) + Number(!!phone && phoneVerified)} />

      <Reveal delay={0.08}>
        <Card title={t('account.mobile')} action={<Smartphone className="org-gold-text h-4 w-4" aria-hidden />}>
          <div className="space-y-4">
            <Contact value={phone ?? t('account.noNumber')} status={phone ? <Status ok={phoneVerified} /> : null} />
            {props.abroad && <p className="text-xs text-foreground-muted">{t('auth.indiaOnly')}</p>}
            {phoneStep === null && (
              <button type="button" className={secondaryBtn} onClick={() => { setNewPhone(''); setPhoneStep('number') }}>
                {phone ? t('account.changeNumber') : t('account.addNumber')}
              </button>
            )}
            {phoneStep === 'number' && (
              <div className="space-y-3">
                <input className={fieldInput} type="tel" inputMode="tel" placeholder={t('account.mobilePlaceholder')} aria-label={t('account.mobile')} value={newPhone} onChange={e => setNewPhone(e.target.value)} />
                {phone && <p className="text-xs text-foreground-muted">{t('account.keepsOld')}</p>}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={primaryBtn} disabled={busy || !newPhone.trim()} onClick={sendPhone}>{busy ? t('account.sending') : t('account.sendCode')}</button>
                  <button type="button" className={ghostBtn} onClick={() => setPhoneStep(null)}>{t('account.cancel')}</button>
                </div>
              </div>
            )}
            {phoneStep === 'code' && (
              <div className="space-y-3">
                <p className="break-words text-sm text-foreground-secondary">{t('account.codeSent', { to: ltrText(newPhone, locale) })}</p>
                {codeField}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={primaryBtn} disabled={busy || code.length !== 6} onClick={verifyPhone}>{busy ? t('account.checking') : t('account.verify')}</button>
                  <button type="button" className={ghostBtn} onClick={() => setPhoneStep('number')}>{t('account.back')}</button>
                </div>
              </div>
            )}
          </div>
        </Card>
      </Reveal>

      <Reveal delay={0.16}>
        <Card title={t('account.email')} action={<Mail className="org-gold-text h-4 w-4" aria-hidden />}>
          <div className="space-y-4">
            <Contact value={props.email} status={<Status ok={emailVerified} />} />
            {!emailVerified && emailStep === null && (
              <button type="button" className={secondaryBtn} disabled={busy} onClick={sendEmail}>{busy ? t('account.sending') : t('account.verifyEmail')}</button>
            )}
            {emailStep === 'code' && (
              <div className="space-y-3">
                <p className="text-sm text-foreground-secondary [overflow-wrap:anywhere]">{t('account.codeSent', { to: props.email })}</p>
                {codeField}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={primaryBtn} disabled={busy || code.length !== 6} onClick={verifyEmail}>{busy ? t('account.checking') : t('account.verify')}</button>
                  <button type="button" className={ghostBtn} onClick={() => setEmailStep(null)}>{t('account.cancel')}</button>
                </div>
              </div>
            )}
          </div>
        </Card>
      </Reveal>

      <Reveal delay={0.24}>
        <Card title={t('account.whatsapp.title')} action={<MessageCircle className="org-gold-text h-4 w-4" aria-hidden />}>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <p className="text-sm text-foreground-secondary">{t('account.whatsapp.body')}</p>
              <p className="text-xs text-foreground-muted">{newsTo ? t('account.whatsapp.to', { to: ltrText(newsTo, locale) }) : t('account.whatsapp.needsNumber')}</p>
            </div>
            <Toggle on={!!news} onChange={turnNews} label={t('account.whatsapp.title')} disabled={busy || !newsTo} />
          </div>
        </Card>
      </Reveal>

      <Reveal delay={0.32}>
        <Card title={tc('language')} action={<Languages className="org-gold-text h-4 w-4" aria-hidden />}>
          <PreferredLanguageField />
        </Card>
      </Reveal>
    </div>
  )
}
