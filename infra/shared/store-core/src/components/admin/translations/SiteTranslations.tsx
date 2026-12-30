'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import type { ContentEntityName } from '@/lib/i18n/content/registry'
import AdminSelect from '@/components/admin/AdminSelect'
import TranslationsPanel from './TranslationsPanel'

// An editor's site texts in the store's other languages: pick a page, section, slide or policy, then edit its fields.

export type SiteTranslationItem = { entity: ContentEntityName; id: string; label: string }

export default function SiteTranslations({ title, items }: { title: string; items: SiteTranslationItem[] }) {
  const t = useTranslations('admin.content.translations')
  const [at, setAt] = useState(0)
  if (!items.length) return null
  const item = items[Math.min(at, items.length - 1)]
  const picker =
    items.length > 1 ? (
      <AdminSelect
        label={t('site.pick')}
        ariaLabel={t('site.pick')}
        value={String(Math.min(at, items.length - 1))}
        onChange={value => setAt(Number(value))}
        options={items.map((it, i) => ({ value: String(i), label: it.label }))}
      />
    ) : null
  return <TranslationsPanel key={`${item.entity}:${item.id}`} entity={item.entity} id={item.id} title={title} header={picker} />
}
