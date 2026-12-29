'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatMoney } from '@jeffi/i18n'
import { localMonthly, localUnit, ownItemPrice, ownPlanPrice, ruleProblem, type CountryPriceRule, type PriceRounding } from '@jeffi/pricing'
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
/** A Showcase item: India's price (GST in it), and whether it is charged every month. */
export interface ItemTotals {
  id: string
  inr: number
  monthly: boolean
}
/** `updatedAt`: the open draft the edit starts from, or null when it starts from none. */
export type DraftValues = CountryPriceRule & { rateSource: string | null; note: string | null; updatedAt?: string | null }

const ROUNDINGS: PriceRounding[] = ['whole', 'nine', 'cents']
const num = (s: string) => (s.trim() === '' ? NaN : Number(s.replace(',', '.')))
const typed = (own: Record<string, string>) => Object.entries(own).filter(([, v]) => v.trim()).map(([k, v]) => [k, num(v)] as const)
const asText = (prices: Record<string, number> | undefined) => Object.fromEntries(Object.entries(prices ?? {}).map(([k, v]) => [k, String(v)]))

// A price: its name, India's total, the computed price and the own one. Four columns from md up; on a phone the name and the
// own price on one line, India and the computed price under them.
const ROW = 'grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-x-3 md:grid-cols-[minmax(0,1fr)_7rem_7rem_6rem]'

function PriceHead({ first, india, computed, own }: { first: string; india: string; computed: string; own: string }) {
  return (
    <div className={`${ROW} pb-1 text-xs font-medium text-foreground-muted max-md:hidden`} aria-hidden="true">
      <span>{first}</span>
      <span className="text-end">{india}</span>
      <span className="text-end">{computed}</span>
      <span className="text-end">{own}</span>
    </div>
  )
}

function PriceRow(p: { testId: string; label: ReactNode; india: string; computed: string; struck: boolean; indiaLabel: string; computedLabel: string; children: ReactNode }) {
  return (
    <div className={`${ROW} border-t border-border-default py-1.5 text-sm`} data-testid={p.testId}>
      <span className="min-w-0 break-words">{p.label}</span>
      <div className="col-span-2 row-start-2 flex flex-wrap gap-x-3 text-xs tabular-nums text-foreground-muted md:contents md:text-sm">
        <span className="md:text-end">
          <span className="md:sr-only">{p.indiaLabel} </span>
          {p.india}
        </span>
        <span className={`md:text-end ${p.struck ? 'line-through' : 'md:text-foreground'}`}>
          <span className="md:sr-only">{p.computedLabel} </span>
          {p.computed}
        </span>
      </div>
      <div className="col-start-2 row-start-1 md:col-start-auto md:row-start-auto">{p.children}</div>
    </div>
  )
}

/**
 * A country's draft: rate and its date, factor, rounding, own plan and Showcase prices, with each price as it would be.
 * A bottom sheet on a phone (kit Dialog), its fields one below the other. `onChanged`: the draft was saved by someone else
 * meanwhile.
 */
export default function CountryDraftDialog({ start, plans, items = [], onClose, onSaved, onChanged }: {
  start: DraftValues | null
  plans: PlanTotals[]
  items?: ItemTotals[]
  onClose: () => void
  onSaved: () => void
  onChanged?: () => void
}) {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const toast = useActionToast()
  const rupees = usePlatformMoney()
  const [f, setF] = useState({ currency: '', rate: '', rateAsOf: '', rateSource: '', factor: '1', rounding: 'whole' as PriceRounding, note: '' })
  const [own, setOwn] = useState<Record<string, string>>({})
  const [ownItems, setOwnItems] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!start) return
    setF({ currency: start.currency, rate: String(start.rate || ''), rateAsOf: start.rateAsOf, rateSource: start.rateSource ?? '', factor: String(start.factor), rounding: start.rounding, note: start.note ?? '' })
    setOwn(Object.fromEntries(Object.entries(start.planPrices).flatMap(([slug, sizes]) => Object.entries(sizes).map(([size, v]) => [`${slug}:${size}`, String(v)]))))
    setOwnItems(asText(start.itemPrices))
    setError(null)
  }, [start])

  const rule: CountryPriceRule | null = useMemo(() => {
    if (!start) return null
    const planPrices: CountryPriceRule['planPrices'] = {}
    for (const [key, v] of typed(own)) {
      const [slug, size] = key.split(':')
      ;(planPrices[slug] ??= {})[size] = v
    }
    const itemPrices = Object.fromEntries(typed(ownItems))
    return { country: start.country, currency: f.currency.trim().toUpperCase(), rate: num(f.rate), rateAsOf: f.rateAsOf, factor: num(f.factor), rounding: f.rounding, planPrices, itemPrices }
  }, [start, f, own, ownItems])
  const problem = rule ? ruleProblem(rule) : null
  const country = start ? new Intl.DisplayNames([locale], { type: 'region' }).of(start.country) ?? start.country : ''
  const cur = rule && /^[A-Z]{3}$/.test(rule.currency) ? rule.currency : null
  const show = (v: number, currency: string) => formatMoney(v, { currency, locale, fractionDigits: Number.isInteger(v) ? 0 : 2 })
  const inr = (v: number) => rupees(v, { fractionDigits: Number.isInteger(v) ? 0 : 2 })
  const sound = rule && cur && !problem ? rule : null
  const labels = { indiaLabel: t('pricing.countries.preview.india'), computedLabel: t('pricing.countries.preview.computed') }
  const ownInput = (label: string, value: string, set: (v: string) => void) => (
    <NumberInput aria-label={t('pricing.countries.preview.ownFor', { plan: label })} className="w-full text-end" value={value} step="any" min={0} onChange={e => set(e.target.value)} />
  )

  const save = async () => {
    if (!rule || problem) return setError(problem)
    setSaving(true)
    const { ok, data } = await api<{ error?: string }>('/api/admin/ecom/country-prices', {
      method: 'PUT',
      json: { ...rule, rateSource: f.rateSource.trim() || null, note: f.note.trim() || null, updatedAt: start?.updatedAt ?? null },
    })
    setSaving(false)
    if (!ok && data?.error === 'changed' && onChanged) return onChanged()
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
            <TextInput
              id="cp-currency"
              value={f.currency}
              maxLength={3}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              onChange={e => setF({ ...f, currency: e.target.value })}
            />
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

        <section>
          <p className="mb-1 text-sm font-medium text-foreground">{t('pricing.countries.preview.title')}</p>
          <p className="mb-2 text-xs text-foreground-muted">{t('pricing.countries.preview.hint')}</p>
          <PriceHead first={t('pricing.countries.preview.plan')} india={labels.indiaLabel} computed={labels.computedLabel} own={t('pricing.countries.preview.own')} />
          {plans.flatMap(p =>
            p.sizes.map(s => {
              const key = `${p.slug}:${s.size}`
              const label = `${p.name} · ${s.size}`
              return (
                <PriceRow
                  key={key}
                  testId={`cp-row-${key}`}
                  label={label}
                  india={inr(s.monthInr)}
                  computed={sound && cur ? show(localMonthly(sound, s.monthInr), cur) : '–'}
                  struck={!!(rule && ownPlanPrice(rule, p.slug, s.size))}
                  {...labels}
                >
                  {ownInput(label, own[key] ?? '', v => setOwn({ ...own, [key]: v }))}
                </PriceRow>
              )
            })
          )}
        </section>

        {items.length > 0 && (
          <section>
            <p className="mb-1 text-sm font-medium text-foreground">{t('pricing.countries.items.title')}</p>
            <p className="mb-2 text-xs text-foreground-muted">{t('pricing.countries.items.hint')}</p>
            <PriceHead first={t('pricing.countries.items.item')} india={labels.indiaLabel} computed={labels.computedLabel} own={t('pricing.countries.preview.own')} />
            {items.map(i => {
              const label = t.has(`pricing.countries.item.${i.id}`) ? t(`pricing.countries.item.${i.id}`) : i.id
              const computed = sound && cur ? (i.monthly ? localMonthly(sound, i.inr) : localUnit(sound, i.inr)) : null
              return (
                <PriceRow
                  key={i.id}
                  testId={`cp-item-${i.id}`}
                  label={label}
                  india={inr(i.inr)}
                  computed={computed != null && cur ? show(computed, cur) : '–'}
                  struck={!!(rule && ownItemPrice(rule, i.id))}
                  {...labels}
                >
                  {ownInput(label, ownItems[i.id] ?? '', v => setOwnItems({ ...ownItems, [i.id]: v }))}
                </PriceRow>
              )
            })}
          </section>
        )}

        <FormField label={t('pricing.countries.field.note')} htmlFor="cp-note">
          <TextArea id="cp-note" rows={2} maxLength={500} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} />
        </FormField>
        {shown && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{say(shown)}</p>}
      </div>
    </Dialog>
  )
}
