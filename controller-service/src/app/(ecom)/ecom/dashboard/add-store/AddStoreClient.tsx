import Link from 'next/link'
import { useTranslations } from 'next-intl'
import type { TenantRow } from '@/lib/tenant-registry'
import { paymentRequired } from '@/lib/billing/payment-required'
import { Card } from '../_components/Card'
import { primaryBtn } from '../../onboard/ui'
import ReviewSitePreview from '../../onboard/_studio/ReviewSitePreview'
import Stepper from './Stepper'
import { storeTrack, type Stage } from './steps'

/** Store application state for a services workspace: the explainer, or where the application stands. Payment is assumed until approval. */
// No 'use client' here: the whole tenant row is passed in, and only the Stepper's words may reach the browser.
// i18n-keys: controller.ecom.addStore.steps.*
export default function AddStoreClient({
  tenant,
  india = true,
}: {
  tenant: Pick<TenantRow, 'slug' | 'store_request' | 'razorpay_checkout_url' | 'payment_required'>
  /** False abroad, where no GSTIN or bank account is asked for. */
  india?: boolean
}) {
  const t = useTranslations('controller.ecom')
  const r = tenant.store_request
  const payments = paymentRequired(tenant)
  const track = (stage: Stage, withPayment = payments) => {
    const { ids, at } = storeTrack(stage, withPayment)
    return { at, steps: ids.map(id => ({ id, title: t(`addStore.steps.${id}`) })), label: t('addStore.progress') }
  }
  if (r === 'pending_approval') {
    return (
      <Stepper {...track('review', true)}>
        <Card title={t('addStore.review.title')}>
          <p className="text-sm text-foreground-secondary">
            {t('addStore.review.body', { reviewTime: t('shared.reviewTime') })}
          </p>
        </Card>
      </Stepper>
    )
  }
  if (r === 'awaiting_payment') {
    if (!payments) {
      return (
        <Stepper {...track('live')}>
          <Card title={t('addStore.approvedSetup.title')}>
            <p className="text-sm text-foreground-secondary">{t('addStore.approvedSetup.body')}</p>
          </Card>
        </Stepper>
      )
    }
    return (
      <Stepper {...track('pay')}>
        <Card title={t('addStore.approvedPay.title')}>
          <p className="text-sm text-foreground-secondary">{t('addStore.approvedPay.body')}</p>
          {tenant.razorpay_checkout_url
            ? <a href={tenant.razorpay_checkout_url} className={`${primaryBtn} ecom-sheen mt-4`}>{t('addStore.completePayment')}</a>
            : <p className="mt-3 text-sm text-foreground-muted">{t('addStore.approvedPay.linkPending')}</p>}
        </Card>
      </Stepper>
    )
  }
  if (r === 'provisioning') {
    return (
      <Stepper {...track('live')}>
        <Card title={t('addStore.provisioning.title')}>
          <div className="flex items-start gap-2 text-sm text-foreground-secondary">
            <span className="mt-0.5 w-4 h-4 shrink-0 border-2 border-[var(--org-burgundy)] border-t-transparent rounded-full animate-spin" />
            <span className="min-w-0 break-words">{t(payments ? 'addStore.provisioning.paid' : 'addStore.provisioning.approved', { host: `${tenant.slug}.jeffistores.in` })}</span>
          </div>
        </Card>
        <div className="mt-4 empty:hidden">
          <ReviewSitePreview setup />
        </div>
      </Stepper>
    )
  }
  const host = `${tenant.slug}.jeffistores.in`
  const bodies = {
    details: india ? t('addStore.setup.details') : t('addStore.setup.detailsAbroad'),
    review: t('addStore.setup.review', { reviewTime: t('shared.reviewTime') }),
    pay: t('addStore.setup.pay'),
    live: t.rich('addStore.setup.live', { b: chunks => <strong>{chunks}</strong> }),
  }
  const more = { details: india ? t('addStore.more.details') : t('addStore.more.detailsAbroad'), review: t('addStore.more.review'), pay: t('addStore.more.pay'), live: t('addStore.more.live', { host }) }
  const explainer = track('details', true)
  return (
    <Card title={t('addStore.setup.title')}>
      <Stepper
        at={explainer.at}
        label={explainer.label}
        steps={explainer.steps.map(s => ({ ...s, body: bodies[s.id], more: more[s.id] }))}
      />
      <Link href="/onboard?mode=add-store" className={`${primaryBtn} ecom-sheen mt-5 max-w-full`}>{t('addStore.setup.button')}</Link>
    </Card>
  )
}
