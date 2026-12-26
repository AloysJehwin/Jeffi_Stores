import { useTranslations } from 'next-intl'
import { PageHeader } from '@/components/admin/kit/layout'
import { Sk } from '@/components/admin/kit/skeleton'
import { SpendListLoading } from './_components/skeletons'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4" role="status" aria-busy="true" aria-label={t('spend.loadingAria')}>
      <PageHeader title={t('nav.spend')} description={t('spend.description')} />
      <Sk className="h-control w-full max-w-xl rounded-lg" />
      <SpendListLoading />
    </div>
  )
}
