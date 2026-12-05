import Link from 'next/link'
import { useTranslations } from 'next-intl'
import type { TenantRow } from '@/lib/tenant-registry'
import { paymentRequired } from '@/lib/billing/payment-required'
import { Card } from '../_components/Card'
import { primaryBtn } from '../../onboard/ui'

/** Store application state for a services workspace: the explainer, or where the application stands. Payment is assumed until approval. */
export default function AddStoreClient({
  tenant,
}: {
  tenant: Pick<TenantRow, 'slug' | 'store_request' | 'razorpay_checkout_url' | 'payment_required'>
}) {
  const t = useTranslations('controller.ecom')
  const r = tenant.store_request
  const payments = paymentRequired(tenant)
  if (r === 'pending_approval') {
    return (
      <Card title={t('addStore.review.title')}>
        <p className="text-sm text-foreground-secondary">
          {t('addStore.review.body', { reviewTime: t('shared.reviewTime') })}
        </p>
      </Card>
    )
  }
  if (r === 'awaiting_payment') {
    if (!payments) {
      return (
        <Card title={t('addStore.approvedSetup.title')}>
          <p className="text-sm text-foreground-secondary">{t('addStore.approvedSetup.body')}</p>
        </Card>
      )
    }
    return (
      <Card title={t('addStore.approvedPay.title')}>
        <p className="text-sm text-foreground-secondary">{t('addStore.approvedPay.body')}</p>
        {tenant.razorpay_checkout_url
          ? <a href={tenant.razorpay_checkout_url} className={`${primaryBtn} mt-4`}>{t('addStore.completePayment')}</a>
          : <p className="mt-3 text-sm text-foreground-muted">{t('addStore.approvedPay.linkPending')}</p>}
      </Card>
    )
  }
  if (r === 'provisioning') {
    return (
      <Card title={t('addStore.provisioning.title')}>
        <div className="flex items-center gap-2 text-sm text-foreground-secondary">
          <span className="w-4 h-4 border-2 border-[var(--console-terracotta)] border-t-transparent rounded-full animate-spin" />
          {t(payments ? 'addStore.provisioning.paid' : 'addStore.provisioning.approved', { host: `${tenant.slug}.jeffistores.in` })}
        </div>
      </Card>
    )
  }
  return (
    <Card title={t('addStore.setup.title')}>
      <ol className="list-decimal ml-5 text-sm text-foreground-secondary space-y-1">
        <li>{t('addStore.setup.details')}</li>
        <li>{t('addStore.setup.review', { reviewTime: t('shared.reviewTime') })}</li>
        <li>{t('addStore.setup.pay')}</li>
        <li>{t.rich('addStore.setup.live', { b: chunks => <strong>{chunks}</strong> })}</li>
      </ol>
      <Link href="/onboard?mode=add-store" className={`${primaryBtn} mt-5`}>{t('addStore.setup.button')}</Link>
    </Card>
  )
}
