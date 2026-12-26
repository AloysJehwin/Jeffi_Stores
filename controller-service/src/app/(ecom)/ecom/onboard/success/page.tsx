import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { Hammer, ListChecks, PackagePlus } from 'lucide-react'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { getOwnerTenants, setSubscriptionStatus } from '@/lib/tenant-registry'
import { getSubscription } from '@controller/lib/payments/razorpay-subscriptions'
import { startStoreIfReady } from '@controller/lib/provisioning/start-store'
import { subscriptionByRazorpayId } from '@controller/lib/billing/subscription'
import { replaySubscription } from '@controller/lib/billing/sweep'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import { INDIA_REGION } from '@/lib/region/store-region'
import PurchaseBeacon from './PurchaseBeacon'
import { DrawCheck, DrawZari } from './Celebration'
import OnboardShell from '../OnboardShell'
import { Stagger, StaggerItem } from '../../_ui/motion'
import { localizeSteps, statusSteps } from '../steps'

export const dynamic = 'force-dynamic'

// i18n-keys: controller.ecom.onboard.success.next.*
const NEXT = [
  { id: 'build', icon: Hammer },
  { id: 'progress', icon: ListChecks },
  { id: 'products', icon: PackagePlus },
] as const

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
      // A checkout with a coupon: its first period starts through billing, once, as the webhook would start it.
      const billing = await subscriptionByRazorpayId(tenant.razorpay_subscription_id).catch(() => null)
      if (billing?.coupon) await replaySubscription(billing, `callback:${billing.id}`).catch(e => console.error('[onboard] coupon start not replayed', e?.message || e))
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
  const { isIndia } = await readTenantRegion(tenant.id).catch(() => INDIA_REGION)
  const steps = localizeSteps(statusSteps(true), t, !isIndia)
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
      <div className="w-full min-w-0">
        <section className="org-band-burgundy relative overflow-hidden rounded-[2rem] px-5 max-md:px-4 py-12 text-center sm:px-10 sm:py-16">
          <DrawZari className="absolute inset-x-6 top-4" />
          <DrawZari className="absolute inset-x-12 top-6" delay={0.2} from="right" />
          <DrawZari className="absolute inset-x-6 bottom-4" delay={0.35} from="right" />
          <div className="mx-auto flex max-w-xl flex-col items-center">
            <DrawCheck />
            <div className="mt-5 text-xs font-bold uppercase tracking-[0.18em] text-[var(--org-gold-soft)]">{t('onboard.success.eyebrow')}</div>
            <h1 className="mt-2 max-w-full font-display text-3xl font-black leading-tight break-words text-[var(--org-band-text)] sm:text-5xl">{t('onboard.success.title')}</h1>
            <p className="mt-4 max-w-full text-sm break-words sm:text-base">
              {tenantSlug
                ? t.rich('onboard.success.settingUpHost', {
                    domain: `${tenantSlug}.jeffistores.in`,
                    host: chunks => <span className="font-semibold break-all text-white">{chunks}</span>,
                  })
                : t('onboard.success.settingUp')}{' '}
              {t('onboard.success.notify')}
            </p>
            <Link href="/dashboard" className="ecom-sheen ecom-focus mt-7 inline-flex min-h-11 max-md:min-h-control w-full items-center justify-center rounded-full bg-[var(--org-gold)] px-6 py-2.5 max-md:py-2 text-center text-sm font-bold text-[var(--org-band)] sm:w-auto">
              {t('onboard.goToDashboard')}
            </Link>
          </div>
        </section>
        <h2 className="mb-3 mt-8 text-xs font-semibold uppercase tracking-widest text-foreground-muted">{t('onboard.success.nextHeading')}</h2>
        <Stagger as="ol" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {NEXT.map(({ id, icon: Icon }) => (
            <StaggerItem as="li" key={id} className="min-w-0 rounded-[1.5rem] max-md:rounded-2xl org-sand p-5 max-md:p-4">
              <span className="grid h-10 w-10 place-items-center rounded-full org-burgundy-bg">
                <Icon className="h-5 w-5" />
              </span>
              <h3 className="mt-3 font-display text-lg font-black break-words text-foreground">{t(`onboard.success.next.${id}.title`)}</h3>
              <p className="mt-1 text-sm break-words text-foreground-secondary">{t(`onboard.success.next.${id}.body`)}</p>
            </StaggerItem>
          ))}
        </Stagger>
      </div>
    </OnboardShell>
  )
}
