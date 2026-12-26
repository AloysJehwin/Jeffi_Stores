import { getTranslations } from 'next-intl/server'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { hasService } from '@/lib/tenant-registry'
import { loadKybView } from '@controller/lib/kyb/view'
import { todayIst } from '@controller/lib/catalog/compliance'
import { INDIA_REGION } from '@/lib/region'
import PageHeader from '../_components/PageHeader'
import { Badge } from '../../onboard/ui'
import BusinessClient from './BusinessClient'
import BusinessAbroad from './BusinessAbroad'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('business.title') }
}

export default async function BusinessPage({ searchParams }: { searchParams: Promise<{ for?: string }> }) {
  const { for: wanted } = await searchParams
  const { owner, tenant } = await loadOwnerContext()
  const kyb = await loadKybView(tenant, owner.id)
  const focus = wanted === 'messaging' || wanted === 'documents' ? wanted : null
  const t = await getTranslations('controller.ecom')
  return (
    <>
      <PageHeader
        eyebrow={t('business.eyebrow')}
        title={t('business.title')}
        description={t('business.description')}
        actions={kyb.status === 'approved' ? <Badge tone="sage">{t('business.approved')}</Badge> : kyb.status === 'rejected' ? <Badge tone="red">{t('business.notApproved')}</Badge> : null}
      />
      {kyb.country !== INDIA_REGION.country ? (
        <BusinessAbroad initial={kyb} today={todayIst()} />
      ) : (
        <BusinessClient initial={kyb} focus={focus} slug={tenant.slug} hasStore={hasService(tenant, 'store')} today={todayIst()} />
      )}
    </>
  )
}
