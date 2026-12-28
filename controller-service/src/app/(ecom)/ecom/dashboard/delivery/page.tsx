import { getTranslations } from 'next-intl/server'
import { ExternalLink } from 'lucide-react'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { requireIndia, requireStore } from '@controller/lib/ecom/require-store'
import { hasOwnDelhiveryToken, hasOwnShiprocketAuth } from '@/lib/integrations/resolve'
import { controlPlanePool } from '@/lib/tenant-registry'
import PageHeader from '../_components/PageHeader'
import { Card } from '../_components/Card'
import DeliveryAccount from '../DeliveryAccount'
import ShippingSettings from '../ShippingSettings'
import { Stagger, StaggerItem } from '../../_ui/motion'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('delivery.title') }
}

// i18n-keys: controller.ecom.delivery.how.*
const HOW = ['create', 'pickup', 'track'] as const

export default async function DeliveryPage() {
  const { tenant } = await loadOwnerContext()
  requireStore(tenant)
  await requireIndia(tenant)
  const ownDelhivery = tenant.own_delhivery === true
  const tokenConnected = ownDelhivery ? await hasOwnDelhiveryToken(tenant.id) : false
  const ownShiprocket = await controlPlanePool()
    .query(`SELECT own_shiprocket FROM tenants WHERE id = $1`, [tenant.id])
    .then(r => r.rows[0]?.own_shiprocket === true)
    .catch(() => false)
  const shiprocketConnected = await hasOwnShiprocketAuth(tenant.id)
  const t = await getTranslations('controller.ecom')
  return (
    <>
      <PageHeader eyebrow={t('delivery.eyebrow')} title={t('delivery.title')} description={t('delivery.description')} />
      <div className="space-y-6 max-md:space-y-4">
        <DeliveryAccount tenantId={tenant.id} ownDelhivery={ownDelhivery} tokenConnected={tokenConnected} ownShiprocket={ownShiprocket} shiprocketConnected={shiprocketConnected} />
        {tenant.rds_endpoint && <ShippingSettings tenantId={tenant.id} webhookUrl={`https://${tenant.slug}.jeffistores.in/api/webhooks/shiprocket`} />}
        <Card
          title={t('delivery.how.title')}
          action={
            tenant.rds_endpoint ? (
              <a href={`https://admin-${tenant.slug}.jeffistores.in`} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1.5 max-md:relative max-md:hit-44 text-sm font-semibold ecom-accent-text hover:underline">
                <span className="truncate" title={t('delivery.openAdmin')}>{t('delivery.openAdmin')}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
              </a>
            ) : undefined
          }
        >
          <Stagger as="ol" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {HOW.map((step, i) => (
              <StaggerItem as="li" key={step} className="flex min-w-0">
                <div data-list-card="" className="w-full min-w-0 rounded-2xl max-md:rounded-xl border border-border-default bg-surface p-4">
                  <span className="org-gold-soft org-gold-text inline-flex h-8 w-8 items-center justify-center rounded-full font-display text-sm font-black">{i + 1}</span>
                  <p className="mt-3 break-words text-sm text-foreground-secondary">{t(`delivery.how.${step}`)}</p>
                </div>
              </StaggerItem>
            ))}
          </Stagger>
        </Card>
      </div>
    </>
  )
}
