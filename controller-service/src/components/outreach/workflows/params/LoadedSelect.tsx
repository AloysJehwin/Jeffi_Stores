'use client'

import { useTranslations } from 'next-intl'
import type { FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'
import ExpressionInput from '../ndv/ExpressionInput'
import type { ModelValue } from './model-field'
import { useLoadedOptions } from './load-options'
import SearchPicker from './SearchPicker'

/** A select whose options the server gives (`loadOptions`), read again when a field it depends on changes. Search in the field. */
export default function LoadedSelect({ spec, value, onChange, disabled, config, paths, model }: {
  spec: FieldSpec
  value: unknown
  onChange: (v: unknown) => void
  disabled?: boolean
  config?: Record<string, unknown>
  paths?: { label: string; path: string }[]
  model?: Pick<ModelValue, 'key' | 'type'>
}) {
  const t = useTranslations('controller.workflows')
  const { options, loading, failed, waiting } = useLoadedOptions(spec.loadOptions, spec.dependsOn, config)
  const str = typeof value === 'string' ? value : value == null ? '' : String(value)
  // While the list loads, the saved choice stands as its own name rather than "not available".
  const list = options.map(o => ({ value: o.value, label: o.label, hint: o.hint ?? o.description }))
  const shown = loading && str && !list.some(o => o.value === str) ? [{ value: str, label: str, hint: undefined }, ...list] : list
  return (
    <ExpressionInput label={spec.label} value={value} onChange={onChange} disabled={disabled} paths={paths} model={model}>
      <div className="space-y-1">
        <SearchPicker
          label={spec.label}
          value={str}
          onChange={onChange}
          disabled={disabled || waiting}
          clearable={!spec.required}
          options={shown}
          placeholder={waiting ? t('params.chooseFirst') : loading ? t('params.loading') : spec.placeholder ?? t('params.choose')}
        />
        {failed && <p role="alert" className="text-[11px] text-red-600 dark:text-red-400">{t('params.loadFailed')}</p>}
      </div>
    </ExpressionInput>
  )
}
