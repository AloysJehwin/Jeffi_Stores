import { headers } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import { hasScope } from '@/lib/auth/scopes'
import OffersTabs from './OffersTabs'
import { PageBody, PageHeader } from '@/components/admin/kit'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

export const dynamic = 'force-dynamic'

export default async function OffersPage() {
  const h = await headers()
  const role = h.get('x-user-role') || ''
  const scopes: string[] = JSON.parse(h.get('x-user-scopes') || '[]')
  const canWrite = hasScope(role, scopes, 'coupons:write')
  const t = await getTranslations('admin.commerce')
  const india = (await getStoreRegion().catch(() => INDIA_REGION)).isIndia

  return (
    <PageBody>
      <PageHeader
        title={t('offers.title')}
        description={india ? t('offers.description') : t('offers.abroad.description')}
      />
      <OffersTabs canWrite={canWrite} />
    </PageBody>
  )
}
