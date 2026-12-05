import { headers } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { notFound, redirect } from 'next/navigation'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import DomainsClient from './DomainsClient'

export const dynamic = 'force-dynamic'

export default async function DomainsPage() {
  const h = await headers()
  if (h.get('x-tenant-id')) notFound()
  await controllerPageArea('pricing')
  const t = await getTranslations('controller.console')
  return (
    <PageBody>
      <PageHeader title={t('nav.domains')} description={t('domains.description')} />
      <DomainsClient />
    </PageBody>
  )
}
