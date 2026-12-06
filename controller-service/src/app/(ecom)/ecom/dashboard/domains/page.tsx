import { getTranslations } from 'next-intl/server'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { requireStore } from '@controller/lib/ecom/require-store'
import PageHeader from '../_components/PageHeader'
import { Card } from '../_components/Card'
import SubdomainList from '../SubdomainList'
import CustomDomains from '../CustomDomains'
import DomainPurchase from '../DomainPurchase'
import { listPlans, firstOwnDomainPlan } from '@/lib/tenant-registry'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('domains.title') }
}

export default async function DomainsPage() {
  const [{ tenant }, plans] = await Promise.all([loadOwnerContext(), listPlans('store', { cached: true }).catch(() => [])])
  requireStore(tenant)
  const ownDomainPlan = firstOwnDomainPlan(plans)?.name ?? null
  const t = await getTranslations('controller.ecom')
  return (
    <>
      <PageHeader eyebrow={t('domains.eyebrow')} title={t('domains.title')} description={t('domains.description')} />
      <div className="space-y-6">
        <Card title={t('domains.subdomainsTitle')}>
          <SubdomainList slug={tenant.slug} plan={tenant.plan} rdsReady={!!tenant.rds_endpoint} />
        </Card>
        <DomainPurchase tenantId={tenant.id} tenantSlug={tenant.slug} />
        <CustomDomains tenantId={tenant.id} slug={tenant.slug} maxDomains={tenant.max_custom_domains ?? 0} ownDomainPlan={ownDomainPlan} />
      </div>
    </>
  )
}
