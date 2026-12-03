import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Radar } from 'lucide-react'
import { Badge } from '@/components/admin/kit/core'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { humanize } from '@/components/admin/kit/status'
import Tenant360View, { tone } from '@controller/components/controller/support/Tenant360View'
import { loadTenant360 } from '@controller/lib/owner-support/tenant360'
import { supportPageGate } from '@controller/lib/owner-support/access'
import { PageIcon } from '@/components/admin/kit/page-icon'

export const dynamic = 'force-dynamic'

const linkCls =
  'inline-flex h-control items-center justify-center gap-2 rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary whitespace-nowrap'

export default async function Tenant360Page({ params }: { params: Promise<{ id: string }> }) {
  await supportPageGate('read')
  const { id } = await params
  const data = await loadTenant360(id)
  if (!data) notFound()
  const { tenant } = data

  return (
    <PageBody>
      <PageHeader
        back={{ href: '/support', label: 'Support' }}
        media={<PageIcon><Radar className="h-5 w-5" /></PageIcon>}
        title={tenant.name}
        description={`${tenant.slug} · ${humanize(tenant.status)}`}
        badges={<Badge tone={tone(tenant.status)}>{humanize(tenant.status)}</Badge>}
        actions={
          <>
            <Link href={`/tenants/${tenant.id}`} className={linkCls}>
              Store detail
            </Link>
            {tenant.storeUrl && (
              <a href={tenant.storeUrl} target="_blank" rel="noopener noreferrer" className={linkCls}>
                Storefront
              </a>
            )}
            {tenant.adminUrl && (
              <a href={tenant.adminUrl} target="_blank" rel="noopener noreferrer" className={linkCls}>
                Store admin
              </a>
            )}
          </>
        }
      />
      <Tenant360View data={data} />
    </PageBody>
  )
}
