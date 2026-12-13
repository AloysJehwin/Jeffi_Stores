'use client'

import { useTranslations } from 'next-intl'
import { TextInput } from '@/components/admin/kit/form'
import DateTimePicker from '@/components/ui/DateTimePicker'

/** A date and time: type it (or a {{template}}), or pick it. A picked time is India time. */
export default function DateTimeField({ value, onChange, disabled, label }: { value: string; onChange: (v: string) => void; disabled?: boolean; label: string }) {
  const t = useTranslations('controller.workflows')
  const naive = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)
  return (
    <div className="grid grid-cols-1 gap-2">
      <TextInput aria-label={label} disabled={disabled} placeholder={t('params.dateOrTemplate', { date: '2026-12-25T10:00', template: '{{vars.when}}' })} value={value} onChange={e => onChange(e.target.value)} />
      <DateTimePicker placeholder={t('params.picker', { label })} disabled={disabled} value={naive ? value : ''} onChange={onChange} />
    </div>
  )
}
