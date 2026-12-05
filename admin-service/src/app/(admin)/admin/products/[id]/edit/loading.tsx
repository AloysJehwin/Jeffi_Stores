import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import ProductFormLoading from '../../_components/ProductFormLoading'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading back={t('products.page.title')}>
      <ProductFormLoading edit />
    </PageLoading>
  )
}
