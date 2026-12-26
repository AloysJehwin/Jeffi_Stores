'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { fieldInputCls } from '@/components/admin/kit'
import PhoneInput from '@/components/shared/PhoneInput'
import { ltrText } from '@jeffi/i18n'

// A phone with its country code, saved whole (E.164), for stores outside India; a number without one reads in the
// store's country. The warehouse, supplier, invoice and quotation forms share it.
export default function CountryPhoneInput({
  id,
  value,
  onChange,
  country,
  disabled,
}: {
  id?: string
  value: string
  onChange: (phone: string) => void
  country: string
  disabled?: boolean
}) {
  const locale = useLocale()
  const t = useTranslations('admin.commerce')
  // PhoneInput takes the country once: an empty field starts anew when the form's country changes, a typed number stays.
  const [at, setAt] = useState({ country, start: country })
  if (at.country !== country) setAt({ country, start: value ? at.start : country })
  const field = (
    <PhoneInput
      key={at.start}
      id={id}
      value={value}
      onChange={onChange}
      defaultCountry={at.start}
      inputClassName={`${fieldInputCls} min-w-0 flex-1`}
      picker={p => (
        <AdminSelect
          ariaLabel={t('warehouseAbroad.countryCode')}
          className="w-40 shrink-0"
          options={p.countries
            .map(c => ({ value: c.iso, label: `${p.nameOf(c)} ${ltrText(`+${c.code}`, locale)}` }))
            .sort((a, b) => a.label.localeCompare(b.label, locale))}
          value={p.value}
          onChange={p.onChange}
          disabled={disabled}
        />
      )}
    />
  )
  // PhoneInput has no disabled flag: a disabled fieldset locks its number field.
  return disabled ? (
    <fieldset disabled className="min-w-0">
      {field}
    </fieldset>
  ) : (
    field
  )
}
