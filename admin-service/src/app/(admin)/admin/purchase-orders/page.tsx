import { Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import PurchaseOrdersClient from './_components/PurchaseOrdersClient'

export const dynamic = 'force-dynamic'

export default function PurchaseOrdersPage() {
  const t = useTranslations('admin.commerce')
  return (
    <PageBody>
      <PageHeader title={t('purchaseOrders.page.title')} description={t('purchaseOrders.page.description')} />
      <Suspense fallback={null}>
        <PurchaseOrdersClient />
      </Suspense>
    </PageBody>
  )
}
