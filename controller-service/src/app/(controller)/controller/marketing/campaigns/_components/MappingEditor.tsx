'use client'

import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { FormField } from '@/components/admin/kit'
import { CONTACT_FIELDS, type ContactField, type Mapping } from '@controller/lib/ecom-campaigns/types'

// Same key a contact's custom field is stored under (contacts.ts toContact).
export const fieldKey = (h: string) => h.trim().toLowerCase().replace(/[\s-]+/g, '_').replace(/[^a-z0-9_]/g, '')

// i18n-keys: controller.marketing.campaigns.fields.*
export default function MappingEditor({ headers, mapping, onChange, disabled }: { headers: string[]; mapping: Mapping; onChange: (m: Mapping) => void; disabled?: boolean }) {
  const t = useTranslations('controller.marketing')
  const used = new Set(Object.values(mapping).filter(Boolean))
  const custom = [...new Set(headers.filter(h => !used.has(h)).map(fieldKey).filter(k => k && !k.startsWith('jeffi_')))]
  const options = [{ value: '', label: t('campaigns.mapping.notUsed') }, ...headers.map(h => ({ value: h, label: h }))]
  const set = (f: ContactField, v: string) => {
    const next: Mapping = { ...mapping }
    if (v) next[f] = v
    else delete next[f]
    onChange(next)
  }
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {CONTACT_FIELDS.map(f => (
          <FormField key={f} label={t(`campaigns.fields.${f}`)}>
            <AdminSelect value={mapping[f] ?? ''} disabled={disabled} onChange={v => set(f, v)} options={options} ariaLabel={t(`campaigns.fields.${f}`)} />
          </FormField>
        ))}
      </div>
      {custom.length > 0 && (
        <p className="text-xs text-foreground-muted">
          {t('campaigns.mapping.custom')}{' '}
          {custom.map(k => <code dir="ltr" key={k} className="me-1 rounded bg-surface-secondary px-1 py-0.5">{`{${k}}`}</code>)}
        </p>
      )}
    </div>
  )
}
