import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { ExternalLink, LayoutDashboard, Radar, Store } from 'lucide-react'
import { Badge } from '@/components/admin/kit/core'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { valueText } from '@controller/components/controller/support/text'
import Tenant360View, { tone } from '@controller/components/controller/support/Tenant360View'
import { loadTenant360 } from '@controller/lib/owner-support/tenant360'
import { supportPageGate } from '@controller/lib/owner-support/access'
import { PageIcon } from '@/components/admin/kit/page-icon'
import { phoneIcon } from '@/components/admin/kit/phone-icon'

export const dynamic = 'force-dynamic'

const linkCls =
  `inline-flex h-control items-center justify-center gap-2 rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary whitespace-nowrap ${phoneIcon}`

export default async function Tenant360Page({ params }: { params: Promise<{ id: string }> }) {
  await supportPageGate('read')
  const { id } = await params
  const data = await loadTenant360(id)
  if (!data) notFound()
  const { tenant } = data
  const t = await getTranslations('controller.console')

  return (
    <PageBody>
      <PageHeader
        back={{ href: '/support', label: t('support.title') }}
        media={<PageIcon><Radar className="h-5 w-5" /></PageIcon>}
        title={tenant.name}
        description={`${tenant.slug} · ${valueText(t, tenant.status)}`}
        badges={<Badge tone={tone(tenant.status)}>{valueText(t, tenant.status)}</Badge>}
        actions={
          <>
            <Link href={`/tenants/${tenant.id}`} aria-label={t('support.storeDetail')} className={linkCls}>
              <Store className="h-4 w-4 md:hidden" />
              {t('support.storeDetail')}
            </Link>
            {tenant.storeUrl && (
              <a href={tenant.storeUrl} target="_blank" rel="noopener noreferrer" aria-label={t('support.storefront')} className={linkCls}>
                <ExternalLink className="h-4 w-4 md:hidden" />
                {t('support.storefront')}
              </a>
            )}
            {tenant.adminUrl && (
              <a href={tenant.adminUrl} target="_blank" rel="noopener noreferrer" aria-label={t('support.storeAdmin')} className={linkCls}>
                <LayoutDashboard className="h-4 w-4 md:hidden" />
                {t('support.storeAdmin')}
              </a>
            )}
          </>
        }
      />
      <Tenant360View data={data} />
    </PageBody>
  )
}
