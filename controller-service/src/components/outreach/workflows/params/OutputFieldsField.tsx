'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Plus, X } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { btnGhost } from '@/components/admin/kit/core'
import { TextInput } from '@/components/admin/kit/form'
import IconButton from '@/components/ui/IconButton'
import { useOutreachText } from '@controller/app/(controller)/controller/workflows/outreach-text'
import { READY_FLAGS, type ReadyFlag } from '@controller/lib/outreach/flags'
import { isRecord } from './field-values'

export interface OutputRow {
  name: string
  type: string
  description: string
  values: string[]
}

const TYPES = ['string', 'number', 'boolean', 'array', 'object']

export function toOutputRows(value: unknown): OutputRow[] {
  if (!Array.isArray(value)) return []
  return value.filter(isRecord).map(r => ({
    name: typeof r.name === 'string' ? r.name : '',
    type: typeof r.type === 'string' && TYPES.includes(r.type) ? r.type : 'string',
    description: typeof r.description === 'string' ? r.description : '',
    values: Array.isArray(r.values) ? r.values.filter((x): x is string => typeof x === 'string') : [],
  }))
}

const splitValues = (s: string): string[] => s.split(',').map(x => x.trim()).filter(Boolean)

/** A structured output's schema: a row per field with its name, type, what it means and, for text, the values it may take. The ready-made flags are one click. */
export default function OutputFieldsField({ label, value, onChange, disabled }: { label: string; value: unknown; onChange: (v: OutputRow[]) => void; disabled?: boolean }) {
  // i18n-keys: controller.workflows.params.outputTypes.*
  const t = useTranslations('controller.workflows')
  const text = useOutreachText()
  const rows = toOutputRows(value)
  const missing = READY_FLAGS.filter(f => !rows.some(r => r.name.trim() === f.name))
  // The other rows go back as saved: toOutputRows would turn a date field into text.
  const addFlag = (f: ReadyFlag) => onChange([...(Array.isArray(value) ? value : []), { name: f.name, type: 'string', description: f.description, values: [...f.values] }])
  // The allowed values as typed, until the box loses focus: a trailing comma would otherwise vanish while typing.
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const set = (i: number, patch: Partial<OutputRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  return (
    <div className="space-y-2" data-testid="output-fields">
      {rows.map((r, i) => (
        <div key={i} className="space-y-1.5 rounded-lg border border-border-default p-2">
          <div className="flex items-center gap-2">
            <TextInput aria-label={t('params.outputName', { label, number: i + 1 })} className="min-w-0 flex-1" placeholder={t('params.namePlaceholder')} disabled={disabled} value={r.name} onChange={e => set(i, { name: e.target.value })} />
            <AdminSelect ariaLabel={t('params.outputType', { label, number: i + 1 })} className="w-28 shrink-0" disabled={disabled} value={r.type} onChange={v => set(i, { type: v, ...(v === 'string' ? {} : { values: [] }) })} options={TYPES.map(x => ({ value: x, label: t(`params.outputTypes.${x}`) }))} />
            {!disabled && <IconButton icon={X} label={t('params.removeRow')} onClick={() => {
              setDrafts({})
              onChange(rows.filter((_, j) => j !== i))
            }} />}
          </div>
          <TextInput aria-label={t('params.outputDescription', { label, number: i + 1 })} placeholder={t('params.outputDescriptionPlaceholder')} disabled={disabled} value={r.description} onChange={e => set(i, { description: e.target.value })} />
          {r.type === 'string' && (
            <TextInput
              aria-label={t('params.outputValues', { label, number: i + 1 })}
              placeholder={t('params.outputValuesPlaceholder')}
              disabled={disabled}
              value={drafts[i] ?? r.values.join(', ')}
              onChange={e => {
                setDrafts(d => ({ ...d, [i]: e.target.value }))
                set(i, { values: splitValues(e.target.value) })
              }}
              onBlur={() => setDrafts(d => Object.fromEntries(Object.entries(d).filter(([k]) => Number(k) !== i)))}
            />
          )}
        </div>
      ))}
      {!disabled && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btnGhost} onClick={() => onChange([...rows, { name: '', type: 'string', description: '', values: [] }])}>
            <Plus size={14} /> {t('params.addRow')}
          </button>
          {!!missing.length && <span className="text-xs text-foreground-muted">{t('params.readyFlags')}</span>}
          {missing.map(f => (
            <button key={f.name} type="button" className={btnGhost} aria-label={t('params.addFlag', { flag: text.flagName(f.name) })} title={f.values.map(v => text.flagValue(f.name, v)).join(', ')} onClick={() => addFlag(f)}>
              <Plus size={14} /> {text.flagName(f.name)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
