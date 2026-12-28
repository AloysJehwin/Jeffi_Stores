import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { showcaseConsoleState, storePlanOffers } from '@controller/lib/showcase/state'
import { getOwnedShowcase } from '@/lib/showcase/store'
import { needsKeepOnline } from '@controller/lib/showcase/hosting'
import { multilingualState } from '@controller/lib/ecom/multilingual-state'
import { openRevision } from '@controller/lib/showcase-builder/revisions'
import ShowcaseClient from './ShowcaseClient'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('shared.serviceName.showcase') }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** One Showcase site's address, status and hosting; only its owner sees it. */
export default async function ShowcaseSitePage({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<{ tenant?: string }> }) {
  const [{ siteId }, { tenant: tenantSlug }] = await Promise.all([params, searchParams])
  const { owner, tenant } = await loadOwnerContext({ tenantSlug })
  const site = UUID_RE.test(siteId) ? await getOwnedShowcase(siteId, owner.id) : null
  if (!site) notFound()
  const initial = await showcaseConsoleState(site)
  const plans = needsKeepOnline(initial) ? await storePlanOffers(owner.id) : null
  const [multilingual, revision] = await Promise.all([site.status === 'draft' ? null : multilingualState(site).catch(() => null), openRevision(site.id).catch(() => null)])
  return <ShowcaseClient initial={initial} tenantSlug={tenant.slug} plans={plans} multilingual={multilingual} revision={revision} hasStore={(tenant.service_types ?? ['store']).includes('store')} />
}
