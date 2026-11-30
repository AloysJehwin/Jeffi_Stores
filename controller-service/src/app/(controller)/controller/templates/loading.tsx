import { PageLoading, Sk } from '@/components/admin/kit/skeleton'
import TemplatesSkeleton from './TemplatesSkeleton'

export default function Loading() {
  return (
    <PageLoading title="Templates" description={<Sk className="mt-1 h-3.5 w-96 max-w-full" />}>
      <TemplatesSkeleton />
    </PageLoading>
  )
}
