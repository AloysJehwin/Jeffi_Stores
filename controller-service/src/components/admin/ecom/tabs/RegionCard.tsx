'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Pencil, RefreshCw } from 'lucide-react'
import { COUNTRIES, SUPPORTED_STORE_CURRENCIES, countryInfo } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { ActionButton, FormButton, FormField, useActionToast } from '@/components/admin/kit'
import { StatusBadge } from '@/components/admin/kit/status'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'

// i18n-keys: controller.console.tenantTabs.storeRegion.*

type TaxRegime = 'in_gst' | 'simple' | 'none'
interface Region {
  country: string
  currency: string
  timeZone: string
  taxRegime: TaxRegime
  fyStartMonth: number
  isIndia: boolean
}
interface Status {
  region: Region
  provisioned: boolean
  flagship: boolean
  lockedBy: string[] | null
}
type Draft = Pick<Region, 'country' | 'currency' | 'timeZone' | 'fyStartMonth'>

const HOME = 'IN'
const FIELD_KEY: Record<string, string> = { country: 'country', currency: 'currency', timeZone: 'timeZone', taxRegime: 'taxRegime', fyStartMonth: 'fyStart' }
const ERROR_CODES = new Set(['invalid', 'locked', 'flagship', 'not_found', 'failed'])
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1)

function useNames(locale: string) {
  return useMemo(() => {
    const names = (type: 'region' | 'currency') => {
      try {
        return new Intl.DisplayNames([locale], { type })
      } catch {
        return null
      }
    }
    const region = names('region')
    const currency = names('currency')
    const of = (dn: Intl.DisplayNames | null, code: string, fallback: string) => {
      try {
        return dn?.of(code) ?? fallback
      } catch {
        return fallback
      }
    }
    return {
      country: (c: string) => of(region, c, countryInfo(c)?.english ?? c),
      currency: (c: string) => of(currency, c, c),
      month: (m: number) => {
        try {
          return new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, m - 1, 1)))
        } catch {
          return String(m)
        }
      },
    }
  }, [locale])
}

/** A store's country, currency, time zone, tax regime and financial year; country and currency lock after its first sale. */
export default function RegionCard({ tenantId }: { tenantId: string }) {
  const t = useTranslations('controller.console')
  const k = (key: string, values?: Record<string, string>) => t(`tenantTabs.storeRegion.${key}`, values)
  const names = useNames(useLocale())
  const toast = useActionToast()
  const confirm = useConfirm()
  const canWrite = useCanWrite('ecom_customers')
  const url = `/api/admin/ecom/${tenantId}/region`
  const [status, setStatus] = useState<Status | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoadFailed(false)
    const res = await fetch(url).catch(() => null)
    const data = res?.ok ? await res.json().catch(() => null) : null
    if (data?.region) setStatus(data)
    else setLoadFailed(true)
  }, [url])
  useEffect(() => {
    void load()
  }, [load])

  const countryOptions = useMemo(
    () => Object.keys(COUNTRIES).map(c => ({ value: c, label: names.country(c) })).sort((a, b) => a.label.localeCompare(b.label)),
    [names]
  )

  function failure(data: { code?: string; field?: string; tables?: string[]; error?: string } | null) {
    const code = data?.code && ERROR_CODES.has(data.code) ? data.code : null
    if (code === 'invalid' && data?.field) return k('errors.invalid', { field: k(FIELD_KEY[data.field] ?? 'country') })
    if (code === 'locked') return k('errors.locked', { tables: (data?.tables ?? []).join(', ') })
    return code ? k(`errors.${code}`) : data?.error || k('errors.failed')
  }

  async function send(body: unknown): Promise<{ ok: true; region: Region; provisioned: boolean } | null> {
    const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
    const data = await res?.json().catch(() => null)
    if (res?.ok && data?.region) return data
    toast.error(failure(data ?? null))
    return null
  }

  // A built store has products: leaving India sets their GST rates to 0, and coming back leaves them there.
  function gstNote(d: Draft | null, s: Status | null) {
    if (!d || !s?.provisioned || d.country === s.region.country) return null
    if (s.region.country === HOME) return k('leavingIndia')
    return d.country === HOME ? k('backToIndia') : null
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!draft || !status) return
    const r0 = status.region
    if (draft.country === r0.country && draft.currency === r0.currency && draft.timeZone === r0.timeZone && draft.fyStartMonth === r0.fyStartMonth) {
      setDraft(null)
      return
    }
    const note = gstNote(draft, status)
    if (note && !(await confirm({ title: k('moveTitle', { country: names.country(draft.country) }), message: note, confirmLabel: k('save') }))) return
    setSaving(true)
    // India has one answer for each field, so only its country goes; an empty field takes the country's default.
    const body =
      draft.country === HOME
        ? { country: HOME }
        : {
            country: draft.country,
            ...(draft.currency ? { currency: draft.currency } : {}),
            ...(draft.timeZone ? { timeZone: draft.timeZone } : {}),
            fyStartMonth: draft.fyStartMonth,
          }
    const r = await send({ region: body })
    setSaving(false)
    if (!r) return
    setStatus({ ...status, region: r.region })
    setDraft(null)
    toast.success(r.provisioned ? k('saved') : k('savedNotProvisioned'))
  }

  async function resync() {
    const r = await send({ action: 'resync' })
    if (r) toast.success(k('resynced'))
  }

  if (!status) {
    return (
      <section data-card="" className="rounded-xl border border-border-default p-4 sm:p-5 bg-surface-elevated min-w-0">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-3">{k('title')}</h2>
        {loadFailed ? (
          <div className="flex flex-wrap items-center gap-3 text-sm text-foreground-muted">
            <span>{k('loadFailed')}</span>
            <FormButton type="button" variant="secondary" onClick={() => void load()}>{k('retry')}</FormButton>
          </div>
        ) : (
          <p className="text-sm text-foreground-muted">{k('loading')}</p>
        )}
      </section>
    )
  }

  const { region, provisioned, flagship, lockedBy } = status
  const locked = !!lockedBy?.length
  const editable = canWrite && !flagship
  const zones = draft ? Array.from(new Set([...(countryInfo(draft.country)?.timeZones ?? []), ...(draft.country === region.country ? [region.timeZone] : [])])) : []
  const pickCountry = (c: string) => {
    const info = countryInfo(c)
    // A new country starts from its own currency and first zone; one we can't sell in is left for the server's default.
    setDraft(
      d =>
        d && {
          country: c,
          currency: info && SUPPORTED_STORE_CURRENCIES.includes(info.currency) ? info.currency : '',
          timeZone: info?.timeZones[0] ?? '',
          fyStartMonth: info?.fyStartMonth ?? d.fyStartMonth,
        }
    )
  }
  const india = draft?.country === HOME
  const note = gstNote(draft, status)

  return (
    <section data-card="" className="rounded-xl border border-border-default p-4 sm:p-5 bg-surface-elevated min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-4">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{k('title')}</h2>
          {locked && <StatusBadge status="locked" map={{ locked: { label: k('locked'), tone: 'amber' } }} title={k('lockedHint', { tables: lockedBy!.join(', ') })} />}
          {lockedBy === null && <StatusBadge status="unknown" map={{ unknown: { label: k('lockUnknown'), tone: 'muted' } }} title={k('lockUnknownHint')} />}
        </div>
        {!draft && (
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton
              action={{
                label: k('edit'),
                icon: Pencil,
                disabled: !editable,
                onClick: () => setDraft({ country: region.country, currency: region.currency, timeZone: region.timeZone, fyStartMonth: region.fyStartMonth }),
              }}
            />
            <ActionButton
              action={{
                label: k('resync'),
                icon: RefreshCw,
                scope: 'ecom_customers:write',
                disabled: !editable || !provisioned,
                onClick: resync,
                confirm: { title: k('resyncTitle'), message: k('resyncMessage') },
              }}
            />
          </div>
        )}
      </div>

      {!draft ? (
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-0">
          {[
            [k('country'), `${names.country(region.country)} (${region.country})`],
            [k('currency'), `${region.currency} · ${names.currency(region.currency)}`],
            [k('timeZone'), region.timeZone],
            [k('taxRegime'), k(`taxRegimes.${region.taxRegime}`)],
            [k('fyStart'), names.month(region.fyStartMonth)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-foreground-muted">{label}</dt>
              <dd className="text-sm text-foreground mt-0.5 min-w-0 break-words">{value}</dd>
            </div>
          ))}
          {flagship && <p className="col-span-full text-xs text-foreground-muted">{k('flagshipHint')}</p>}
        </dl>
      ) : (
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormField label={k('country')} htmlFor="region-country" hint={locked ? k('lockedHint', { tables: lockedBy!.join(', ') }) : undefined}>
              <AdminSelect id="region-country" value={draft.country} onChange={pickCountry} options={countryOptions} disabled={locked} />
            </FormField>
            <FormField label={k('currency')} htmlFor="region-currency">
              <AdminSelect
                id="region-currency"
                value={draft.currency}
                onChange={c => setDraft({ ...draft, currency: c })}
                placeholder={k('countryDefault')}
                options={SUPPORTED_STORE_CURRENCIES.map(c => ({ value: c, label: `${c} · ${names.currency(c)}` }))}
                disabled={locked || india}
              />
            </FormField>
            <FormField label={k('timeZone')} htmlFor="region-zone" hint={draft.timeZone !== region.timeZone ? k('tzWarning') : undefined}>
              <AdminSelect id="region-zone" value={draft.timeZone} onChange={z => setDraft({ ...draft, timeZone: z })} options={zones.map(z => ({ value: z, label: z }))} disabled={india} />
            </FormField>
            <FormField label={k('fyStart')} htmlFor="region-fy">
              <AdminSelect
                id="region-fy"
                value={String(draft.fyStartMonth)}
                onChange={m => setDraft({ ...draft, fyStartMonth: Number(m) })}
                options={MONTHS.map(m => ({ value: String(m), label: names.month(m) }))}
                disabled={india}
              />
            </FormField>
          </div>
          {india && <p className="text-xs text-foreground-muted">{k('fixedIndia')}</p>}
          {note && <p className="text-xs text-amber-700 dark:text-amber-400">{note}</p>}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <FormButton type="button" variant="secondary" onClick={() => setDraft(null)} disabled={saving}>{k('cancel')}</FormButton>
            <FormButton pending={saving} pendingLabel={k('saving')}>{k('save')}</FormButton>
          </div>
        </form>
      )}
    </section>
  )
}
