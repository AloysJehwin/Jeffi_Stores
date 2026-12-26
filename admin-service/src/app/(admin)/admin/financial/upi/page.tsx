import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import PaymentConfirmationsTabs from './PaymentConfirmationsTabs'

export const dynamic = 'force-dynamic'

export default async function PaymentConfirmationsPage() {
  const host = await getHost()
  const t = await getTranslations('admin.commerce')
  // Abroad there is no UPI tab: bank transfers, PayPal and Wise are confirmed here.
  const india = (await getStoreRegion().catch(() => INDIA_REGION)).isIndia
  return (
    <PageBody>
      <PageHeader
        title={t('financial.confirmations.title')}
        description={india ? t('financial.confirmations.description') : t('financial.abroad.confirmationsDescription')}
        back={{ href: ap('/admin/financial', host), label: t('financial.title') }}
      />
      <PaymentConfirmationsTabs />
    </PageBody>
  )
}
