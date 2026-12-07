'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Tabs } from '@/components/admin/kit/core'

/**
 * An edit page's Details and Translations tabs. Details stays mounted so unsaved edits survive a look at the other;
 * Translations loads each time it is opened, so it reads what was just saved.
 */
export default function RecordTabs({ children, translations }: { children: ReactNode; translations?: ReactNode }) {
  const t = useTranslations('admin.content.translations.tabs')
  const [tab, setTab] = useState<'details' | 'translations'>('details')
  if (!translations) return <>{children}</>
  return (
    <div className="space-y-5">
      <Tabs
        tabs={[
          { id: 'details', label: t('details') },
          { id: 'translations', label: t('translations') },
        ]}
        value={tab}
        onChange={setTab}
      />
      <div hidden={tab !== 'details'} className="space-y-5">
        {children}
      </div>
      {tab === 'translations' && translations}
    </div>
  )
}
