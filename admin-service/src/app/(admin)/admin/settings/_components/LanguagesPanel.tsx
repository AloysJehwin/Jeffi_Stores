import { getTranslations } from 'next-intl/server'
import { Card } from '@/components/admin/kit/layout'
import ContentBackfill from '@/components/admin/translations/ContentBackfill'
import { getStoreLocales } from '@/lib/i18n/store-locales'
import { getContentLocaleSetting } from '@/lib/i18n/content/settings'
import { getStoreRegion } from '@/lib/region/store-region-server'
import StoreLanguagesClient from './StoreLanguagesClient'
import ContentLanguageCard from './ContentLanguageCard'
import TranslationStatusCard from './TranslationStatusCard'

/** Languages tab of Site Controls: the store's languages, the language its content is written in, and the translation of that content. */
export default async function LanguagesPanel({ canWrite, canTranslate }: { canWrite: boolean; canTranslate: boolean }) {
  const t = await getTranslations('admin.core')
  const { defaultLocale, enabled } = await getStoreLocales()
  const [contentLocale, region] = await Promise.all([getContentLocaleSetting(), getStoreRegion()])
  return (
    <div className="space-y-4">
      <StoreLanguagesClient defaultLocale={defaultLocale} enabled={enabled} canWrite={canWrite} country={region.country} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ContentLanguageCard key={`${defaultLocale}:${enabled.join()}:${contentLocale ?? ''}`} defaultLocale={defaultLocale} enabled={enabled} contentLocale={contentLocale} canWrite={canWrite} />
        {canTranslate && <TranslationStatusCard />}
      </div>
      {canTranslate && (
        <Card title={t('languages.content.backfillTitle')} hint={t('languages.content.backfillHint')}>
          {/* It loads its estimate once: a save that changes the languages remounts it. */}
          <ContentBackfill key={`${defaultLocale}:${enabled.join()}`} />
        </Card>
      )}
    </div>
  )
}
