'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { TextArea } from '@/components/admin/kit/form'
import ExpressionInput from '../ndv/ExpressionInput'
import { jsonText, parseJson } from './field-values'
import type { ModelValue } from './model-field'

/** A JSON value: edited as text and kept as the object once it parses, or an expression that gives one. */
export default function JsonField({ label, value, onChange, disabled, paths, model, placeholder }: {
  label: string
  value: unknown
  onChange: (v: unknown) => void
  disabled?: boolean
  paths?: { label: string; path: string }[]
  model?: Pick<ModelValue, 'key' | 'type'>
  placeholder?: string
}) {
  const t = useTranslations('controller.workflows')
  const shown = jsonText(value)
  // The text as typed, until the field loses focus: re-printing a valid value while it is typed would move the caret.
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? shown
  const bad = draft !== null && !parseJson(draft).ok
  // Back from an expression the field gives its text: an object or list in it becomes the value again.
  const set = (v: unknown) => {
    const r = typeof v === 'string' ? parseJson(v) : null
    onChange(r?.ok && r.value !== '' ? r.value : v)
  }
  return (
    <ExpressionInput label={label} value={shown} onChange={set} disabled={disabled} paths={paths} model={model}>
      <div className="space-y-1">
        <TextArea
          rows={6}
          aria-label={label}
          aria-invalid={bad}
          className="font-mono"
          disabled={disabled}
          placeholder={placeholder ?? '{ }'}
          value={text}
          onChange={e => {
            setDraft(e.target.value)
            const r = parseJson(e.target.value)
            if (r.ok) onChange(r.value)
          }}
          onBlur={() => setDraft(null)}
        />
        {bad && <p role="alert" className="text-[11px] text-red-600 dark:text-red-400">{t('params.invalidJson')}</p>}
      </div>
    </ExpressionInput>
  )
}
