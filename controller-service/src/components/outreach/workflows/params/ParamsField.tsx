'use client'

import { useTranslations } from 'next-intl'
import type { FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'
import ArgsField from './ArgsField'
import type { RenderChild } from './CollectionField'
import { isRecord } from './field-values'
import { useLoadedOptions } from './load-options'

/**
 * Name to value rows whose names the server gives (`loadOptions`, read again when the field it depends on changes): a
 * template's {{1}}, {{2}}, header and button. Each value is fixed text or an expression, and can be left to the model.
 */
export default function ParamsField({ spec, value, onChange, disabled, config, renderChild, paths }: {
  spec: FieldSpec
  value: unknown
  onChange: (v: Record<string, unknown>) => void
  disabled?: boolean
  /** The node's config: what `dependsOn` reads. */
  config?: Record<string, unknown>
  renderChild: RenderChild
  paths?: { label: string; path: string }[]
}) {
  const t = useTranslations('controller.workflows')
  const { options, loading, failed, waiting } = useLoadedOptions(spec.loadOptions, spec.dependsOn, config)
  const mapped = isRecord(value) ? value : {}
  if (!spec.loadOptions) return <ArgsField label={spec.label} value={value} onChange={onChange} disabled={disabled} paths={paths} help={spec.help} />
  if (waiting) return <p className="text-[11px] text-foreground-muted" data-testid="params-waiting">{t('params.chooseFirst')}</p>
  if (loading) return <p className="text-[11px] text-foreground-muted">{t('params.loading')}</p>
  if (failed) return (
    <div className="space-y-2">
      <p role="alert" className="text-[11px] text-red-600 dark:text-red-400">{t('params.loadFailed')}</p>
      <ArgsField label={spec.label} value={value} onChange={onChange} disabled={disabled} paths={paths} />
    </div>
  )
  if (options.length === 0) return <p className="text-[11px] text-foreground-muted">{t('params.noParams')}</p>
  const set = (name: string, v: unknown) => {
    const next = { ...mapped, [name]: v }
    onChange(Object.fromEntries(options.filter(o => next[o.value] !== undefined && next[o.value] !== '').map(o => [o.value, next[o.value]])))
  }
  return (
    <div className="space-y-3" data-testid="params-field">
      {options.map(o => (
        <div key={o.value} className="space-y-1">
          <span className="flex flex-wrap items-center gap-1.5 text-xs text-foreground-muted">
            <span className="min-w-0 break-words font-medium text-foreground-secondary">{o.label}</span>
            {o.type && <span className="text-[11px]">{o.type}</span>}
          </span>
          {renderChild({ key: o.value, label: o.label, kind: 'text', fromAI: spec.fromAI ?? true, placeholder: o.example }, mapped[o.value], v => set(o.value, v), { config: mapped, path: [] })}
          {(o.description || o.hint) && <span className="block text-[11px] text-foreground-muted">{o.description ?? o.hint}</span>}
        </div>
      ))}
    </div>
  )
}
