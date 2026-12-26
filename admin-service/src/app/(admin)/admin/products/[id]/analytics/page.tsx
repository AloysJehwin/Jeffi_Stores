import { recordId } from '@/lib/admin/record-id'
import { getTranslations } from 'next-intl/server'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { notFound } from 'next/navigation'
import ProductAnalyticsClient from './ProductAnalyticsClient'
import { PageBody, PageHeader, TabActionsHost, TabLinks } from '@/components/admin/kit'
import { getProductAnalyticsData } from '@/lib/shared/admin-product-analytics'

export const dynamic = 'force-dynamic'

export default async function ProductAnalyticsPage({ params }: { params: Promise<{ id: string }> }) {
  const id = recordId((await params).id)
  const host = await getHost()
  const t = await getTranslations('admin.commerce')
  const data = await getProductAnalyticsData(id, 30)
  if (!data) notFound()

  return (
    <PageBody>
      <PageHeader
        back={{ href: ap(`/admin/products/${id}`, host), label: data.product.name }}
        title={data.product.name}
        description={t('products.analytics.description')}
        share={{ record: { kind: 'product', id } }}
      />
      <TabActionsHost>
        <TabLinks
          tabs={[
            { id: 'overview', label: t('products.page.tabOverview'), href: ap(`/admin/products/${id}`, host) },
            { id: 'analytics', label: t('products.view.analytics'), href: ap(`/admin/products/${id}/analytics`, host) },
          ]}
          value="analytics"
        />
        <ProductAnalyticsClient productId={id} initial={data} />
      </TabActionsHost>
    </PageBody>
  )
}
