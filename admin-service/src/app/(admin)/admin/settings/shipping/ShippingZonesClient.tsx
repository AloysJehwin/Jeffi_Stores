'use client'

import { useMemo, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowDown, ArrowUp, MapPin, Plus, Save, Trash2, X } from 'lucide-react'
import { COUNTRIES } from '@jeffi/i18n'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import AdminSelect from '@/components/admin/AdminSelect'
import Toggle from '@/components/ui/Toggle'
import { Card, PageHeader } from '@/components/admin/kit/layout'
import { ActionButton } from '@/components/admin/kit/actions'
import { PrimarySlot } from '@/components/admin/kit/core'
import { FormButton, FormField, NumberInput, TextArea, TextInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { EmptyState } from '@/components/admin/kit/states'
import { ANY_COUNTRY, type ShippingZone } from '@/lib/shipping/zones'

// Settings > Shipping zones (stores outside India). The list saves as a whole, in its order: the first zone that takes
// an address prices it (lib/shipping/zones).

type Band = { upToKg: string; price: string }
type Draft = {
  key: string
  id: string | null
  name: string
  countries: string[]
  postcodes: string
  byWeight: boolean
  baseRate: string
  bands: Band[]
  freeThreshold: string
  transitMin: string
  transitMax: string
  isActive: boolean
}

const text = (n: number | null | undefined) => (n == null ? '' : String(n))
const numOrNull = (s: string) => (s.trim() === '' ? null : Number(s))

function toDraft(z: ShippingZone): Draft {
  return {
    key: z.id,
    id: z.id,
    name: z.name,
    countries: z.countries,
    postcodes: z.postcodes.join('\n'),
    byWeight: z.weightBands.length > 0,
    // A zone priced by weight stores 0 here; showing it would turn into free delivery on a switch to a flat price.
    baseRate: z.weightBands.length ? '' : text(z.baseRate),
    bands: z.weightBands.map(b => ({ upToKg: String(b.upToKg), price: String(b.price) })),
    freeThreshold: text(z.freeThreshold),
    transitMin: text(z.transitDaysMin),
    transitMax: text(z.transitDaysMax),
    isActive: z.isActive,
  }
}

const blankBand = (b: Band) => b.upToKg.trim() === '' && b.price.trim() === ''

/**
 * What the route's zonesInputSchema reads. A blank price or weight goes as null for the route to refuse: only a typed
 * 0 means free, and a zone priced by weight never sends its hidden flat price. Postcodes split on commas and lines
 * only: a UK postcode has a space.
 */
function toInput(d: Draft) {
  return {
    id: d.id,
    name: d.name,
    countries: d.countries,
    postcodes: d.postcodes.split(/[\n,]+/).map(s => s.trim()).filter(Boolean),
    baseRate: d.byWeight ? null : numOrNull(d.baseRate),
    weightBands: d.byWeight ? d.bands.filter(b => !blankBand(b)).map(b => ({ upToKg: numOrNull(b.upToKg), price: numOrNull(b.price) })) : [],
    freeThreshold: numOrNull(d.freeThreshold),
    transitDaysMin: numOrNull(d.transitMin),
    transitDaysMax: numOrNull(d.transitMax),
    isActive: d.isActive,
  }
}

const iconBtn =
  'inline-flex h-control w-control items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-secondary hover:text-foreground disabled:opacity-40 disabled:pointer-events-none'

export default function ShippingZonesClient({ initialZones, storeCountry, currency }: { initialZones: ShippingZone[]; storeCountry: string; currency: string }) {
  const t = useTranslations('admin.commerce.shippingZones')
  const locale = useLocale()
  const { showToast } = useToast()
  const canWrite = useCanWrite('settings:write')
  const [drafts, setDrafts] = useState<Draft[]>(() => initialZones.map(toDraft))
  // What the page last loaded: the route deletes only these, and refuses a save when the table holds others.
  const [loadedIds, setLoadedIds] = useState<string[]>(() => initialZones.map(z => z.id))
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState<{ message: string; zone: number | null } | null>(null)
  const added = useRef(0)

  const names = useMemo(() => {
    let display: Intl.DisplayNames | null = null
    try {
      display = new Intl.DisplayNames([locale], { type: 'region' })
    } catch {
      display = null
    }
    const all = Object.values(COUNTRIES).map(c => ({ code: c.code, name: display?.of(c.code) ?? c.english }))
    return { list: all.sort((a, b) => a.name.localeCompare(b.name, locale)), of: (code: string) => (code === ANY_COUNTRY ? t('everyOtherCountry') : (all.find(c => c.code === code)?.name ?? code)) }
  }, [locale, t])
  const eu = useMemo(() => Object.values(COUNTRIES).filter(c => c.eu && c.code !== storeCountry).map(c => c.code), [storeCountry])

  const patch = (i: number, change: Partial<Draft>) => setDrafts(list => list.map((d, j) => (j === i ? { ...d, ...change } : d)))
  const move = (i: number, by: -1 | 1) =>
    setDrafts(list => {
      const next = [...list]
      ;[next[i], next[i + by]] = [next[i + by], next[i]]
      return next
    })
  const addZone = () => {
    added.current += 1
    const first = drafts.length === 0
    setDrafts(list => [
      ...list,
      { key: `new-${added.current}`, id: null, name: '', countries: first ? [storeCountry] : [], postcodes: '', byWeight: false, baseRate: '', bands: [], freeThreshold: '', transitMin: '', transitMax: '', isActive: true },
    ])
  }

  async function save() {
    setSaving(true)
    setFailed(null)
    const res = await fetch('/api/admin/shipping-zones', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ zones: drafts.map(toInput), loadedIds }),
    }).catch(() => null)
    const d = res ? await res.json().catch(() => null) : null
    setSaving(false)
    if (res?.ok && Array.isArray(d?.zones)) {
      const saved = d.zones as ShippingZone[]
      setDrafts(saved.map(toDraft))
      setLoadedIds(saved.map(z => z.id))
      showToast(t('saved'), 'success')
      return
    }
    const message = typeof d?.error === 'string' ? d.error : t('errors.saveFailed')
    setFailed({ message, zone: typeof d?.zone === 'number' ? d.zone : null })
    showToast(message, 'error')
  }

  const actions = (
    <>
      <ActionButton action={{ label: t('addZone'), icon: Plus, onClick: addZone, scope: 'settings:write', compact: true }} />
      <PrimarySlot>
        <ActionButton variant="primary" primaryAction action={{ label: t('save'), icon: Save, onClick: save, scope: 'settings:write', busy: saving, compact: true }} />
      </PrimarySlot>
    </>
  )

  return (
    <div className="space-y-5 max-md:space-y-4">
      <PageHeader title={t('title')} description={t('description')} actions={actions} />
      {failed && (
        <p role="alert" className="rounded-lg border border-red-500/40 px-3 py-2 text-sm text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">
          {failed.zone != null ? t('errorInZone', { number: failed.zone + 1, message: failed.message }) : failed.message}
        </p>
      )}
      {drafts.length === 0 && (
        <EmptyState
          icon={<MapPin className="h-5 w-5" />}
          title={t('emptyTitle')}
          body={t('emptyBody')}
          actionNode={canWrite ? <FormButton type="button" icon={Plus} onClick={addZone}>{t('addZone')}</FormButton> : undefined}
        />
      )}
      {drafts.map((d, i) => {
        const options = [
          ...(d.countries.includes(ANY_COUNTRY) ? [] : [{ value: ANY_COUNTRY, label: t('everyOtherCountry') }]),
          ...names.list.filter(c => !d.countries.includes(c.code)).map(c => ({ value: c.code, label: c.name })),
        ]
        const title = d.name.trim() || t('zoneNumber', { number: i + 1 })
        return (
          <Card
            key={d.key}
            title={title}
            hint={failed?.zone === i ? failed.message : undefined}
            action={
              <div className="flex items-center gap-1">
                <button type="button" className={iconBtn} onClick={() => move(i, -1)} disabled={!canWrite || i === 0} aria-label={t('moveUp')} title={t('moveUp')}>
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button type="button" className={iconBtn} onClick={() => move(i, 1)} disabled={!canWrite || i === drafts.length - 1} aria-label={t('moveDown')} title={t('moveDown')}>
                  <ArrowDown className="h-4 w-4" />
                </button>
                <button type="button" className={iconBtn} onClick={() => setDrafts(list => list.filter((_, j) => j !== i))} disabled={!canWrite} aria-label={t('remove')} title={t('remove')}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            }
          >
            <div className="grid gap-4 md:grid-cols-2">
              <FormField label={t('name')} htmlFor={`zone-${d.key}-name`}>
                <TextInput id={`zone-${d.key}-name`} value={d.name} maxLength={100} disabled={!canWrite} placeholder={t('namePlaceholder')} onChange={e => patch(i, { name: e.target.value })} />
              </FormField>
              <div className="flex items-end justify-between gap-3">
                <span className="text-sm text-foreground">{t('active')}</span>
                <Toggle checked={d.isActive} onChange={v => patch(i, { isActive: v })} disabled={!canWrite} ariaLabel={t('active')} />
              </div>
              <FormField label={t('countries')} hint={t('countriesHint')} span={2}>
                <div className="space-y-2">
                  {d.countries.length > 0 && (
                    <ul className="flex flex-wrap gap-1.5">
                      {d.countries.map(code => (
                        <li key={code} className="inline-flex items-center gap-1 rounded-full border border-border-default bg-surface ps-2.5 pe-1 py-0.5 text-xs text-foreground">
                          {names.of(code)}
                          <button
                            type="button"
                            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-foreground-muted hover:bg-surface-secondary hover:text-foreground disabled:opacity-40 max-md:relative max-md:hit-44"
                            onClick={() => patch(i, { countries: d.countries.filter(c => c !== code) })}
                            disabled={!canWrite}
                            aria-label={t('removeCountry', { country: names.of(code) })}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <AdminSelect ariaLabel={t('addCountry')} placeholder={t('addCountry')} value="" disabled={!canWrite} options={options} onChange={code => code && patch(i, { countries: [...d.countries, code] })} />
                    </div>
                    <FormButton type="button" variant="secondary" disabled={!canWrite} onClick={() => patch(i, { countries: [...new Set([...d.countries, ...eu])] })}>
                      {t('addEu')}
                    </FormButton>
                  </div>
                </div>
              </FormField>
              <FormField label={t('postcodes')} htmlFor={`zone-${d.key}-postcodes`} hint={t('postcodesHint')} span={2}>
                <TextArea id={`zone-${d.key}-postcodes`} rows={2} value={d.postcodes} disabled={!canWrite} onChange={e => patch(i, { postcodes: e.target.value })} />
              </FormField>
              <FormField label={t('pricing')} span={2}>
                <SegmentedControl
                  ariaLabel={t('pricing')}
                  value={d.byWeight ? 'weight' : 'flat'}
                  options={[
                    { value: 'flat', label: t('flat') },
                    { value: 'weight', label: t('byWeight') },
                  ]}
                  onChange={v => canWrite && patch(i, { byWeight: v === 'weight', bands: v === 'weight' && d.bands.length === 0 ? [{ upToKg: '', price: '' }] : d.bands })}
                />
              </FormField>
              {!d.byWeight && (
                <FormField label={`${t('price')} (${currency})`} htmlFor={`zone-${d.key}-rate`}>
                  <NumberInput id={`zone-${d.key}-rate`} min={0} step="any" value={d.baseRate} disabled={!canWrite} onChange={e => patch(i, { baseRate: e.target.value })} />
                </FormField>
              )}
              {d.byWeight && (
                <FormField label={t('bands')} hint={t('bandsHint')} span={2}>
                  <div className="space-y-2">
                    {d.bands.map((b, k) => (
                      <div key={k} className="flex items-center gap-2">
                        <NumberInput aria-label={t('upToKg')} placeholder={t('upToKg')} min={0} step="any" value={b.upToKg} disabled={!canWrite} onChange={e => patch(i, { bands: d.bands.map((x, m) => (m === k ? { ...x, upToKg: e.target.value } : x)) })} />
                        <NumberInput aria-label={`${t('price')} (${currency})`} placeholder={`${t('price')} (${currency})`} min={0} step="any" value={b.price} disabled={!canWrite} onChange={e => patch(i, { bands: d.bands.map((x, m) => (m === k ? { ...x, price: e.target.value } : x)) })} />
                        <button type="button" className={iconBtn} onClick={() => patch(i, { bands: d.bands.filter((_, m) => m !== k) })} disabled={!canWrite} aria-label={t('removeBand')} title={t('removeBand')}>
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                    <FormButton type="button" variant="secondary" icon={Plus} disabled={!canWrite} onClick={() => patch(i, { bands: [...d.bands, { upToKg: '', price: '' }] })}>
                      {t('addBand')}
                    </FormButton>
                  </div>
                </FormField>
              )}
              <FormField label={`${t('freeThreshold')} (${currency})`} htmlFor={`zone-${d.key}-free`} hint={t('freeThresholdHint')}>
                <NumberInput id={`zone-${d.key}-free`} min={0} step="any" value={d.freeThreshold} disabled={!canWrite} onChange={e => patch(i, { freeThreshold: e.target.value })} />
              </FormField>
              <FormField label={t('transit')} hint={t('transitHint')}>
                <div className="flex items-center gap-2">
                  <NumberInput aria-label={t('transitMin')} placeholder={t('transitMin')} min={0} step={1} value={d.transitMin} disabled={!canWrite} onChange={e => patch(i, { transitMin: e.target.value })} />
                  <NumberInput aria-label={t('transitMax')} placeholder={t('transitMax')} min={0} step={1} value={d.transitMax} disabled={!canWrite} onChange={e => patch(i, { transitMax: e.target.value })} />
                </div>
              </FormField>
            </div>
          </Card>
        )
      })}
    </div>
  )
}
