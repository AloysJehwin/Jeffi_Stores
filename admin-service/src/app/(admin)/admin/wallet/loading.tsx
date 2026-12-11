import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingSection, LoadingTabs, PageLoading, Sk } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading
      title={t('wallet.title')}
      description={t('wallet.description')}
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
