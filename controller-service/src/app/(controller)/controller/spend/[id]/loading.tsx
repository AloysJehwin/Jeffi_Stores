import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { SPEND_CATEGORIES } from '@controller/lib/overviews/tenant-spend-types'
import { categoryText } from '../_components/palette'
import { StoreSpendLoading } from '../_components/skeletons'

// The store's name is data, so it shimmers; its two links stand top right with its status below them.
export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <PageLoading back={t('nav.spend')} description={t('spend.object.description')} actions={2} states={1}>
      <LoadingTabs tabs={[t('spend.tabs.overview'), ...SPEND_CATEGORIES.map(c => categoryText(t, c))]} active={0} period />
      <StoreSpendLoading />
    </PageLoading>
  )
}
