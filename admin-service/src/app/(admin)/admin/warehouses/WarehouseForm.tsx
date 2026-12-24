'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { api, btnPrimary, fieldInputCls, FormField, FormGrid, TextInput, useActionToast } from '@/components/admin/kit'
import PhoneInput from '@/components/shared/PhoneInput'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { addressFormat, postcodeLabel } from '@/lib/shared/address-formats'
import type { WarehouseRow } from '@/lib/warehouses/types'
import { btnSm, Switch } from './ui'

const DAYS = [0, 1, 2, 3, 4, 5, 6]
const hhmm = (v: string | null | undefined) => (v ? v.slice(0, 5) : '')

type Form = {
  name: string; code: string; address: string; address_line2: string; contact_name: string; phone: string; email: string
  city: string; state: string; pincode: string; gstin: string; opens_at: string; closes_at: string; cutoff_time: string
  working_days: number[]; is_default: boolean
}

const blank: Form = {
  name: '', code: '', address: '', address_line2: '', contact_name: '', phone: '', email: '', city: '', state: '', pincode: '',
  gstin: '', opens_at: '', closes_at: '', cutoff_time: '', working_days: [1, 2, 3, 4, 5, 6], is_default: false,
}

function fromRow(w: WarehouseRow): Form {
  return {
    name: w.name, code: w.code, address: w.address ?? '', address_line2: w.address_line2 ?? '', contact_name: w.contact_name ?? '',
    phone: w.phone ?? '', email: w.email ?? '', city: w.city ?? '', state: w.state ?? '', pincode: w.pincode ?? '', gstin: w.gstin ?? '',
    opens_at: hhmm(w.opens_at), closes_at: hhmm(w.closes_at), cutoff_time: hhmm(w.cutoff_time),
    working_days: w.working_days ?? [], is_default: w.is_default,
  }
}

/** Add or edit a warehouse, inline under its row (or at the top of the list). */
export default function WarehouseForm({ warehouse, onSaved, onCancel }: { warehouse?: WarehouseRow; onSaved: () => void; onCancel: () => void }) {
  const t = useTranslations('admin.warehouses')
  const ta = useTranslations('account')
  const tw = useTranslations('admin.commerce')
  const locale = useLocale()
  const region = useStoreConfig().region
  // Abroad: the country's region and postcode labels, an international phone and an optional tax ID; the 6- and 10-digit
  // checks and GSTIN are India's.
  const abroad = region?.isIndia === false
  const country = region?.country ?? 'IN'
  const toast = useActionToast()
  const [f, setF] = useState<Form>(warehouse ? fromRow(warehouse) : blank)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const canWrite = useCanWrite('warehouses:write')
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setF(x => ({ ...x, [k]: e.target.value }))

  const validate = () => {
    const e: Record<string, string> = {}
    if (!f.name.trim()) e.name = t('form.errors.name')
    if (!abroad && f.pincode && !/^\d{6}$/.test(f.pincode)) e.pincode = t('form.errors.pincode')
    if (!abroad && f.phone && !/^\d{10}$/.test(f.phone)) e.phone = t('form.errors.phone')
    setErrors(e)
    return !Object.keys(e).length
  }

  const save = async () => {
    if (!validate()) return
    setBusy(true)
    const body = { ...f, code: f.code.trim() || null, working_days: f.working_days }
    const r = warehouse
      ? await api(`/api/admin/warehouses/${warehouse.id}`, { method: 'PATCH', json: body })
      : await api('/api/admin/warehouses', { method: 'POST', json: body })
    setBusy(false)
    toast.result(r, { success: warehouse ? t('form.saved') : t('form.added') })
    if (r.ok) onSaved()
  }

  const text = (k: keyof Form, label: string, extra: { required?: boolean; hint?: string; span?: 1 | 2 | 3; type?: string; max?: number; disabled?: boolean } = {}) => (
    <FormField label={label} htmlFor={`wh-${k}`} error={errors[k]} required={extra.required} hint={extra.hint} span={extra.span}>
      <TextInput id={`wh-${k}`} type={extra.type} maxLength={extra.max} value={f[k] as string} onChange={set(k)} disabled={extra.disabled} />
    </FormField>
  )
  const codeLocked = !!warehouse?.code_locked

  return (
    <div className="space-y-4 rounded-xl border border-border-default bg-surface-secondary/40 p-4">
      <FormGrid cols={3}>
        {text('name', t('form.name'), { required: true })}
        {text('code', t('form.code'), { hint: codeLocked ? t('form.codeLocked') : warehouse ? undefined : t('form.codeHint'), max: 20, disabled: codeLocked })}
        {text('contact_name', t('form.contactName'))}
        {text('address', t('form.address'), { span: 2 })}
        {text('address_line2', t('form.addressLine2'))}
        {text('city', t('form.city'))}
        {abroad ? text('state', ta(`addressFormat.region.${addressFormat(country).regionLabel}`)) : text('state', t('form.state'))}
        {abroad ? text('pincode', ta(`addressFormat.postcode.${postcodeLabel(country)}`)) : text('pincode', t('form.pincode'), { max: 6 })}
        {abroad ? (
          <FormField label={tw('warehouseAbroad.phone')} htmlFor="wh-phone" error={errors.phone}>
            <PhoneInput
              id="wh-phone"
              value={f.phone}
              onChange={phone => setF(x => ({ ...x, phone }))}
              defaultCountry={country}
              inputClassName={`${fieldInputCls} min-w-0 flex-1`}
              picker={p => (
                <AdminSelect
                  ariaLabel={tw('warehouseAbroad.countryCode')}
                  className="w-40 shrink-0"
                  options={p.countries
                    .map(c => ({ value: c.iso, label: `${p.nameOf(c)} +${c.code}` }))
                    .sort((a, b) => a.label.localeCompare(b.label, locale))}
                  value={p.value}
                  onChange={p.onChange}
                />
              )}
            />
          </FormField>
        ) : (
          text('phone', t('form.phone'), { max: 10 })
        )}
        {text('email', t('form.email'), { type: 'email' })}
        {text('gstin', abroad ? t('form.taxId') : t('form.gstin'), { max: 20 })}
        {text('opens_at', t('form.opensAt'), { type: 'time' })}
        {text('closes_at', t('form.closesAt'), { type: 'time' })}
        {text('cutoff_time', t('form.cutoff'), { type: 'time', hint: t('form.cutoffHint') })}
      </FormGrid>
      <div>
        <p className="mb-1.5 text-xs font-medium text-foreground-secondary">{t('form.workingDays')}</p>
        <div className="flex flex-wrap gap-1.5">
          {DAYS.map(d => {
            const on = f.working_days.includes(d)
            return (
              <button
                key={d}
                type="button"
                aria-pressed={on}
                onClick={() => setF(x => ({ ...x, working_days: on ? x.working_days.filter(v => v !== d) : [...x.working_days, d].sort() }))}
                className={`h-control min-w-[3rem] rounded-lg border px-3 text-sm ${on ? 'border-accent-500 bg-accent-500/10 text-accent-600' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
              >
                {t(`days.${d}`)}
              </button>
            )
          })}
        </div>
      </div>
      <Switch checked={f.is_default} onChange={v => setF(x => ({ ...x, is_default: v }))} label={t('form.makeDefault')} disabled={warehouse?.is_default} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnPrimary} disabled={busy || !canWrite} onClick={save}>
          {busy ? t('form.saving') : warehouse ? t('form.save') : t('form.add')}
        </button>
        <button type="button" className={btnSm} onClick={onCancel}>
          {t('form.cancel')}
        </button>
      </div>
    </div>
  )
}
