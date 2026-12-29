import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { showcaseConsoleState, storePlanPrices } from '@controller/lib/showcase/state'
import { getOwnedShowcase, listShowcaseLeads } from '@/lib/showcase/store'
import { needsKeepOnline } from '@controller/lib/showcase/hosting'
import { multilingualState } from '@controller/lib/ecom/multilingual-state'
import { openRevision } from '@controller/lib/showcase-builder/revisions'
import { pagePrices } from '../../../_ui/page-prices'
import { withPrice } from '../../../_ui/shown-price'
import ShowcaseClient from './ShowcaseClient'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('shared.serviceName.showcase') }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** One Showcase site's next step, sharing, changes, languages, enquiries and payment; only its owner sees it. */
export default async function ShowcaseSitePage({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<{ tenant?: string }> }) {
  const [{ siteId }, { tenant: tenantSlug }] = await Promise.all([params, searchParams])
  const { owner, tenant } = await loadOwnerContext({ tenantSlug })
  const site = UUID_RE.test(siteId) ? await getOwnedShowcase(siteId, owner.id) : null
  if (!site) notFound()
  const pays = site.tenantId ?? tenant.id
  const [initial, prices] = await Promise.all([showcaseConsoleState(site), getLocale().then(locale => pagePrices({ tenantId: pays }, locale))])
  const hasStore = (tenant.service_types ?? ['store']).includes('store')
  // The store plans: a choice when the site needs a payment, and the offer of a store to a live site without one.
  const offer = !hasStore && site.status === 'live'
  const [plans, multilingual, revision, enquiries] = await Promise.all([
    needsKeepOnline(initial) || offer ? storePlanPrices(owner.id, pays) : null,
    // A draft's too: once it goes live, its payment step offers them without a reload.
    multilingualState(site).catch(() => null),
    openRevision(site.id).catch(() => null),
    offer ? listShowcaseLeads(site.id, { limit: 1 }).then(r => r.total, () => 0) : 0,
  ])
  return (
    <ShowcaseClient
      initial={withPrice(initial, prices.showcase_site)}
      tenantSlug={tenant.slug}
      plans={plans}
      multilingual={multilingual && withPrice(multilingual, prices.showcase_multilingual)}
      revision={revision}
      hasStore={hasStore}
      enquiries={enquiries}
    />
  )
}
