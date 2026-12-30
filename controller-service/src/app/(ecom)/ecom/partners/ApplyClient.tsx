'use client'

import { useState, type FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import Select from '@/components/ui/Select'
import { Field, Panel, inputCls, primaryBtn } from '../tools/ToolUi'

const TYPES = ['ca', 'dealer', 'agency', 'creator', 'other'] as const
const EMPTY = { name: '', email: '', phone: '', firm: '', partnerType: '', city: '', state: '', clientCount: '', website: '', message: '', hp: '' }
type Values = typeof EMPTY

// The partner application form. Errors are announced (aria-live); on success the form is replaced by a thank-you.
// `hp` is the honeypot: hidden from people, so only a bot fills it.
// i18n-keys: controller.ecom.partners.form.type.*
export default function ApplyClient() {
  const t = useTranslations('controller.ecom')
  const [v, setV] = useState<Values>(EMPTY)
  const [bad, setBad] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'sending' | 'done'>('idle')
  const set = (k: keyof Values) => (e: { target: { value: string } }) => setV(p => ({ ...p, [k]: e.target.value }))
  const err = (k: keyof Values) => (bad === k ? t('partners.form.invalidField') : null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (state === 'sending') return
    setState('sending')
    setBad(null)
    setError(null)
    try {
      const res = await fetch('/api/ecom/partners/apply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...v, clientCount: v.clientCount === '' ? undefined : Number(v.clientCount) }),
      })
      if (res.ok) {
        setState('done')
        return
      }
      const data = await res.json().catch(() => ({}))
      if (res.status === 400 && data?.field) setBad(data.field)
      setError(res.status === 429 ? t('partners.form.rateLimited') : res.status === 400 ? t('partners.form.invalid') : t('partners.form.failed'))
    } catch {
      setError(t('partners.form.failed'))
    }
    setState('idle')
  }

  if (state === 'done') {
    return (
      <Panel>
        <div role="status" aria-live="polite">
          <h3 className="font-display font-black text-2xl">{t('partners.form.thanksTitle')}</h3>
          <p className="mt-2 text-foreground-secondary">{t('partners.form.thanksBody')}</p>
        </div>
      </Panel>
    )
  }

  return (
    <Panel>
      <form onSubmit={submit} className="grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-2">
        <Field label={t('partners.form.name')} error={err('name')}>{p => <input {...p} className={inputCls} value={v.name} onChange={set('name')} required maxLength={120} autoComplete="name" />}</Field>
        <Field label={t('partners.form.email')} error={err('email')}>{p => <input {...p} className={inputCls} type="email" value={v.email} onChange={set('email')} required maxLength={254} autoComplete="email" />}</Field>
        <Field label={t('partners.form.phone')} error={err('phone')}>{p => <input {...p} className={inputCls} type="tel" inputMode="tel" value={v.phone} onChange={set('phone')} required maxLength={20} autoComplete="tel" />}</Field>
        <Field label={t('partners.form.firm')} error={err('firm')}>{p => <input {...p} className={inputCls} value={v.firm} onChange={set('firm')} required maxLength={160} autoComplete="organization" />}</Field>
        <Field label={t('partners.form.partnerType')} error={err('partnerType')}>
          {p => (
            <Select
              {...p}
              className="w-full"
              triggerClassName={`${inputCls} flex items-center justify-between text-start`}
              value={v.partnerType}
              onChange={value => set('partnerType')({ target: { value } })}
              placeholder={t('partners.form.choose')}
              options={TYPES.map(k => ({ value: k as string, label: t(`partners.form.type.${k}`) }))}
              required
            />
          )}
        </Field>
        <Field label={t('partners.form.clientCount')} hint={t('partners.form.clientCountHint')} error={err('clientCount')}>{p => <input {...p} className={inputCls} type="number" inputMode="numeric" min={0} max={1000000} value={v.clientCount} onChange={set('clientCount')} required />}</Field>
        <Field label={t('partners.form.city')} error={err('city')}>{p => <input {...p} className={inputCls} value={v.city} onChange={set('city')} required maxLength={80} autoComplete="address-level2" />}</Field>
        <Field label={t('partners.form.state')} error={err('state')}>{p => <input {...p} className={inputCls} value={v.state} onChange={set('state')} required maxLength={80} autoComplete="address-level1" />}</Field>
        <Field className="sm:col-span-2" label={t('partners.form.website')} hint={t('partners.form.websiteHint')} error={err('website')}>{p => <input {...p} className={inputCls} value={v.website} onChange={set('website')} maxLength={300} autoComplete="url" />}</Field>
        <Field className="sm:col-span-2" label={t('partners.form.message')} error={err('message')}>{p => <textarea {...p} className={`${inputCls} min-h-28`} value={v.message} onChange={set('message')} maxLength={1000} rows={4} />}</Field>
        <div aria-hidden className="absolute -start-[9999px] h-0 w-0 overflow-hidden">
          <input name="hp" tabIndex={-1} autoComplete="off" value={v.hp} onChange={set('hp')} />
        </div>
        <div className="sm:col-span-2">
          <div aria-live="assertive" className="min-h-5 text-sm text-red-700">{error}</div>
          <button type="submit" disabled={state === 'sending'} className={`${primaryBtn} mt-2`}>{state === 'sending' ? t('partners.form.sending') : t('partners.form.submit')}</button>
        </div>
      </form>
    </Panel>
  )
}
