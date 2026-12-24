'use client'

import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import SharedPhoneInput, { type PhoneInputProps } from '@/components/shared/PhoneInput'
import { fieldCls } from './choice'

// The shared phone field (store-core, every W01 country) in the wizard's look: the kit select, the ecom field and its
// length line. Value: E.164 (`+919876543210`).
export { PHONE_COUNTRIES, splitPhone, isValidPhone } from '@/lib/shared/phone'

export function PhoneInput({ inputClassName, ...props }: Omit<PhoneInputProps, 'picker' | 'lengthError' | 'countryLabel' | 'showExample'>) {
  const t = useTranslations('controller.ecom')
  return (
    <SharedPhoneInput
      {...props}
      inputClassName={inputClassName ?? `min-w-0 flex-1 rounded-xl bg-surface-elevated px-4 py-3 text-sm text-foreground ${fieldCls}`}
      picker={({ value, onChange, countries, nameOf }) => (
        <AdminSelect className="w-[7.5rem] shrink-0" value={value} onChange={onChange}
          options={countries.map(c => ({ value: c.iso, label: `${c.iso} +${c.code}`, hint: nameOf(c) }))} />
      )}
      lengthError={(c, name) => c.len && (
        <p className="mt-1 text-[11px] org-burgundy-text">
          {t('phone.lengthError', { name, len: c.len.map(String).reduce((a, b) => t('phone.or', { a, b })), code: c.code })}
        </p>
      )}
    />
  )
}
