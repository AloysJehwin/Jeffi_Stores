'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { calcMargin, priceForMargin } from './_lib/margin'
import { inr, parseNum } from './_lib/money'
import { Field, Panel, Row, inputCls } from './ToolUi'

const FIELDS = ['cost', 'price', 'commission', 'fixedFee', 'shipping', 'gateway', 'gst'] as const
type K = (typeof FIELDS)[number]
const BLANK_OK: K[] = ['commission', 'fixedFee', 'shipping', 'gateway', 'gst']

export default function MarginCalculator() {
  const t = useTranslations('controller.ecom')
  const [v, setV] = useState<Record<K, string>>({ cost: '', price: '', commission: '', fixedFee: '', shipping: '', gateway: '', gst: '18' })
  const [target, setTarget] = useState('20')
  const set = (k: K) => (e: { target: { value: string } }) => setV(s => ({ ...s, [k]: e.target.value }))

  // A blank fee counts as zero; a blank cost or price waits for input.
  const n = (k: K) => (BLANK_OK.includes(k) && v[k].trim() === '' ? 0 : parseNum(v[k]))
  const input = { cost: n('cost'), price: n('price'), commissionPct: n('commission'), fixedFee: n('fixedFee'), shipping: n('shipping'), gatewayPct: n('gateway'), gstPct: n('gst') }
  const res = calcMargin(input)
  const bad = (k: K) => v[k].trim() !== '' && !(Number.isFinite(parseNum(v[k])) && parseNum(v[k]) >= 0)
  const err = (k: K) => (bad(k) ? t('tools.margin.invalid') : null)
  const wanted = parseNum(target)
  const needed = priceForMargin(input, wanted)
  const targetError = target.trim() && Number.isFinite(input.cost) && needed == null ? t('tools.margin.noRoom') : null

  const field = (k: K, label: string, placeholder: string, hint?: string) => (
    <Field label={label} hint={hint} error={err(k)}>
      {p => <input {...p} className={inputCls} inputMode="decimal" autoComplete="off" placeholder={placeholder} value={v[k]} onChange={set(k)} />}
    </Field>
  )

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel>
        <div className="grid gap-4 sm:grid-cols-2">
          {field('cost', t('tools.margin.cost'), '500')}
          {field('price', t('tools.margin.price'), '999', t('tools.margin.priceHint'))}
          {field('commission', t('tools.margin.commission'), '10')}
          {field('gateway', t('tools.margin.gateway'), '2')}
          {field('fixedFee', t('tools.margin.fixedFee'), '20')}
          {field('shipping', t('tools.margin.shipping'), '60')}
          {field('gst', t('tools.margin.gst'), '18')}
        </div>
        <p className="mt-4 text-xs text-foreground-muted">{t('tools.margin.feesNote')}</p>
      </Panel>

      <div className="space-y-6">
        <Panel>
          <h2 className="font-display text-lg font-black">{t('tools.margin.resultTitle')}</h2>
          <div aria-live="polite">
            {res ? (
              <dl className="mt-3">
                <Row label={t('tools.margin.netRevenue')} value={inr(res.netRevenue)} />
                <Row label={t('tools.margin.gstIncluded')} value={inr(res.gst)} />
                <Row label={t('tools.margin.commissionOut')} value={`- ${inr(res.commission)}`} />
                <Row label={t('tools.margin.gatewayOut')} value={`- ${inr(res.gateway)}`} />
                <Row label={t('tools.margin.fixedOut')} value={`- ${inr(input.fixedFee)}`} />
                <Row label={t('tools.margin.shippingOut')} value={`- ${inr(input.shipping)}`} />
                <Row label={t('tools.margin.costOut')} value={`- ${inr(input.cost)}`} />
                <Row strong label={res.profit < 0 ? t('tools.margin.loss') : t('tools.margin.profit')} value={inr(Math.abs(res.profit))} />
                <Row label={t('tools.margin.margin')} value={`${res.marginPct.toFixed(1)}%`} />
              </dl>
            ) : (
              <p className="mt-3 text-sm text-foreground-muted">{t('tools.margin.empty')}</p>
            )}
          </div>
        </Panel>
        <Panel>
          <h2 className="font-display text-lg font-black">{t('tools.margin.targetTitle')}</h2>
          <Field className="mt-3" label={t('tools.margin.target')} error={targetError}>
            {p => <input {...p} className={inputCls} inputMode="decimal" autoComplete="off" value={target} onChange={e => setTarget(e.target.value)} />}
          </Field>
          <div aria-live="polite" className="mt-2 text-sm">
            {needed != null && <p>{t('tools.margin.neededPrice')} <strong className="font-display text-lg font-black tabular-nums">{inr(needed)}</strong></p>}
          </div>
        </Panel>
      </div>
    </div>
  )
}
