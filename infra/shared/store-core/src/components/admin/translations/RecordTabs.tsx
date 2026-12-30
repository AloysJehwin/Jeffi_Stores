'use client'

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Tabs } from '@/components/admin/kit/core'

type TranslationsTab = { id: 'translations'; label: string; active: boolean; setActive: (on: boolean) => void }
const NestedTabCtx = createContext<TranslationsTab | null>(null)

/** For a form with its own tab bar inside a `nested` RecordTabs: Translations becomes one more tab there. */
export function useTranslationsTab() {
  return useContext(NestedTabCtx)
}

/**
 * An edit page's Details and Translations tabs. Details stays mounted so unsaved edits survive a look at the other;
 * Translations loads each time it is opened, so it reads what was just saved.
 * `nested`: the content has its own tab bar, so no row here; it adds Translations through useTranslationsTab.
 */
export default function RecordTabs({
  children,
  translations,
  nested,
}: {
  children: ReactNode
  translations?: ReactNode
  nested?: boolean
}) {
  const t = useTranslations('admin.content.translations.tabs')
  const [tab, setTab] = useState<'details' | 'translations'>('details')
  const label = t('translations')
  const active = tab === 'translations'
  const ctx = useMemo<TranslationsTab>(
    () => ({ id: 'translations', label, active, setActive: on => setTab(on ? 'translations' : 'details') }),
    [label, active],
  )
  if (!translations) return <>{children}</>
  if (nested) {
    return (
      <NestedTabCtx.Provider value={ctx}>
        <div className="space-y-5 max-md:space-y-4">
          {children}
          {active && translations}
        </div>
      </NestedTabCtx.Provider>
    )
  }
  return (
    <div className="space-y-5 max-md:space-y-4">
      <Tabs
        tabs={[
          { id: 'details', label: t('details') },
          { id: 'translations', label: t('translations') },
        ]}
        value={tab}
        onChange={setTab}
      />
      <div hidden={tab !== 'details'} className="space-y-5 max-md:space-y-4">
        {children}
      </div>
      {tab === 'translations' && translations}
    </div>
  )
}
