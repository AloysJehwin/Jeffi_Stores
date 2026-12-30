'use client'

import { useTranslations } from 'next-intl'
import Select, { SEARCH_FROM } from '@/components/ui/Select'

interface CustomSelectProps {
  id?: string
  label?: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
  placeholder?: string
  required?: boolean
  disabled?: boolean
}

/** ui/Select in the shop's forms: as high and wide as the fields beside it, its label above. */
export default function CustomSelect({ id, label, options, placeholder, disabled, ...rest }: CustomSelectProps) {
  const t = useTranslations('storefront.select')
  return (
    <div>
      {label && (
        <label htmlFor={id} className="block text-sm font-medium text-foreground-secondary mb-2">
          {label}
        </label>
      )}
      <Select
        {...rest}
        id={id}
        className="w-full"
        triggerClassName={`ui-input flex w-full items-center justify-between rounded-lg border border-border-secondary bg-surface-elevated px-4 py-2.5 max-md:h-control max-md:py-0 text-start text-sm focus:outline-none focus:ring-2 focus:ring-accent-500 ${
          disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:border-foreground-muted'
        }`}
        options={options}
        searchable={options.length >= SEARCH_FROM}
        placeholder={placeholder ?? t('placeholder')}
        disabled={disabled}
      />
    </div>
  )
}
