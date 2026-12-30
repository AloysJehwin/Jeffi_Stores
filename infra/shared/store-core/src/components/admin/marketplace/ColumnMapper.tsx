'use client'

import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'

// Maps an uploaded report's headers onto our fields: one select per field with a sample value from
// the file. Shared by the marketplace report imports (ads, settlements).

export interface MapperField {
  key: string
  label: string
  required?: boolean
  hint?: string
}

export type ColumnMapping = Record<string, string | null | undefined>

/** Our words for a lib or server field list; a key we do not have keeps the text it came with. */
export function localizedFields<F extends { key: string; label: string; hint?: string }>(t: ReturnType<typeof useTranslations>, group: string, fields: F[]): F[] {
  return fields.map(f => {
    // i18n-keys: admin.marketing.marketplace.fields.*
    const base = `marketplace.fields.${group}.${f.key}`
    return { ...f, label: t.has(`${base}.label`) ? t(`${base}.label`) : f.label, ...(f.hint && t.has(`${base}.hint`) ? { hint: t(`${base}.hint`) } : {}) }
  })
}

export default function ColumnMapper({
  fields,
  headers,
  value,
  onChange,
  samples = {},
  disabled,
}: {
  fields: MapperField[]
  headers: string[]
  value: ColumnMapping
  onChange: (next: Record<string, string | null>) => void
  samples?: Record<string, string>
  disabled?: boolean
}) {
  const t = useTranslations('admin.marketing')
  const options = [{ value: '', label: t('marketplace.mapper.notInFile') }, ...headers.map(h => ({ value: h, label: h }))]
  const counts = new Map<string, number>()
  for (const f of fields) {
    const h = value[f.key]
    if (h) counts.set(h, (counts.get(h) ?? 0) + 1)
  }
  const set = (key: string, header: string) => {
    const next: Record<string, string | null> = {}
    for (const f of fields) next[f.key] = value[f.key] || null
    next[key] = header || null
    onChange(next)
  }
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {fields.map(f => {
        const h = value[f.key] || ''
        const dup = !!h && (counts.get(h) ?? 0) > 1
        const missing = f.required && !h
        return (
          <div key={f.key} className="min-w-0 space-y-1">
            <AdminSelect
              sm
              label={`${f.label}${f.required ? ' *' : ''}`}
              value={h}
              options={options}
              disabled={disabled}
              onChange={v => set(f.key, v)}
              error={missing ? t('marketplace.mapper.required') : dup ? t('marketplace.mapper.alsoMapped') : undefined}
            />
            {h && samples[h] != null ? (
              <p className="truncate text-[11px] text-foreground-muted" title={samples[h]}>
                {t('marketplace.mapper.example', { value: samples[h] })}
              </p>
            ) : f.hint ? (
              <p className="text-[11px] text-foreground-muted">{f.hint}</p>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
