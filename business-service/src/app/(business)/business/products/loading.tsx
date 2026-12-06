import { useTranslations } from 'next-intl'
import { ProductsListingSkeleton } from '@/components/visitor/skeletons/listing'

export default function Loading() {
  const t = useTranslations('business.products')
  return <ProductsListingSkeleton search subtitle={t('subtitle')} />
}
