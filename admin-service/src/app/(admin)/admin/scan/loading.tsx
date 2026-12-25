import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading, Sk } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('scan.title')} description={t('scan.description')}>
      <LoadingTabs tabs={[t('scan.tabs.scanner'), t('scan.tabs.overview')]} />
      <div className="flex flex-col items-center justify-center gap-6 max-md:gap-4 p-8">
        <Sk className="w-20 h-20 rounded-2xl" />
        <span className="w-full max-w-xs py-4 max-md:py-0 max-md:h-control max-md:leading-[2.75rem] bg-secondary-500/60 text-white text-center font-semibold rounded-2xl text-lg">{t('scan.start')}</span>
        <span className="text-sm text-foreground-muted">{t('scan.enterManually')}</span>
      </div>
    </PageLoading>
  )
}
