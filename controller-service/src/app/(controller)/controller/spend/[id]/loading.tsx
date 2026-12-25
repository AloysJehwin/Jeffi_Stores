import { useTranslations } from 'next-intl'
import { LoadingTabs, Sk } from '@/components/admin/kit/skeleton'
import { SPEND_CATEGORIES } from '@controller/lib/overviews/tenant-spend-types'
import { categoryText } from '../_components/palette'
import { StoreSpendLoading } from '../_components/skeletons'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4" role="status" aria-busy="true" aria-label={t('spend.loadingAria')}>
      <div className="space-y-2">
        <Sk className="h-3 w-16" />
        <Sk className="h-8 w-56" />
        <Sk className="h-4 w-80 max-w-full" />
      </div>
      <LoadingTabs tabs={[t('spend.tabs.overview'), ...SPEND_CATEGORIES.map(c => categoryText(t, c))]} active={0} />
      <Sk className="h-control w-full max-w-xl rounded-lg" />
      <StoreSpendLoading />
    </div>
  )
}
