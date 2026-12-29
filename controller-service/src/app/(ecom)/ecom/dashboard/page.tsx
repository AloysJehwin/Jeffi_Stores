import { getLocale, getTranslations } from 'next-intl/server'
import { INDIA_REGION, intlTag } from '@jeffi/i18n'
import { RUPEE, priceList } from '@jeffi/pricing'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { hasService } from '@/lib/tenant-registry'
import { ownerWallet } from '@controller/lib/billing/wallet-currency'
import { StatusPill } from '@controller/components/admin/ecom/EcomUI'
import { TENANT_STATUS } from '@controller/components/admin/ecom/cells'
import { serviceStates } from '@controller/lib/ecom/service-states'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import { pagePrices } from '../_ui/page-prices'
import SiteReachabilityBadge from './SiteReachabilityBadge'
import ServicesClient from './services/ServicesClient'
import Hero, { type HeroAction } from './_components/overview/Hero'
import StoreOverview from './_components/overview/StoreOverview'
import WorkspaceOverview from './_components/overview/WorkspaceOverview'
import type { ServiceCardsProps } from './_components/overview/ServiceCards'
import { API_SERVICES, workspaceSteps } from './_components/overview/GetStarted'
import { loadShowcase, loadStore, loadUsage, loadWorkspace } from './_components/overview/data'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('overview.metaTitle') }
}

// Keys chosen by data below.
// i18n-keys: controller.ecom.overview.tenantStatus.*
// i18n-keys: controller.ecom.overview.hero.greeting.*
// i18n-keys: controller.ecom.overview.hero.greetingName.*
const TENANT_KEY: Record<string, string> = {
  active: 'active', provisioning: 'provisioning', pending_approval: 'pendingApproval', awaiting_payment: 'awaitingPayment',
  suspended: 'suspended', rejected: 'rejected', terminated: 'terminated',
}

/** Morning, afternoon or evening on the store's clock. */
function dayPart(now: Date, timeZone: string) {
  const hour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(now))
  return hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'
}

export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { tenant: tenantSlug } = await searchParams
  const { owner, tenants, tenant } = await loadOwnerContext({ tenantSlug })
  const isLive = tenant.status === 'active' && tenant.store_request !== 'provisioning'
  const isStore = hasService(tenant, 'store')
  // The greeting and the date follow the store's clock, its sales are in its currency.
  const storeRegion = readTenantRegion(tenant.id).catch(() => INDIA_REGION)

  const [services, wallet, data, showcase, region, prices] = await Promise.all([
    serviceStates(tenant),
    // The prepaid wallet as the Wallet page shows it, in the store's own currency when it pays in it (the settlement
    // ledger's balance is a different figure).
    ownerWallet(tenant.id, 0).catch(() => null),
    isStore ? loadStore(tenant, owner.id, tenants, isLive, storeRegion) : loadWorkspace(tenant, owner.id),
    loadShowcase(owner.id),
    storeRegion,
    // The month its site costs, in the workspace's billing card.
    !isStore && hasService(tenant, 'showcase') ? getLocale().then(locale => pagePrices({ tenantId: tenant.id }, locale)) : null,
  ])
  // A store reads its API use only once an API service is on.
  const usage = data.kind === 'workspace' ? data.usage : API_SERVICES.some(s => services[s].status === 'live') ? await loadUsage(tenant.id) : null
  const t = await getTranslations('controller.ecom')
  const locale = await getLocale()
  const statusMap = Object.fromEntries(Object.entries(TENANT_STATUS).map(([k, v]) => [k, TENANT_KEY[k] ? { ...v, label: t(`overview.tenantStatus.${TENANT_KEY[k]}`) } : v]))
  const storeUrl = `https://${tenant.slug}.jeffistores.in`
  const addOns = <ServicesClient states={services} prices={priceList()} compact kyb={data.kind === 'workspace' ? (data.kyb ?? undefined) : undefined} />
  const balance = wallet?.balance ?? 0
  const minBalance = wallet?.minBalance ?? 0
  const currency = wallet?.currency ?? RUPEE

  const building = data.kind === 'store' && !data.outcome && (tenant.status === 'provisioning' || tenant.store_request === 'provisioning')
  const planName = data.kind === 'store' ? (data.plans.find(p => p.slug === tenant.plan)?.name ?? tenant.plan ?? '') : ''
  const cards: ServiceCardsProps = {
    tenant,
    store: data.kind === 'store' ? { live: isLive, building, plan: planName } : null,
    services,
    showcase,
    usage,
    wallet: wallet && { balance, minBalance, currency, unlimited: wallet.unlimited },
    india: region.isIndia,
  }

  // A Showcase-only workspace's next step is its site, not the API.
  const showcaseOnly = !isStore && hasService(tenant, 'showcase') && !API_SERVICES.some(s => hasService(tenant, s))
  const steps = data.kind === 'workspace' && !showcaseOnly ? workspaceSteps(t, locale, services, data.kyb, balance, minBalance, data.usage?.keys ?? 0, region.isIndia, currency) : []
  const next = steps.find(s => !s.done)

  let line: string
  let live = false
  let actions: HeroAction[]
  if (data.kind === 'store') {
    live = isLive
    line = isLive
      ? t('overview.hero.state.live', { host: tenant.custom_domain?.split(', ')[0] ?? `${tenant.slug}.jeffistores.in` })
      : data.outcome
        ? t('overview.hero.state.closed')
        : building
          ? t('overview.hero.state.building')
          : t('overview.hero.state.waiting')
    actions = isLive
      ? [
          { href: storeUrl, label: t('console.openStore'), external: true },
          { href: '/dashboard/domains', label: t('overview.links.domains') },
        ]
      : [{ href: '/dashboard/billing', label: t('console.nav.billing') }]
  } else if (showcaseOnly) {
    live = !!showcase?.live
    line = t('overview.website.body')
    actions = [{ href: '/dashboard/showcase', label: t('overview.website.cta') }]
  } else if (next) {
    line = t('overview.hero.state.steps', { done: steps.filter(s => s.done).length, total: steps.length })
    actions = [{ href: next.href, label: next.cta }]
  } else {
    // Every step done can still mean a request waiting for approval.
    live = API_SERVICES.some(s => services[s].status === 'live')
    line = live ? t('overview.hero.state.apiLive') : t('overview.hero.state.inReview')
    actions = [
      { href: '/dashboard/wallet', label: t('overview.steps.topUp.cta') },
      { href: '/dashboard/api-keys', label: t('overview.links.apiKeys') },
    ]
  }

  const now = new Date()
  const zone = region.timeZone
  const part = dayPart(now, zone)
  const firstName = owner.name?.trim().split(/\s+/)[0]

  return (
    <>
      <Hero
        eyebrow={`${t('overview.eyebrow')} · ${now.toLocaleDateString(intlTag(locale), { weekday: 'long', day: 'numeric', month: 'long', timeZone: zone })}`}
        greeting={firstName ? t(`overview.hero.greetingName.${part}`, { name: firstName }) : t(`overview.hero.greeting.${part}`)}
        title={tenant.display_name}
        line={line}
        live={live}
        badges={
          <>
            {/* The pill's tint is see-through: on the burgundy band it needs its own ground to be readable. */}
            <span className="inline-flex max-w-full rounded bg-[var(--org-frame)]"><StatusPill status={tenant.status} map={statusMap} /></span>
            {isStore && isLive && <SiteReachabilityBadge url={storeUrl} />}
          </>
        }
        actions={actions}
      />

      <div className="space-y-8 max-md:space-y-4">
        {data.kind === 'store' ? (
          <StoreOverview tenant={tenant} region={region} isLive={isLive} building={building} data={data} planName={planName} balance={balance} currency={currency} cards={cards} addOns={addOns} locale={locale} />
        ) : (
          <WorkspaceOverview tenant={tenant} services={services} data={data} steps={steps} showcaseOnly={showcaseOnly} balance={balance} currency={currency} cards={cards} addOns={addOns} showcasePrice={prices?.showcase_site.text ?? null} locale={locale} zone={zone} />
        )}
      </div>
    </>
  )
}
