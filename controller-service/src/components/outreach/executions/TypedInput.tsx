'use client'

import { useId } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { NumberInput, TextArea, TextInput } from '@/components/admin/kit/form'
import DatePicker from '@/components/ui/DatePicker'
import Toggle from '@/components/ui/Toggle'
import { humanize, type WorkflowInput } from '@controller/lib/outreach/workflows/inputs'

const str = (v: unknown) => (v == null ? '' : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v, null, 2) : String(v))

/** One workflow input as the control that matches its type; the value is typed (a number, a boolean) once edited. `compact` drops the visible label and description (a table column header carries them). */
export default function TypedInput({ input, value, onChange, error, disabled, compact }: { input: WorkflowInput; value: unknown; onChange: (v: unknown) => void; error?: string; disabled?: boolean; compact?: boolean }) {
  const ti = useTranslations('controller.workflows.executions.inputs')
  const id = useId()
  const label = input.label ?? humanize(input.name)
  const bad = error ? '!border-red-500' : ''
  const t = input.type
  let control: React.ReactNode
  if (t === 'long_text' || t === 'json') control = <TextArea id={id} aria-label={label} rows={2} className={`${bad} ${t === 'json' ? 'font-mono text-xs' : ''}`} disabled={disabled} value={str(value)} placeholder={input.example} onChange={e => onChange(e.target.value)} />
  else if (t === 'number') control = <NumberInput id={id} aria-label={label} className={bad} disabled={disabled} value={value == null ? '' : String(value)} placeholder={input.example} onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))} />
  else if (t === 'select') {
    const opts = (input.options ?? []).map(o => ({ value: o, label: o }))
    control = <AdminSelect id={id} ariaLabel={label} className="w-full" disabled={disabled} value={str(value)} placeholder={ti('choose')} onChange={onChange} options={input.required ? opts : [{ value: '', label: ti('none') }, ...opts]} />
  } else if (t === 'boolean')
    control = (
      <div className="flex min-h-8 items-center">
        <Toggle id={id} label={label} checked={value === true || value === 'true'} onChange={onChange} disabled={disabled} />
      </div>
    )
  else if (t === 'date') control = <DatePicker aria-label={label} value={str(value)} onChange={onChange} disabled={disabled} clearable={!input.required} className="w-full" />
  else
    control = (
      <TextInput
        id={id}
        aria-label={label}
        type={t === 'phone' ? 'tel' : t === 'email' ? 'email' : t === 'url' ? 'url' : 'text'}
        className={bad}
        disabled={disabled}
        value={str(value)}
        placeholder={input.example}
        onChange={e => onChange(e.target.value)}
      />
    )

  return (
    <div className="min-w-0 break-words">
      {t !== 'boolean' && (
        <label htmlFor={id} className={compact ? 'sr-only' : 'mb-1.5 block text-xs font-medium text-foreground-secondary'}>
          {label}
          {input.required && !compact && <span className="ml-0.5 text-red-500">*</span>}
        </label>
      )}
      {control}
      {input.description && !compact && <p className="mt-1 text-xs text-foreground-muted">{input.description}</p>}
      {error && <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}
