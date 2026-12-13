'use client'

import { useTranslations } from 'next-intl'
import { Plus, X } from 'lucide-react'
import { btnGhost } from '@/components/admin/kit/core'
import IconButton from '@/components/ui/IconButton'
import { fieldVisible, type FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'
import type { RenderChild } from './CollectionField'
import { emptyValueFor, isRecord } from './field-values'

type Row = Record<string, unknown>

/** The rows a stored value holds: a plain list, or the list under `wrap`; with `multiple: false` the one object. */
export function rowsOf(spec: Pick<FieldSpec, 'wrap' | 'multiple'>, value: unknown): Row[] {
  const inner = spec.wrap ? (isRecord(value) ? value[spec.wrap] : undefined) : value
  if (spec.multiple === false) return isRecord(inner) ? [inner] : Array.isArray(inner) && isRecord(inner[0]) ? [inner[0]] : []
  return Array.isArray(inner) ? inner.filter(isRecord) : []
}

/** The value to store for these rows: the shape the spec asks for (a plain list when it asks for nothing). */
export function valueOf(spec: Pick<FieldSpec, 'wrap' | 'multiple'>, rows: Row[]): unknown {
  const body = spec.multiple === false ? rows[0] : rows
  if (!spec.wrap) return body ?? {}
  return body === undefined || (Array.isArray(body) && !body.length) ? {} : { [spec.wrap]: body }
}

/** n8n's fixed collection: repeatable rows, each an object of the spec's fields (one row with `multiple: false`; stored under `wrap` when set). */
export default function FixedCollectionField({ spec, value, onChange, disabled, renderChild }: {
  spec: FieldSpec
  value: unknown
  onChange: (v: unknown) => void
  disabled?: boolean
  renderChild: RenderChild
}) {
  const t = useTranslations('controller.workflows')
  const rows = rowsOf(spec, value)
  const single = spec.multiple === false
  const save = (next: Row[]) => onChange(valueOf(spec, next))
  const fields = spec.fields ?? []
  const setRow = (i: number, key: string, v: unknown) => save(rows.map((r, j) => (j === i ? { ...r, [key]: v } : r)))
  return (
    <div className="space-y-2" data-testid="fixed-collection-field">
      {rows.map((row, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-border-default p-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-foreground-secondary">{single ? spec.label : t('params.rowTitle', { label: spec.label, number: i + 1 })}</span>
            {!disabled && <IconButton icon={X} label={t('params.removeRow')} onClick={() => save(rows.filter((_, j) => j !== i))} />}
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
      {!disabled && !(single && rows.length > 0) && (
        <button type="button" className={btnGhost} onClick={() => save([...rows, Object.fromEntries(fields.map(f => [f.key, emptyValueFor(f)]))])}>
          <Plus size={14} /> {t('params.addRow')}
        </button>
      )}
    </div>
  )
}
