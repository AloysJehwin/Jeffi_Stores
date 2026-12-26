'use client'

import { useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { Percent, Plus, Save, Trash2 } from 'lucide-react'
import { COUNTRIES, taxAddedAtCheckout } from '@jeffi/i18n'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import AdminSelect from '@/components/admin/AdminSelect'
import Ltr from '@/components/ui/Ltr'
import Toggle from '@/components/ui/Toggle'
import { Card, PageHeader } from '@/components/admin/kit/layout'
import { ActionButton } from '@/components/admin/kit/actions'
import { PrimarySlot } from '@/components/admin/kit/core'
import { FormButton, FormField, NumberInput, TextInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { EmptyState } from '@/components/admin/kit/states'
import { addressFormat } from '@/lib/shared/address-formats'
import { ap } from '@/lib/shared/admin-path'
import { usualRates, type StoredTaxRate } from '@/lib/tax/rates'

// Settings > Taxes (stores outside India). The switch, how prices are meant and the list of rates save as a whole.

type Draft = Omit<StoredTaxRate, 'id' | 'rate' | 'regionName'> & { key: string; id: string | null; rate: string }

const toDraft = ({ regionName: _name, ...r }: StoredTaxRate): Draft => ({ ...r, key: r.id, rate: String(r.rate) })

const iconBtn =
  'inline-flex h-control w-control items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-secondary hover:text-foreground disabled:opacity-40 disabled:pointer-events-none'

interface Props {
  initialRates: StoredTaxRate[]
  charge: boolean
  pricesIncludeTax?: boolean
  storeCountry: string
  taxId: string
}

export default function TaxesClient({ initialRates, charge: charges, pricesIncludeTax, storeCountry, taxId }: Props) {
  const t = useTranslations('admin.commerce.taxes')
  const locale = useLocale()
  const { showToast } = useToast()
  const canWrite = useCanWrite('settings:write')
  const [charge, setCharge] = useState(charges)
  const [included, setIncluded] = useState(pricesIncludeTax ?? !taxAddedAtCheckout(storeCountry))
  const [drafts, setDrafts] = useState<Draft[]>(() => initialRates.map(toDraft))
  // What the page last loaded: the route deletes only these, and refuses a save when the table holds others.
  const [loadedIds, setLoadedIds] = useState<string[]>(() => initialRates.map(r => r.id))
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState<{ message: string; rate: number | null } | null>(null)
  const added = useRef(0)

  const countries = useMemo(() => {
    let display: Intl.DisplayNames | null = null
    try {
      display = new Intl.DisplayNames([locale], { type: 'region' })
    } catch {
      display = null
    }
    return Object.values(COUNTRIES)
      .map(c => ({ value: c.code, label: display?.of(c.code) ?? c.english }))
      .sort((a, b) => a.label.localeCompare(b.label, locale))
  }, [locale])
  const home = countries.find(c => c.value === storeCountry)?.label ?? storeCountry
  const usual = usualRates(storeCountry)

  const patch = (i: number, change: Partial<Draft>) => setDrafts(list => list.map((d, j) => (j === i ? { ...d, ...change } : d)))
  const add = (rates: Omit<Draft, 'key' | 'id'>[]) =>
    setDrafts(list => [...list, ...rates.map(r => ({ ...r, key: `new-${(added.current += 1)}`, id: null }))])
  const addRate = () =>
    add([{ name: drafts.at(-1)?.name ?? usual[0]?.name ?? '', country: storeCountry, region: null, taxClass: 'standard', rate: '', onTop: false, onShipping: true }])
  const addUsual = () => add(usual.map(r => ({ ...r, rate: String(r.rate) })))

  async function save() {
    setSaving(true)
    setFailed(null)
    const rates = drafts.map(({ key: _key, ...d }) => ({ ...d, rate: d.rate.trim() === '' ? null : Number(d.rate) }))
    const res = await fetch('/api/admin/taxes', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ charge, pricesIncludeTax: included, rates, loadedIds }),
    }).catch(() => null)
    const d = res ? await res.json().catch(() => null) : null
    setSaving(false)
    if (res?.ok && Array.isArray(d?.rates)) {
      const saved = d.rates as StoredTaxRate[]
      setDrafts(saved.map(toDraft))
      setLoadedIds(saved.map(r => r.id))
      showToast(t('saved'), 'success')
      return
    }
    const message = typeof d?.error === 'string' ? d.error : t('errors.saveFailed')
    setFailed({ message, rate: typeof d?.rate === 'number' ? d.rate : null })
    showToast(message, 'error')
  }

  const actions = (
    <>
      <ActionButton action={{ label: t('addRate'), icon: Plus, onClick: addRate, scope: 'settings:write', compact: true }} />
      <PrimarySlot>
        <ActionButton variant="primary" primaryAction action={{ label: t('save'), icon: Save, onClick: save, scope: 'settings:write', busy: saving, compact: true }} />
      </PrimarySlot>
    </>
  )

  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
      <PageHeader title={t('title')} description={t('description')} actions={actions} />
      {failed && (
        <p role="alert" className="rounded-lg border border-red-500/40 px-3 py-2 text-sm text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">
          {failed.rate != null ? t('errorInRate', { number: failed.rate + 1, message: failed.message }) : failed.message}
        </p>
      )}
      <Card title={t('charge')} hint={t('chargeHint')} action={<Toggle checked={charge} onChange={setCharge} disabled={!canWrite} ariaLabel={t('charge')} />}>
        <div className="grid gap-4 md:grid-cols-2">
          <FormField label={t('prices')} hint={included ? t('includedHint') : t('notIncludedHint')}>
            <SegmentedControl
              ariaLabel={t('prices')}
              value={included ? 'in' : 'out'}
              options={[
                { value: 'in', label: t('included') },
                { value: 'out', label: t('notIncluded') },
              ]}
              onChange={v => canWrite && setIncluded(v === 'in')}
            />
          </FormField>
          <FormField label={t('taxId')}>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-foreground">
              {taxId ? <Ltr>{taxId}</Ltr> : <span className="text-foreground-muted">{t('noTaxId')}</span>}
              <Link href={ap('/admin/settings/site-controls?tab=store')} className="text-accent-600 hover:underline dark:text-accent-400">
                {t('changeTaxId')}
              </Link>
            </p>
          </FormField>
        </div>
      </Card>
      {drafts.length === 0 ? (
        <EmptyState
          icon={<Percent className="h-5 w-5" />}
          title={t('emptyTitle')}
          body={usual.length ? `${t('emptyBody', { country: home })} ${t('usualNote')}` : t('emptyBody', { country: home })}
          actionNode={
            canWrite ? (
              <FormButton type="button" icon={Plus} onClick={usual.length ? addUsual : addRate}>
                {usual.length ? t('addUsual', { country: home }) : t('addRate')}
              </FormButton>
            ) : undefined
          }
        />
      ) : (
        <Card title={t('rates')} hint={COUNTRIES[storeCountry]?.eu ? `${t('ratesHint')} ${t('ratesHintEu', { country: home })}` : t('ratesHint')}>
          <ul className="divide-y divide-border-default">
            {drafts.map((d, i) => {
              const regions = addressFormat(d.country).regions ?? []
              const id = `rate-${d.key}`
              return (
                <li key={d.key} aria-label={t('rateNumber', { number: i + 1 })} className="py-4 first:pt-0 last:pb-0">
                  <div className="flex items-start gap-2">
                    <div className="grid min-w-0 flex-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <FormField label={t('country')}>
                        <AdminSelect ariaLabel={t('country')} value={d.country} disabled={!canWrite} options={countries} onChange={country => country && patch(i, { country, region: null, onTop: false })} />
                      </FormField>
                      {regions.length > 0 && (
                        <FormField label={t('region')}>
                          <AdminSelect
                            ariaLabel={t('region')}
                            value={d.region ?? ''}
                            disabled={!canWrite}
                            options={[{ value: '', label: t('wholeCountry') }, ...regions.map(r => ({ value: r.code, label: r.name }))]}
                            onChange={code => patch(i, { region: code || null, onTop: !!code && d.onTop })}
                          />
                        </FormField>
                      )}
                      <FormField label={t('name')} htmlFor={`${id}-name`}>
                        <TextInput id={`${id}-name`} value={d.name} maxLength={40} disabled={!canWrite} placeholder={t('namePlaceholder')} onChange={e => patch(i, { name: e.target.value })} />
                      </FormField>
                      <FormField label={t('rate')} htmlFor={`${id}-rate`}>
                        <NumberInput id={`${id}-rate`} min={0} max={99.999} step="any" value={d.rate} disabled={!canWrite} onChange={e => patch(i, { rate: e.target.value })} />
                      </FormField>
                      <FormField label={t('class')}>
                        <SegmentedControl
                          ariaLabel={t('class')}
                          value={d.taxClass}
                          options={[
                            { value: 'standard', label: t('standard') },
                            { value: 'reduced', label: t('reduced') },
                          ]}
                          onChange={v => canWrite && patch(i, { taxClass: v === 'reduced' ? 'reduced' : 'standard' })}
                        />
                      </FormField>
                      <div className="flex flex-col justify-end gap-2 text-sm text-foreground sm:col-span-2">
                        <span className="flex items-center gap-3">
                          <Toggle checked={d.onShipping} onChange={v => patch(i, { onShipping: v })} disabled={!canWrite} ariaLabel={t('onShipping')} />
                          {t('onShipping')}
                        </span>
                        {d.region && (
                          <span className="flex items-center gap-3">
                            <Toggle checked={d.onTop} onChange={v => patch(i, { onTop: v })} disabled={!canWrite} ariaLabel={t('onTop')} />
                            {t('onTop')}
                          </span>
                        )}
                      </div>
                    </div>
                    <button type="button" className={iconBtn} onClick={() => setDrafts(list => list.filter((_, j) => j !== i))} disabled={!canWrite} aria-label={t('remove')} title={t('remove')}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>
      )}
    </div>
  )
}
