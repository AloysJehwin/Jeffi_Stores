import { getTranslations } from 'next-intl/server'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { hasService } from '@/lib/tenant-registry'
import { paymentRequired } from '@/lib/billing/payment-required'
import { StatusPill } from '@controller/components/admin/ecom/EcomUI'
import PageHeader from '../_components/PageHeader'
import { Card } from '../_components/Card'
import AddStoreClient from './AddStoreClient'
import { primaryBtn } from '../../onboard/ui'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('addStore.metaTitle') }
}

export default async function AddStorePage() {
  const { tenant } = await loadOwnerContext()
  const t = await getTranslations('controller.ecom')
  // Mandatory: checkout after approval. Optional: approval starts the build. Under review, payment is assumed.
  const payments = paymentRequired(tenant)
  if (hasService(tenant, 'store') && !tenant.store_request) {
    return (
      <>
        <PageHeader eyebrow={t('addStore.eyebrow')} title={t('addStore.yourStore')} actions={<StatusPill status={tenant.status} />} />
        <Card>
          <p className="text-sm text-foreground-secondary">
            {tenant.status === 'active'
              ? t('addStore.liveAt', { host: `${tenant.slug}.jeffistores.in` })
              : tenant.status === 'pending_approval'
                ? t('addStore.underReview')
                : tenant.status === 'awaiting_payment'
                  ? payments
                    ? t('addStore.payFromOnboarding')
                    : t('addStore.setupStarting')
                  : tenant.status === 'provisioning'
                    ? t('addStore.settingUpHost', { host: `${tenant.slug}.jeffistores.in` })
                    : t('addStore.status', { status: tenant.status })}
          </p>
          {payments && tenant.status === 'awaiting_payment' && <a href="/onboard" className={`${primaryBtn} mt-4`}>{t('addStore.completePayment')}</a>}
        </Card>
      </>
    )
  }
  if (tenant.store_request === 'awaiting_payment') {
    return (
      <>
        <PageHeader eyebrow={t('addStore.eyebrow')} title={t('addStore.addOnline')} />
        <Card>
          <p className="text-sm text-foreground-secondary">
            {!payments
              ? t('addStore.setupStarting')
              : tenant.subscription_status === 'active'
                ? t('addStore.paymentConfirmed')
                : t('addStore.payFromOnboarding')}
          </p>
          {payments && tenant.subscription_status !== 'active' && <a href="/onboard" className={`${primaryBtn} mt-4`}>{t('addStore.completePayment')}</a>}
        </Card>
      </>
    )
  }
  return (
    <>
      <PageHeader eyebrow={t('addStore.eyebrow')} title={t('addStore.addOnline')} description={t('addStore.willLive', { host: `${tenant.slug}.jeffistores.in` })} />
      <AddStoreClient tenant={tenant} />
    </>
  )
}
