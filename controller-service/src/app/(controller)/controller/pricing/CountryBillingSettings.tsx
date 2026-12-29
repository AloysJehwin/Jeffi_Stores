'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { PLATFORM_PROVIDERS, RUPEE, providerFor } from '@jeffi/pricing'
import { api } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/card'
import { FormButton, FormField, TextInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { useActionToast } from '@/components/admin/kit/toast'

/** The part of GET /api/admin/ecom/country-prices these settings read. */
export interface BillingSettingsView {
  billed: string[]
  canDecide: boolean
  lut: { number?: string | null; year?: string | null } | null
  /** The letter of each financial year: { '2026-27': 'AD33…' }. */
  luts?: Record<string, string>
  /** This financial year, as a letter names it: '2026-27'. */
  lutYear: string
}

const BASE = '/api/admin/ecom/country-prices/billing'
/** Rupees, then every currency a provider we could use charges. */
const CURRENCIES = [...new Set([RUPEE, ...PLATFORM_PROVIDERS.flatMap(p => p.currencies)])].filter(c => c === RUPEE || !!providerFor(c))
const yearsAround = (year: string) => [-1, 0, 1].map(n => Number(year.slice(0, 4)) + n).map(y => `${y}-${String(y + 1).slice(-2)}`)

/** Beside the countries' prices: the currencies bills are charged in and the export invoices' LUT of each financial year
 *  (an invoice names the one of the year it was charged in), both the founder's. */
export default function CountryBillingSettings({ view, onSaved }: { view: BillingSettingsView; onSaved: () => void }) {
  const t = useTranslations('controller.console')
  const toast = useActionToast()
  const letterOf = (y: string) => view.luts?.[y] ?? (view.lut?.year === y ? view.lut.number ?? '' : '')
  const [ticked, setTicked] = useState(view.billed)
  const [number, setNumber] = useState(letterOf(view.lutYear))
  const [year, setYear] = useState(view.lutYear)
  const [busy, setBusy] = useState<'billed' | 'lut' | null>(null)
  const holds = !!letterOf(view.lutYear)
  const pickYear = (y: string) => (setYear(y), setNumber(letterOf(y)))

  const save = async (part: 'billed' | 'lut') => {
    setBusy(part)
    const json = part === 'billed' ? { currencies: ticked } : { lut: { number, year } }
    const { ok, data } = await api<{ error?: string }>(BASE, { method: 'PUT', json })
    setBusy(null)
    if (!ok) return toast.error(t(data?.error === 'founderOnly' ? 'pricing.countries.error.founderOnly' : 'pricing.countries.error.generic'))
    toast.success(t(part === 'billed' ? 'pricing.countries.charge.saved' : 'pricing.countries.lut.saved'))
    onSaved()
  }
  const onlyFounder = <p className="mt-3 text-xs text-foreground-muted">{t('pricing.countries.founderOnly')}</p>

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={t('pricing.countries.charge.title')} hint={t('pricing.countries.charge.hint')}>
        <div className="flex flex-wrap gap-x-4 gap-y-2" role="group" aria-label={t('pricing.countries.charge.title')}>
          {CURRENCIES.map(c => (
            <label key={c} className="inline-flex items-center gap-2 text-sm tabular-nums">
              <input
                type="checkbox"
                data-testid={`charge-${c}`}
                checked={c === RUPEE || ticked.includes(c)}
                disabled={c === RUPEE || !view.canDecide || busy !== null}
                onChange={e => setTicked(e.target.checked ? [...ticked, c] : ticked.filter(x => x !== c))}
              />
              {c}
            </label>
          ))}
        </div>
        {view.canDecide ? (
          <FormButton type="button" className="mt-3" pending={busy === 'billed'} onClick={() => save('billed')}>
            {t('pricing.countries.charge.save')}
          </FormButton>
        ) : (
          onlyFounder
        )}
      </Card>
      <Card title={t('pricing.countries.lut.title')} hint={t('pricing.countries.lut.hint')}>
        {!holds && <p className="mb-3 text-sm text-amber-700 dark:text-amber-400">{t('pricing.countries.lut.missing', { year: view.lutYear })}</p>}
        <div className="flex flex-wrap items-end gap-3">
          <FormField label={t('pricing.countries.lut.number')} htmlFor="cp-lut">
            <TextInput id="cp-lut" value={number} maxLength={32} disabled={!view.canDecide} onChange={e => setNumber(e.target.value)} />
          </FormField>
          <FormField label={t('pricing.countries.lut.year')}>
            <SegmentedControl
              options={yearsAround(view.lutYear).map(y => ({ value: y, label: y }))}
              value={year}
              onChange={pickYear}
              ariaLabel={t('pricing.countries.lut.year')}
              disabled={!view.canDecide}
            />
          </FormField>
        </div>
        {view.canDecide ? (
          <FormButton type="button" className="mt-3" pending={busy === 'lut'} onClick={() => save('lut')}>
            {t('pricing.countries.lut.save')}
          </FormButton>
        ) : (
          onlyFounder
        )}
      </Card>
    </div>
  )
}
