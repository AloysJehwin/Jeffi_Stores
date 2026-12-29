import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { BASE } from '../shared'
import PreviewsClient from './PreviewsClient'

export const dynamic = 'force-dynamic'

export default async function PreviewsPage() {
  const h = await headers()
  if (h.get('x-tenant-id')) notFound()
  await controllerPageArea('outreach')
  const t = await getTranslations('controller.console')
  return (
    <PageBody>
      <PageHeader title={t('outreach.previews.title')} description={t('outreach.previews.description')} back={{ href: `${BASE}?tab=lists`, label: t('outreach.shops.back') }} />
      <PreviewsClient />
    </PageBody>
  )
}
