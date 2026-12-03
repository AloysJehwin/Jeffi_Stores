import { PageLoading } from '@/components/admin/kit/skeleton'
import TemplatesSkeleton from './TemplatesSkeleton'

export default function Loading() {
  return (
    <PageLoading title="Templates" description="The standard email, SMS and WhatsApp templates every store uses. Publishing updates every store and the flagship at once.">
      <TemplatesSkeleton />
    </PageLoading>
  )
}
