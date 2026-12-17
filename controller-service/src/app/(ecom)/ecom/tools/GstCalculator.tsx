'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChoiceChips } from '../_ui'
import { calcGst, GST_SLABS, type GstMode } from './_lib/gst'
import { inr, parseNum } from './_lib/money'
import { Field, Panel, Row, inputCls } from './ToolUi'

const FINDER = 'https://services.gst.gov.in/services/searchhsnsac'

export default function GstCalculator() {
  const t = useTranslations('controller.ecom')
  const [mode, setMode] = useState<GstMode>('add')
  const [amount, setAmount] = useState('')
  const [slab, setSlab] = useState<string>('18')
  const [custom, setCustom] = useState('')
  const [interstate, setInterstate] = useState(false)

  const rate = slab === 'custom' ? parseNum(custom) : Number(slab)
  const amt = parseNum(amount)
  const result = calcGst({ amount: amt, rate, mode, interstate })
  const amountError = amount.trim() && !(Number.isFinite(amt) && amt >= 0) ? t('tools.gst.invalidAmount') : null
  const rateError = slab === 'custom' && custom.trim() && !(Number.isFinite(rate) && rate >= 0 && rate <= 100) ? t('tools.gst.invalidRate') : null
  const pct = (n: number) => `${n}%`
  const half = rate / 2

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel className="space-y-5">
        <ChoiceChips
          size="md"
          ariaLabel={t('tools.gst.modeLabel')}
          value={mode}
          onChange={v => setMode(v)}
          options={[{ value: 'add', label: t('tools.gst.modeAdd') }, { value: 'remove', label: t('tools.gst.modeRemove') }]}
        />
        <Field label={mode === 'add' ? t('tools.gst.amountAdd') : t('tools.gst.amountRemove')} error={amountError}>
          {p => <input {...p} className={inputCls} inputMode="decimal" autoComplete="off" placeholder="1,000" value={amount} onChange={e => setAmount(e.target.value)} />}
        </Field>
        <div>
          <div className="mb-1.5 text-sm font-semibold text-foreground">{t('tools.gst.rateLabel')}</div>
          <ChoiceChips
            size="md"
            ariaLabel={t('tools.gst.rateLabel')}
            value={slab}
            onChange={v => setSlab(v)}
            options={[...GST_SLABS.map(s => ({ value: String(s), label: pct(s) })), { value: 'custom', label: t('tools.gst.custom') }]}
          />
          {slab === 'custom' && (
            <Field className="mt-3" label={t('tools.gst.customLabel')} error={rateError}>
              {p => <input {...p} className={inputCls} inputMode="decimal" autoComplete="off" placeholder="12" value={custom} onChange={e => setCustom(e.target.value)} />}
            </Field>
          )}
          <p className="mt-3 text-xs text-foreground-muted">
            {t('tools.gst.rateNote')}{' '}
            <a href={FINDER} target="_blank" rel="noopener noreferrer" className="org-burgundy-text underline">{t('tools.gst.finderLink')}</a>
          </p>
        </div>
        <div>
          <div className="mb-1.5 text-sm font-semibold text-foreground">{t('tools.gst.saleLabel')}</div>
          <ChoiceChips
            size="md"
            ariaLabel={t('tools.gst.saleLabel')}
            value={interstate ? 'inter' : 'intra'}
            onChange={v => setInterstate(v === 'inter')}
            options={[{ value: 'intra', label: t('tools.gst.sameState') }, { value: 'inter', label: t('tools.gst.otherState') }]}
          />
        </div>
      </Panel>

      <Panel>
        <h2 className="font-display text-lg font-black">{t('tools.gst.resultTitle')}</h2>
        <div aria-live="polite">
          {result ? (
            <dl className="mt-3">
              <Row label={t('tools.gst.base')} value={inr(result.base)} />
              {interstate ? (
                <Row label={t('tools.gst.igst', { rate: pct(rate) })} value={inr(result.igst)} />
              ) : (
                <>
                  <Row label={t('tools.gst.cgst', { rate: pct(half) })} value={inr(result.cgst)} />
                  <Row label={t('tools.gst.sgst', { rate: pct(half) })} value={inr(result.sgst)} />
                </>
              )}
              <Row label={t('tools.gst.tax')} value={inr(result.tax)} />
              <Row strong label={t('tools.gst.total')} value={inr(result.total)} />
            </dl>
          ) : (
            <p className="mt-3 text-sm text-foreground-muted">{t('tools.gst.empty')}</p>
          )}
        </div>
      </Panel>
    </div>
  )
}
