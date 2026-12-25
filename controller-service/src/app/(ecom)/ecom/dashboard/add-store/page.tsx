import { getTranslations } from 'next-intl/server'
import { INDIA_REGION } from '@jeffi/i18n'
import { ExternalLink } from 'lucide-react'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { hasService } from '@/lib/tenant-registry'
import { paymentRequired } from '@/lib/billing/payment-required'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import { StatusPill } from '@controller/components/admin/ecom/EcomUI'
import PageHeader from '../_components/PageHeader'
import { Card } from '../_components/Card'
import AddStoreClient from './AddStoreClient'
import Stepper from './Stepper'
import { storeTrack, type Stage } from './steps'
import { primaryBtn, secondaryBtn } from '../../onboard/ui'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('addStore.metaTitle') }
}

// Where a store that already exists stands on the way to live; other statuses show no steps.
const STAGE: Record<string, Stage> = { pending_approval: 'review', awaiting_payment: 'pay', provisioning: 'live', active: 'done' }

// i18n-keys: controller.ecom.addStore.steps.*
export default async function AddStorePage() {
  const { tenant } = await loadOwnerContext()
  const t = await getTranslations('controller.ecom')
  // Mandatory: checkout after approval. Optional: approval starts the build. Under review, payment is assumed.
  const payments = paymentRequired(tenant)
  const stepper = (stage: Stage, card: React.ReactNode) => {
    const { ids, at } = storeTrack(stage, payments)
    return (
      <Stepper at={at} label={t('addStore.progress')} steps={ids.map(id => ({ id, title: t(`addStore.steps.${id}`) }))}>
        {card}
      </Stepper>
    )
  }
  if (hasService(tenant, 'store') && !tenant.store_request) {
    const card = (
      <Card>
        <p className="break-words text-sm text-foreground-secondary">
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
        {tenant.status === 'active' && (
          <a href={`https://${tenant.slug}.jeffistores.in`} target="_blank" rel="noopener noreferrer" className={`${secondaryBtn} mt-4`}>
            {t('addStore.visit')} <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
          </a>
        )}
      </Card>
    )
    return (
      <>
        <PageHeader eyebrow={t('addStore.eyebrow')} title={t('addStore.yourStore')} actions={<StatusPill status={tenant.status} />} />
        {STAGE[tenant.status] ? stepper(STAGE[tenant.status], card) : card}
      </>
    )
  }
  if (tenant.store_request === 'awaiting_payment') {
    return (
      <>
        <PageHeader eyebrow={t('addStore.eyebrow')} title={t('addStore.addOnline')} />
        {stepper(
          !payments || tenant.subscription_status === 'active' ? 'live' : 'pay',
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
        )}
      </>
    )
  }
  const { isIndia } = await readTenantRegion(tenant.id).catch(() => INDIA_REGION)
  return (
    <>
      <div className="break-words">
        <PageHeader eyebrow={t('addStore.eyebrow')} title={t('addStore.addOnline')} description={t('addStore.willLive', { host: `${tenant.slug}.jeffistores.in` })} />
      </div>
      <AddStoreClient tenant={tenant} india={isIndia} />
    </>
  )
}
