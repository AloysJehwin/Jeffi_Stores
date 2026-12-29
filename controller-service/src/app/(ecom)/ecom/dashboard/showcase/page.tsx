import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import { Plus } from 'lucide-react'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { consoleShowcases, showcaseConsoleState } from '@controller/lib/showcase/state'
import { openRevisions } from '@controller/lib/showcase-builder/revisions'
import { SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'
import { pagePrices } from '../../_ui/page-prices'
import { withPrice } from '../../_ui/shown-price'
import PageHeader from '../_components/PageHeader'
import SitesList from './SitesList'
import { EmptyStudio, StudioTips } from './Studio'
import Truncate from './Truncate'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('shared.serviceName.showcase') }
}

const NEW_SITE = '/onboard/showcase?new=1'

export default async function ShowcasePage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { tenant: tenantSlug } = await searchParams
  const { owner, tenant } = await loadOwnerContext({ tenantSlug })
  const sites = await consoleShowcases(owner.id)
  const [t, locale] = await Promise.all([getTranslations('controller.ecom'), getLocale()])
  const priceFor = (tenantId: string) => pagePrices({ tenantId }, locale).then(p => p.showcase_site)

  if (!sites.length) {
    const price = await priceFor(tenant.id)
    const points = [
      t('showcase.list.pointPage'),
      t('showcase.list.pointEnquiries'),
      t('showcase.list.pointOffer', { days: SHOWCASE_TRIAL_DAYS, price: price.text }),
    ]
    return (
      <>
        <PageHeader eyebrow={t('shared.serviceName.showcase')} title={t('showcase.list.emptyTitle')} description={t('showcase.list.emptyDescription')} />
        <EmptyStudio points={points} href={NEW_SITE} />
      </>
    )
  }

  // A site may be paid by another of the owner's workspaces, at that one's price.
  const pays = sites.map(s => s.tenantId ?? tenant.id)
  const payers = [...new Set(pays)]
  const [states, prices, revisions] = await Promise.all([
    Promise.all(sites.map(showcaseConsoleState)),
    Promise.all(payers.map(priceFor)),
    openRevisions(sites.map(s => s.id)).catch(() => undefined),
  ])
  const priced = states.map((s, i) => withPrice(s, prices[payers.indexOf(pays[i])]))
  return (
    <>
      <PageHeader
        eyebrow={t('shared.serviceName.showcase')}
        title={states.length === 1 ? t('showcase.yourSite') : t('showcase.yourSites')}
        description={t('showcase.list.description')}
        briefOnPhone
        actions={
          <Link href={NEW_SITE} className="inline-flex max-w-full items-center gap-1.5 rounded-full ecom-accent-bg ecom-sheen px-5 py-2 text-sm font-semibold text-white max-md:min-h-control">
            <Plus className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.list.newSite')}</Truncate>
          </Link>
        }
      />
      <SitesList sites={priced} tenantSlug={tenant.slug} revisions={revisions} />
      <StudioTips />
    </>
  )
}
