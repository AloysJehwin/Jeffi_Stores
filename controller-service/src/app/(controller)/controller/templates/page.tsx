import { Suspense } from 'react'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import TemplatesClient from './TemplatesClient'
import TemplatesSkeleton from './TemplatesSkeleton'

export const dynamic = 'force-dynamic'

export default async function TemplatesPage() {
  await controllerPageArea('templates')
  return (
    <PageBody>
      <PageHeader
        title="Templates"
        description="The standard email, SMS and WhatsApp templates every store uses. Publishing updates every store and the flagship at once."
      />
      <Suspense fallback={<TemplatesSkeleton />}>
        <TemplatesClient />
      </Suspense>
    </PageBody>
  )
}
