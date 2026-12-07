import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import PaymentConfirmationsTabs from './PaymentConfirmationsTabs'

export const dynamic = 'force-dynamic'

export default async function PaymentConfirmationsPage() {
  const host = await getHost()
  const t = await getTranslations('admin.commerce')
  return (
    <PageBody>
      <PageHeader
        title={t('financial.confirmations.title')}
        description={t('financial.confirmations.description')}
        back={{ href: ap('/admin/financial', host), label: t('financial.title') }}
      />
      <PaymentConfirmationsTabs />
    </PageBody>
  )
}
