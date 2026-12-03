import { PageLoading } from '@/components/admin/kit/skeleton'
import DomainsSkeleton from './DomainsSkeleton'

export default function Loading() {
  return (
    <PageLoading title="Domains" description="Domains stores bought through the platform: status, expiry and renewal, what AWS charges against what the store paid, and the margin.">
      <DomainsSkeleton />
    </PageLoading>
  )
}
