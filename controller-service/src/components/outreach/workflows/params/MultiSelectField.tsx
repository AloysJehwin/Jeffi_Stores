'use client'

import { useTranslations } from 'next-intl'
import { MultiSelect } from '@/components/ui/Select'

/** Several of a field's options in a dropdown. Stored as the chosen values in the options' order. */
export default function MultiSelectField({ value, onChange, options, disabled, label }: { value: unknown; onChange: (v: string[]) => void; options: readonly { value: string; label: string }[]; disabled?: boolean; label: string }) {
  const t = useTranslations('controller.workflows')
  const chosen = new Set(Array.isArray(value) ? (value as unknown[]).filter((x): x is string => typeof x === 'string') : [])
  return (
    <MultiSelect<string>
      aria-label={label}
      disabled={disabled}
      placeholder={t('params.choose')}
      value={options.filter(o => chosen.has(o.value)).map(o => o.value)}
      onChange={next => onChange(options.filter(o => next.includes(o.value)).map(o => o.value))}
      options={options.map(o => ({ value: o.value, label: o.label }))}
    />
  )
}
