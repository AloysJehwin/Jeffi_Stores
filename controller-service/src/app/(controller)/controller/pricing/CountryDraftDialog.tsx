'use client'

import { useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatMoney } from '@jeffi/i18n'
import { localMonthly, ownPlanPrice, ruleProblem, type CountryPriceRule, type PriceRounding } from '@jeffi/pricing'
import { api } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField, FormGrid, NumberInput, TextArea, TextInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { useActionToast } from '@/components/admin/kit/toast'
import DatePicker from '@/components/ui/DatePicker'
import { usePlatformMoney } from '@/hooks/usePlatformMoney'

export interface PlanTotals {
  slug: string
  name: string
  sizes: { size: string; monthInr: number }[]
}
export type DraftValues = CountryPriceRule & { rateSource: string | null; note: string | null }

const ROUNDINGS: PriceRounding[] = ['whole', 'nine', 'cents']
const num = (s: string) => (s.trim() === '' ? NaN : Number(s.replace(',', '.')))

/** A country's draft: rate and its date, factor, rounding, own plan prices, with each plan's price a month as it would be. */
export default function CountryDraftDialog({ start, plans, onClose, onSaved }: { start: DraftValues | null; plans: PlanTotals[]; onClose: () => void; onSaved: () => void }) {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const toast = useActionToast()
  const rupees = usePlatformMoney()
  const [f, setF] = useState({ currency: '', rate: '', rateAsOf: '', rateSource: '', factor: '1', rounding: 'whole' as PriceRounding, note: '' })
  const [own, setOwn] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!start) return
    setF({ currency: start.currency, rate: String(start.rate || ''), rateAsOf: start.rateAsOf, rateSource: start.rateSource ?? '', factor: String(start.factor), rounding: start.rounding, note: start.note ?? '' })
    setOwn(Object.fromEntries(Object.entries(start.planPrices).flatMap(([slug, sizes]) => Object.entries(sizes).map(([size, v]) => [`${slug}:${size}`, String(v)]))))
    setError(null)
  }, [start])

  const rule: CountryPriceRule | null = useMemo(() => {
    if (!start) return null
    const planPrices: CountryPriceRule['planPrices'] = {}
    for (const [key, v] of Object.entries(own)) {
      if (!v.trim()) continue
      const [slug, size] = key.split(':')
      ;(planPrices[slug] ??= {})[size] = num(v)
    }
    return { country: start.country, currency: f.currency.trim().toUpperCase(), rate: num(f.rate), rateAsOf: f.rateAsOf, factor: num(f.factor), rounding: f.rounding, planPrices }
  }, [start, f, own])
  const problem = rule ? ruleProblem(rule) : null
  const country = start ? new Intl.DisplayNames([locale], { type: 'region' }).of(start.country) ?? start.country : ''
  const cur = rule && /^[A-Z]{3}$/.test(rule.currency) ? rule.currency : null
  const show = (v: number, currency: string) => formatMoney(v, { currency, locale, fractionDigits: Number.isInteger(v) ? 0 : 2 })

  const save = async () => {
    if (!rule || problem) return setError(problem)
    setSaving(true)
    const { ok, data } = await api<{ error?: string }>('/api/admin/ecom/country-prices', {
      method: 'PUT',
      json: { ...rule, rateSource: f.rateSource.trim() || null, note: f.note.trim() || null },
    })
    setSaving(false)
    if (!ok) return setError(data?.error ?? 'generic')
    toast.success(t('pricing.countries.saved'))
    onSaved()
  }

  // A rule's problem shows once the rate and its date are in; a save's error always.
  const shown = error ?? (f.currency && f.rate && f.rateAsOf ? problem : null)
  const say = (code: string) => (t.has(`pricing.countries.error.${code}`) ? t(`pricing.countries.error.${code}`) : t('pricing.countries.error.generic'))
  return (
    <Dialog
      open={!!start}
      onClose={onClose}
      size="lg"
      title={t('pricing.countries.dialogTitle', { country })}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>{t('pricing.countries.cancel')}</FormButton>
          <FormButton type="button" pending={saving} disabled={!!problem} onClick={save}>{t('pricing.countries.save')}</FormButton>
        </>
      }
    >
      <div className="space-y-4">
        <FormGrid cols={3}>
          <FormField label={t('pricing.countries.field.currency')} htmlFor="cp-currency">
            <TextInput id="cp-currency" value={f.currency} maxLength={3} onChange={e => setF({ ...f, currency: e.target.value })} />
          </FormField>
          <FormField label={t('pricing.countries.field.rate')} htmlFor="cp-rate" hint={t('pricing.countries.field.rateHint')}>
            <NumberInput id="cp-rate" value={f.rate} step="any" min={0} onChange={e => setF({ ...f, rate: e.target.value })} />
          </FormField>
          <FormField label={t('pricing.countries.field.rateAsOf')}>
            <DatePicker value={f.rateAsOf} onChange={v => setF({ ...f, rateAsOf: v })} aria-label={t('pricing.countries.field.rateAsOf')} />
          </FormField>
          <FormField label={t('pricing.countries.field.factor')} htmlFor="cp-factor" hint={t('pricing.countries.field.factorHint')}>
            <NumberInput id="cp-factor" value={f.factor} step="0.05" min={0.5} max={5} onChange={e => setF({ ...f, factor: e.target.value })} />
          </FormField>
          <FormField label={t('pricing.countries.field.rounding')} span={2}>
            <SegmentedControl
              options={ROUNDINGS.map(r => ({ value: r, label: t(`pricing.countries.rounding.${r}`) }))}
              value={f.rounding}
              onChange={r => setF({ ...f, rounding: r })}
              ariaLabel={t('pricing.countries.field.rounding')}
            />
          </FormField>
          <FormField label={t('pricing.countries.field.source')} htmlFor="cp-source" span={3}>
            <TextInput id="cp-source" value={f.rateSource} maxLength={64} onChange={e => setF({ ...f, rateSource: e.target.value })} />
          </FormField>
        </FormGrid>

        <div>
          <p className="mb-1 text-sm font-medium text-foreground">{t('pricing.countries.preview.title')}</p>
          <p className="mb-2 text-xs text-foreground-muted">{t('pricing.countries.preview.hint')}</p>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-start text-xs text-foreground-muted">
                <th className="py-1 text-start font-medium">{t('pricing.countries.preview.plan')}</th>
                <th className="py-1 text-end font-medium">{t('pricing.countries.preview.india')}</th>
                <th className="py-1 text-end font-medium">{t('pricing.countries.preview.computed')}</th>
                <th className="py-1 ps-3 text-end font-medium">{t('pricing.countries.preview.own')}</th>
              </tr>
            </thead>
            <tbody>
              {plans.flatMap(p =>
                p.sizes.map(s => {
                  const key = `${p.slug}:${s.size}`
                  const computed = rule && cur && !problem ? localMonthly(rule, s.monthInr) : null
                  const charged = rule ? ownPlanPrice(rule, p.slug, s.size) : null
                  return (
                    <tr key={key} className="border-t border-border-default" data-testid={`cp-row-${key}`}>
                      <td className="py-1.5">{p.name} · {s.size}</td>
                      <td className="py-1.5 text-end tabular-nums text-foreground-muted">{rupees(s.monthInr, { fractionDigits: Number.isInteger(s.monthInr) ? 0 : 2 })}</td>
                      <td className={`py-1.5 text-end tabular-nums ${charged ? 'text-foreground-muted line-through' : ''}`}>{computed != null && cur ? show(computed, cur) : '–'}</td>
                      <td className="py-1.5 ps-3">
                        <NumberInput
                          aria-label={t('pricing.countries.preview.ownFor', { plan: `${p.name} · ${s.size}` })}
                          className="ms-auto w-24 text-end"
                          value={own[key] ?? ''}
                          step="any"
                          min={0}
                          onChange={e => setOwn({ ...own, [key]: e.target.value })}
                        />
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        <FormField label={t('pricing.countries.field.note')} htmlFor="cp-note">
          <TextArea id="cp-note" rows={2} maxLength={500} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} />
        </FormField>
        {shown && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{say(shown)}</p>}
      </div>
    </Dialog>
  )
}
