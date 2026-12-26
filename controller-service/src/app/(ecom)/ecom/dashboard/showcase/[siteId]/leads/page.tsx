import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, BarChart3 } from 'lucide-react'
import { getTranslations } from 'next-intl/server'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { getOwnedShowcase, listShowcaseLeads } from '@/lib/showcase/store'
import { showcaseHost } from '@/lib/showcase/host'
import PageHeader from '../../../_components/PageHeader'
import LeadsClient from './LeadsClient'
import Truncate from '../../Truncate'

export const dynamic = 'force-dynamic'
export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('showcase.actions.enquiries') }
}

const PAGE = 50
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const secondary =
  'inline-flex max-w-full items-center gap-1.5 rounded-full border border-border-default px-4 py-2 max-md:py-1.5 text-sm font-semibold text-foreground transition-colors hover:bg-surface-secondary max-md:min-h-control'

export default async function ShowcaseLeadsPage({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<{ tenant?: string }> }) {
  const [{ siteId }, { tenant: tenantSlug }] = await Promise.all([params, searchParams])
  const { owner, tenant } = await loadOwnerContext({ tenantSlug })
  const site = UUID_RE.test(siteId) ? await getOwnedShowcase(siteId, owner.id) : null
  if (!site) notFound()
  const first = await listShowcaseLeads(site.id, { limit: PAGE })
  const query = `?tenant=${encodeURIComponent(tenant.slug)}`
  const t = await getTranslations('controller.ecom')
  return (
    <>
      <div className="break-words">
        <PageHeader
          eyebrow={t('shared.serviceName.showcase')}
          title={t('showcase.actions.enquiries')}
          description={t('showcase.leads.description', { host: showcaseHost(site.slug) })}
          actions={
            <>
              <Link href={`/dashboard/showcase/${site.id}${query}`} className={secondary}>
                <ArrowLeft className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.actions.site')}</Truncate>
              </Link>
              <Link href={`/dashboard/showcase/${site.id}/analytics${query}&tab=leads`} className={secondary}>
                <BarChart3 className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.leads.whereFrom')}</Truncate>
              </Link>
            </>
          }
        />
      </div>
      <LeadsClient initial={first} pageSize={PAGE} siteId={site.id} tenantSlug={tenant.slug} />
    </>
  )
}
