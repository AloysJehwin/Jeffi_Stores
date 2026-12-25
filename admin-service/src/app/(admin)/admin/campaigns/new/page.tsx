import { getTranslations } from 'next-intl/server'
import { BackLink } from '@/components/admin/kit'
import NewCampaignClient from './NewCampaignClient'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import MobileEditBlock from '@/components/admin/MobileEditBlock'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export default async function NewCampaignPage() {
  const host = await getHost()
  const t = await getTranslations('admin.customers')
  return (
    <MobileEditBlock>
      <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
        <BackLink href={ap('/admin/campaigns', host)} label={t('campaigns.page.title')} />
        <NewCampaignClient />
      </div>
    </MobileEditBlock>
  )
}
