import { useTranslations } from 'next-intl'
import { TaxonomyIndexSkeleton } from '@/components/visitor/skeletons/listing'

export default function Loading() {
  const t = useTranslations('business.categories')
  return (
    <TaxonomyIndexSkeleton
      kind="category"
      title={t('title')}
      subtitle={t('subtitle')}
    />
  )
}
