import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import TemplatesClient from './TemplatesClient'
import TemplatesSkeleton from './TemplatesSkeleton'

export const dynamic = 'force-dynamic'

export default async function TemplatesPage() {
  await controllerPageArea('templates')
  const t = await getTranslations('controller.console')
  return (
    <PageBody>
      <PageHeader
        title={t('messageTemplates.title')}
        description={t('messageTemplates.description')}
      />
      <Suspense fallback={<TemplatesSkeleton />}>
        <TemplatesClient />
      </Suspense>
    </PageBody>
  )
}
