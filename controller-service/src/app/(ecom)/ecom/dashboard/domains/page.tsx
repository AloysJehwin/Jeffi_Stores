import { getTranslations } from 'next-intl/server'
import { Globe, Link2, ShoppingBag } from 'lucide-react'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { requireStore } from '@controller/lib/ecom/require-store'
import PageHeader from '../_components/PageHeader'
import { Card } from '../_components/Card'
import SubdomainList from '../SubdomainList'
import CustomDomains from '../CustomDomains'
import DomainPurchase from '../DomainPurchase'
import { Stagger, StaggerItem, Zari } from '../../_ui/motion'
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
  const ways = [
    { href: '#subdomains', icon: Globe, title: t('domains.subdomainsTitle'), body: t('domains.guide.subdomains') },
    { href: '#buy-domain', icon: ShoppingBag, title: t('domains.buy.title'), body: t('domains.guide.buy') },
    { href: '#own-domain', icon: Link2, title: t('domains.connect.title'), body: t('domains.guide.connect') },
  ]
  return (
    <>
      <PageHeader eyebrow={t('domains.eyebrow')} title={t('domains.title')} description={t('domains.description')} />
      <Stagger className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {ways.map(w => (
          <StaggerItem key={w.href} className="flex min-w-0">
            <a href={w.href} className="ecom-lift flex w-full min-w-0 items-start gap-3 rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated p-4">
              <span className="org-burgundy-bg inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
                <w.icon className="h-4 w-4" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block break-words text-sm font-semibold text-foreground">{w.title}</span>
                <span className="mt-0.5 block break-words text-xs text-foreground-secondary">{w.body}</span>
              </span>
            </a>
          </StaggerItem>
        ))}
      </Stagger>
      <Zari className="my-6" />
      <div className="space-y-6 max-md:space-y-4">
        <div id="subdomains" className="scroll-mt-6">
          <Card title={t('domains.subdomainsTitle')}>
            <SubdomainList slug={tenant.slug} plan={tenant.plan} rdsReady={!!tenant.rds_endpoint} />
          </Card>
        </div>
        <div id="buy-domain" className="scroll-mt-6">
          <DomainPurchase tenantId={tenant.id} tenantSlug={tenant.slug} />
        </div>
        <div id="own-domain" className="scroll-mt-6">
          <CustomDomains tenantId={tenant.id} slug={tenant.slug} maxDomains={tenant.max_custom_domains ?? 0} ownDomainPlan={ownDomainPlan} />
        </div>
      </div>
    </>
  )
}
