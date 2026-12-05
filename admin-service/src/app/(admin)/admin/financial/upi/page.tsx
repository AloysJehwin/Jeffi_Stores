import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import UpiConfirmationsClient from './UpiConfirmationsClient'

export const dynamic = 'force-dynamic'

export default async function UpiConfirmationsPage() {
  const host = await getHost()
  const t = await getTranslations('admin.commerce')
  return (
    <PageBody>
      <PageHeader
        title={t('financial.upi.title')}
        description={t('financial.upi.description')}
        back={{ href: ap('/admin/financial', host), label: t('financial.title') }}
      />
      <UpiConfirmationsClient />
    </PageBody>
  )
}
