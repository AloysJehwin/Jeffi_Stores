'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChoiceChips } from '../_ui'
import { buildPolicies, type RefundMethod } from './_lib/policy'
import { parseNum } from './_lib/money'
import { Field, Panel, inputCls, primaryBtn, quietBtn } from './ToolUi'

type Doc = 'returns' | 'shipping' | 'privacy'
const FILES: Record<Doc, string> = { returns: 'returns-and-refunds-policy.txt', shipping: 'shipping-policy.txt', privacy: 'privacy-notice.txt' }

export default function PolicyGenerator() {
  const t = useTranslations('controller.ecom')
  const [business, setBusiness] = useState('')
  const [contact, setContact] = useState('')
  const [days, setDays] = useState('7')
  const [refund, setRefund] = useState<RefundMethod>('original')
  const [regions, setRegions] = useState('')
  const [dispatch, setDispatch] = useState('')
  const [delivery, setDelivery] = useState('')
  const [cod, setCod] = useState(false)
  const [doc, setDoc] = useState<Doc>('returns')
  const [status, setStatus] = useState('')

  const returnDays = parseNum(days)
  const daysError = days.trim() && !(Number.isFinite(returnDays) && returnDays > 0) ? t('tools.policy.invalidDays') : null
  const text = buildPolicies({ business, contact, returnDays, refund, regions, dispatchDays: dispatch, deliveryDays: delivery, cod })[doc]

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setStatus(t('tools.policy.copied'))
    } catch {
      setStatus(t('tools.policy.copyFailed'))
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = FILES[doc]
    a.click()
    URL.revokeObjectURL(url)
    setStatus(t('tools.policy.downloaded'))
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel className="space-y-4">
        <Field label={t('tools.policy.business')}>
          {p => <input {...p} className={inputCls} autoComplete="organization" value={business} onChange={e => setBusiness(e.target.value)} />}
        </Field>
        <Field label={t('tools.policy.contact')} hint={t('tools.policy.contactHint')}>
          {p => <input {...p} className={inputCls} autoComplete="off" value={contact} onChange={e => setContact(e.target.value)} />}
        </Field>
        <Field label={t('tools.policy.days')} error={daysError}>
          {p => <input {...p} className={inputCls} inputMode="numeric" value={days} onChange={e => setDays(e.target.value)} />}
        </Field>
        <div>
          <div className="mb-1.5 text-sm font-semibold text-foreground">{t('tools.policy.refund')}</div>
          <ChoiceChips
            size="md"
            ariaLabel={t('tools.policy.refund')}
            value={refund}
            onChange={v => setRefund(v)}
            options={[{ value: 'original', label: t('tools.policy.refundOriginal') }, { value: 'credit', label: t('tools.policy.refundCredit') }, { value: 'either', label: t('tools.policy.refundEither') }]}
          />
        </div>
        <Field label={t('tools.policy.regions')} hint={t('tools.policy.regionsHint')}>
          {p => <input {...p} className={inputCls} autoComplete="off" placeholder="All India" value={regions} onChange={e => setRegions(e.target.value)} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('tools.policy.dispatch')} hint={t('tools.policy.daysHint')}>
            {p => <input {...p} className={inputCls} autoComplete="off" placeholder="1-2" value={dispatch} onChange={e => setDispatch(e.target.value)} />}
          </Field>
          <Field label={t('tools.policy.delivery')} hint={t('tools.policy.daysHint')}>
            {p => <input {...p} className={inputCls} autoComplete="off" placeholder="3-7" value={delivery} onChange={e => setDelivery(e.target.value)} />}
          </Field>
        </div>
        <div>
          <div className="mb-1.5 text-sm font-semibold text-foreground">{t('tools.policy.cod')}</div>
          <ChoiceChips
            size="md"
            ariaLabel={t('tools.policy.cod')}
            value={cod ? 'yes' : 'no'}
            onChange={v => setCod(v === 'yes')}
            options={[{ value: 'yes', label: t('tools.policy.yes') }, { value: 'no', label: t('tools.policy.no') }]}
          />
        </div>
      </Panel>

      <Panel>
        <ChoiceChips
          size="md"
          ariaLabel={t('tools.policy.docLabel')}
          value={doc}
          onChange={v => setDoc(v)}
          options={[{ value: 'returns', label: t('tools.policy.docReturns') }, { value: 'shipping', label: t('tools.policy.docShipping') }, { value: 'privacy', label: t('tools.policy.docPrivacy') }]}
        />
        <p className="mt-3 rounded-2xl org-amber-soft px-4 py-3 text-sm text-foreground-secondary">{t('tools.policy.notLegal')}</p>
        <pre tabIndex={0} aria-label={t('tools.policy.previewLabel')} className="mt-4 max-h-[28rem] overflow-auto whitespace-pre-wrap break-words rounded-2xl bg-surface-secondary p-4 font-sans text-sm leading-relaxed text-foreground">{text}</pre>
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" onClick={copy} className={primaryBtn}>{t('tools.policy.copy')}</button>
          <button type="button" onClick={download} className={quietBtn}>{t('tools.policy.download')}</button>
        </div>
        <p aria-live="polite" className="mt-2 min-h-5 text-xs text-foreground-muted">{status}</p>
      </Panel>
    </div>
  )
}
