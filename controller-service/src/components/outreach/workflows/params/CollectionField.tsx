'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Plus, X } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import IconButton from '@/components/ui/IconButton'
import { fieldVisible, type FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { emptyValueFor, isRecord } from './field-values'

/** Draws one child field: its value, its change, the object it sits in (for its own conditions) and the key segments under the parent. */
export type RenderChild = (spec: FieldSpec, value: unknown, onChange: (v: unknown) => void, scope: { config: Record<string, unknown>; path: string[] }) => ReactNode

/** n8n's collection: optional extras. The ones in use show as rows; the rest are under "Add option". */
export default function CollectionField({ spec, value, onChange, disabled, renderChild }: {
  spec: FieldSpec
  value: unknown
  onChange: (v: Record<string, unknown>) => void
  disabled?: boolean
  renderChild: RenderChild
}) {
  const t = useTranslations('controller.workflows')
  const obj = isRecord(value) ? value : {}
  const fields = spec.fields ?? []
  const shown = fields.filter(f => f.key in obj && fieldVisible(f, obj, fields))
  const absent = fields.filter(f => !(f.key in obj) && fieldVisible(f, obj, fields))
  const set = (key: string, v: unknown) => onChange({ ...obj, [key]: v })
  const remove = (key: string) => onChange(Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key)))
  return (
    <div className="space-y-2" data-testid="collection-field">
      {shown.length === 0 && absent.length > 0 && <p className="text-[11px] text-foreground-muted">{t('params.noOptions')}</p>}
      {shown.map(f => (
        <div key={f.key} className="space-y-1.5 rounded-lg border border-border-default p-2">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 break-words text-xs font-medium text-foreground-secondary">{f.label}</span>
            {!disabled && <IconButton icon={X} label={t('params.removeOption', { label: f.label })} onClick={() => remove(f.key)} />}
          </div>
          {renderChild(f, obj[f.key], v => set(f.key, v), { config: obj, path: [] })}
          {f.help && <p className="text-[11px] text-foreground-muted">{f.help}</p>}
        </div>
      ))}
      {!disabled && absent.length > 0 && (
        <div className="flex items-center gap-2">
          <Plus size={14} className="shrink-0 text-foreground-muted" aria-hidden />
          <AdminSelect ariaLabel={t('params.addOption')} className="w-full" value="" placeholder={t('params.addOption')} onChange={k => k && set(k, emptyValueFor(absent.find(f => f.key === k) ?? { kind: 'text' }))} options={absent.map(f => ({ value: f.key, label: f.label }))} />
        </div>
      )}
    </div>
  )
}
