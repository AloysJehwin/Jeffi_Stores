'use client'

import { useTranslations } from 'next-intl'
import { FormField, FormGrid, TextInput } from '@/components/admin/kit'
import type { EnquirySourceStatus } from '@/lib/enquiries/connection'
import type { EnquirySource } from '@/lib/enquiries/sources'
import { fieldLabel } from './words'

export type KeyValues = Record<string, string>

/** The store's own key. A saved secret is never shown again; an empty field keeps it. */
export default function SourceKeys({ source, fields, typed, onType }: { source: EnquirySource; fields: EnquirySourceStatus['fields']; typed: KeyValues; onType: (next: KeyValues) => void }) {
  const t = useTranslations('admin.customers')
  return (
    <FormGrid cols={fields.length > 1 ? 3 : 2}>
      {fields.map(f => {
        const id = `${source}-${f.key}`
        return (
          <FormField key={f.key} label={fieldLabel(t, source, f.key)} htmlFor={id} hint={f.secret && f.set ? t('enquiries.setup.keySaved') : undefined}>
            <TextInput
              id={id}
              type={f.secret ? 'password' : 'text'}
              autoComplete="off"
              maxLength={500}
              value={typed[f.key] ?? ''}
              onChange={ev => onType({ ...typed, [f.key]: ev.target.value })}
            />
          </FormField>
        )
      })}
    </FormGrid>
  )
}
