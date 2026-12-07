'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { ContentEntityName } from '@/lib/i18n/content/registry'
import { fieldInputCls } from '@/components/admin/kit/form'
import TranslationsPanel from './TranslationsPanel'

// An editor's site texts in the store's other languages: pick a page, section, slide or policy, then edit its fields.

export type SiteTranslationItem = { entity: ContentEntityName; id: string; label: string }

export default function SiteTranslations({ title, items }: { title: string; items: SiteTranslationItem[] }) {
  const t = useTranslations('admin.content.translations')
  const selectId = useId()
  const [at, setAt] = useState(0)
  if (!items.length) return null
  const item = items[Math.min(at, items.length - 1)]
  const picker =
    items.length > 1 ? (
      <div className="space-y-1">
        <label htmlFor={selectId} className="text-sm font-medium text-foreground">
          {t('site.pick')}
        </label>
        <select id={selectId} className={fieldInputCls} value={Math.min(at, items.length - 1)} onChange={e => setAt(Number(e.target.value))}>
          {items.map((it, i) => (
            <option key={`${it.entity}:${it.id}`} value={i}>
              {it.label}
            </option>
          ))}
        </select>
      </div>
    ) : null
  return <TranslationsPanel key={`${item.entity}:${item.id}`} entity={item.entity} id={item.id} title={title} header={picker} />
}
