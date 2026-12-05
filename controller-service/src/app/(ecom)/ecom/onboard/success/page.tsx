import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { getOwnerTenants, setSubscriptionStatus } from '@/lib/tenant-registry'
import { getSubscription } from '@controller/lib/payments/razorpay-subscriptions'
import { startStoreIfReady } from '@controller/lib/provisioning/start-store'
import { CheckMark } from '@controller/app/(ecom)/ecom/Shapes'
import PurchaseBeacon from './PurchaseBeacon'
import OnboardShell from '../OnboardShell'
import PageHeader from '../../dashboard/_components/PageHeader'
import { Card } from '../../dashboard/_components/Card'
import { localizeSteps, statusSteps } from '../steps'
import { primaryBtn } from '../ui'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('onboard.success.metaTitle') }
}

// Razorpay redirects here after checkout.
// We verify the subscription status directly with Razorpay and activate the
// tenant immediately — this is the reliable path for local dev (no webhook) and
// also acts as a fallback when the webhook is delayed.
export default async function OnboardSuccessPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const sid = (await cookies()).get(OWNER_COOKIE)?.value
  const h = await headers()
  const signals = {
    userAgent: h.get('user-agent'),
    acceptLanguage: h.get('accept-language'),
    uaPlatform: h.get('sec-ch-ua-platform'),
  }
  const owner = await resolveOwnerSession(sid, signals as any).catch(() => null)
  if (!owner) redirect('/signin')

  const { tenant: tenantSlug } = await searchParams

  // Find the tenant and verify subscription status with Razorpay.
  const tenants = await getOwnerTenants(owner.id)
  const tenant = tenantSlug ? tenants.find(x => x.slug === tenantSlug) : tenants[0]
  // Deprovisioned since checkout: /onboard says so; this page would say it is being set up.
  if (!tenant || tenant.status === 'terminated') redirect('/onboard')
  // Live already: nothing is being set up.
  if (tenant.status === 'active' && !tenant.store_request) redirect('/dashboard')

  let paidNow = false
  if (tenant.razorpay_subscription_id && tenant.status !== 'active' && tenant.status !== 'provisioning') {
    const sub = await getSubscription(tenant.razorpay_subscription_id).catch(() => null)
    // Razorpay subscription statuses that mean payment was collected
    const paid = sub && ['active', 'authenticated', 'charged'].includes(sub.status)
    if (paid) {
      paidNow = true
      // Paid (the reliable path locally, and a fallback for a late webhook). The subscription covers
      // plan and servers, so this starts the store unless the webhook already did.
      await setSubscriptionStatus(tenant.id, 'active')
      if (!(await startStoreIfReady(tenant.id))) redirect('/onboard?paid=1')
    }
  }
  // Only a verified payment gets "Payment confirmed": paid just now, or paid earlier and the store is being built.
  const building = tenant.status === 'provisioning' || tenant.store_request === 'provisioning'
  if (!paidNow && !(building && tenant.subscription_status === 'active')) redirect('/onboard')

  // Razorpay's return URL: every step, payment included, is done.
  const t = await getTranslations('controller.ecom')
  const steps = localizeSteps(statusSteps(true), t)
  return (
    <OnboardShell
      owner={{ email: owner.email, name: owner.name }}
      heading={tenant?.display_name ?? t('onboard.success.yourStore')}
      subheading={tenantSlug ? `${tenantSlug}.jeffistores.in` : undefined}
      steps={steps}
      current={steps.length}
    >
      {paidNow && tenant && (
        <PurchaseBeacon
          subscriptionId={tenant.razorpay_subscription_id!}
          plan={{ slug: tenant.plan ?? 'basic', monthlyPrice: tenant.monthly_price_inr, interval: tenant.billing_interval }}
        />
      )}
      <div className="w-full">
      <PageHeader eyebrow={t('onboard.success.eyebrow')} title={t('onboard.success.title')} />
      <Card>
        <div className="flex items-start gap-3">
          <span className="inline-flex shrink-0 items-center justify-center w-9 h-9 rounded-full org-sage org-sage-text">
            <CheckMark className="w-5 h-5" />
          </span>
          <p className="min-w-0 text-sm text-foreground-secondary break-words">
            {tenantSlug
              ? t.rich('onboard.success.settingUpHost', {
                  domain: `${tenantSlug}.jeffistores.in`,
                  host: chunks => <span className="font-semibold text-foreground">{chunks}</span>,
                })
              : t('onboard.success.settingUp')}{' '}
            {t('onboard.success.notify')}
          </p>
        </div>
        <Link href="/dashboard" className={`${primaryBtn} mt-5 w-full sm:w-auto`}>
          {t('onboard.goToDashboard')}
        </Link>
      </Card>
      </div>
    </OnboardShell>
  )
}
