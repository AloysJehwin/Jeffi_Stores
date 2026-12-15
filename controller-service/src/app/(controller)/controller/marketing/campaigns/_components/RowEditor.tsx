'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { FormButton, FormField, TextInput } from '@/components/admin/kit'
import type { Consent, Contact } from '@controller/lib/ecom-campaigns/types'

export type RowDraft = { name: string; email: string; phone: string; company: string; city: string; tags: string; consent: Consent; fields: Record<string, string> }

export const draftOf = (c?: Contact | null): RowDraft => ({
  name: c?.name ?? '', email: c?.email ?? '', phone: c?.phone ?? '', company: c?.company ?? '', city: c?.city ?? '',
  tags: (c?.tags ?? []).join(', '), consent: c?.consent ?? 'unknown', fields: { ...(c?.fields ?? {}) },
})

const TEXT = ['name', 'email', 'phone', 'company', 'city', 'tags'] as const

// i18n-keys: controller.marketing.campaigns.fields.*
// i18n-keys: controller.marketing.campaigns.consent.*
export default function RowEditor({ initial, customKeys, onSave, onCancel }: { initial: RowDraft; customKeys: string[]; onSave: (d: RowDraft) => Promise<boolean>; onCancel: () => void }) {
  const t = useTranslations('controller.marketing')
  const [d, setD] = useState(initial)
  const [busy, setBusy] = useState(false)
  const keys = [...new Set([...customKeys, ...Object.keys(initial.fields)])]
  async function save() {
    setBusy(true)
    const ok = await onSave(d)
    setBusy(false)
    if (ok) onCancel()
  }
  return (
    <div className="space-y-3 rounded-lg border border-border-default bg-surface-secondary/40 p-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {TEXT.map(f => (
          <FormField key={f} label={t(`campaigns.fields.${f}`)}>
            <TextInput value={d[f]} onChange={e => setD({ ...d, [f]: e.target.value })} />
          </FormField>
        ))}
        <FormField label={t('campaigns.fields.consent')}>
          <AdminSelect value={d.consent} onChange={v => setD({ ...d, consent: v as Consent })} options={(['unknown', 'opted_in', 'opted_out'] as const).map(c => ({ value: c, label: t(`campaigns.consent.${c}`) }))} />
        </FormField>
        {keys.map(k => (
          <FormField key={k} label={k}>
            <TextInput value={d.fields[k] ?? ''} onChange={e => setD({ ...d, fields: { ...d.fields, [k]: e.target.value } })} />
          </FormField>
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <FormButton type="button" variant="secondary" onClick={onCancel}>{t('campaigns.common.cancel')}</FormButton>
        <FormButton type="button" pending={busy} disabled={!d.email.trim() && !d.phone.trim()} onClick={save}>{t('campaigns.rows.save')}</FormButton>
      </div>
    </div>
  )
}
