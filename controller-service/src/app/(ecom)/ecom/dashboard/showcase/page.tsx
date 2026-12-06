import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { Check, Plus } from 'lucide-react'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { consoleShowcases, showcaseConsoleState } from '@controller/lib/showcase/state'
import { SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'
import PageHeader from '../_components/PageHeader'
import SitesList from './SitesList'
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
        <section className="max-w-2xl rounded-2xl border border-border-default bg-surface-elevated p-6">
          <ul className="space-y-2.5 text-sm text-foreground-secondary">
            {points.map(p => (
              <li key={p} className="flex gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground-muted" />
                {p}
              </li>
            ))}
          </ul>
          <Link href={NEW_SITE} className="mt-6 inline-flex rounded-full ecom-accent-bg px-5 py-2 text-sm font-semibold text-white">
            {t('showcase.list.create')}
          </Link>
        </section>
      </>
    )
  }

  const states = await Promise.all(sites.map(showcaseConsoleState))
  return (
    <>
      <PageHeader
        eyebrow={t('shared.serviceName.showcase')}
        title={states.length === 1 ? t('showcase.yourSite') : t('showcase.yourSites')}
        description={t('showcase.list.description')}
        actions={
          <Link href={NEW_SITE} className="inline-flex items-center gap-1.5 rounded-full ecom-accent-bg px-5 py-2 text-sm font-semibold text-white">
            <Plus className="h-4 w-4" /> {t('showcase.list.newSite')}
          </Link>
        }
      />
      <SitesList sites={states} tenantSlug={tenant.slug} />
    </>
  )
}
