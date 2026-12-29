import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { Plus } from 'lucide-react'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { consoleShowcases, showcaseConsoleState } from '@controller/lib/showcase/state'
import { openRevisions } from '@controller/lib/showcase-builder/revisions'
import { SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'
import PageHeader from '../_components/PageHeader'
import SitesList from './SitesList'
import { EmptyStudio, StudioTips } from './Studio'
import Truncate from './Truncate'
import { showcasePrice } from './hosting-text'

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
  const t = await getTranslations('controller.ecom')

  if (!sites.length) {
    const points = [
      t('showcase.list.pointPage'),
      t('showcase.list.pointEnquiries'),
      t('showcase.list.pointOffer', { days: SHOWCASE_TRIAL_DAYS, price: showcasePrice() }),
    ]
    return (
      <>
        <PageHeader eyebrow={t('shared.serviceName.showcase')} title={t('showcase.list.emptyTitle')} description={t('showcase.list.emptyDescription')} />
        <EmptyStudio points={points} href={NEW_SITE} />
      </>
    )
  }

  const [states, revisions] = await Promise.all([Promise.all(sites.map(showcaseConsoleState)), openRevisions(sites.map(s => s.id)).catch(() => undefined)])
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
      <SitesList sites={states} tenantSlug={tenant.slug} revisions={revisions} />
      <StudioTips />
    </>
  )
}
