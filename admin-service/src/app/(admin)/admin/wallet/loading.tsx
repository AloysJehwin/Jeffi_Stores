import { getTranslations } from 'next-intl/server'
import { LoadingKpis, LoadingSection, LoadingTabs, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

export default async function Loading() {
  const t = await getTranslations('admin.commerce')
  const india = (await getStoreRegion().catch(() => INDIA_REGION)).isIndia
  return (
    <PageLoading
      title={india ? t('wallet.title') : t('wallet.abroad.title')}
      description={india ? t('wallet.description') : t('wallet.abroad.description')}
    >
      <LoadingTabs tabs={[t('shared.overviewTabs.overview'), t('wallet.ledger')]} />
      <LoadingKpis labels={[t('wallet.balance'), t('wallet.credits'), t('wallet.debits')]} />
      <LoadingSection title={t('wallet.topUp')}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-40 space-y-1.5">
            <p className="text-sm font-medium text-foreground-secondary">{t('wallet.amountInr')}</p>
            <Sk className="h-control rounded-lg" />
          </div>
          <Sk className="h-control w-24 rounded-lg" />
        </div>
      </LoadingSection>
    </PageLoading>
  )
}
