'use client'

import { useTranslations } from 'next-intl'
import { Plus, X } from 'lucide-react'
import { btnGhost } from '@/components/admin/kit/core'
import IconButton from '@/components/ui/IconButton'
import { fieldVisible, type FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'
import type { RenderChild } from './CollectionField'
import { emptyValueFor, isRecord } from './field-values'

/** n8n's fixed collection: repeatable rows, each an object of the spec's fields. */
export default function FixedCollectionField({ spec, value, onChange, disabled, renderChild }: {
  spec: FieldSpec
  value: unknown
  onChange: (v: Record<string, unknown>[]) => void
  disabled?: boolean
  renderChild: RenderChild
}) {
  const t = useTranslations('controller.workflows')
  const rows = Array.isArray(value) ? value.filter(isRecord) : []
  const fields = spec.fields ?? []
  const setRow = (i: number, key: string, v: unknown) => onChange(rows.map((r, j) => (j === i ? { ...r, [key]: v } : r)))
  return (
    <div className="space-y-2" data-testid="fixed-collection-field">
      {rows.map((row, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-border-default p-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-foreground-secondary">{t('params.rowTitle', { label: spec.label, number: i + 1 })}</span>
            {!disabled && <IconButton icon={X} label={t('params.removeRow')} onClick={() => onChange(rows.filter((_, j) => j !== i))} />}
          </div>
          {fields.filter(f => fieldVisible(f, row, fields)).map(f => (
            <div key={f.key} className="space-y-1">
              <span className="block text-xs text-foreground-muted">{f.label}</span>
              {renderChild(f, row[f.key], v => setRow(i, f.key, v), { config: row, path: [String(i + 1)] })}
              {f.help && <p className="text-[11px] text-foreground-muted">{f.help}</p>}
            </div>
          ))}
        </div>
      ))}
      {!disabled && (
        <button type="button" className={btnGhost} onClick={() => onChange([...rows, Object.fromEntries(fields.map(f => [f.key, emptyValueFor(f)]))])}>
          <Plus size={14} /> {t('params.addRow')}
        </button>
      )}
    </div>
  )
}
