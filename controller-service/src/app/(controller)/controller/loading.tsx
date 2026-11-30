import { LoadingLines, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  return (
    <PageLoading actions={0}>
      <LoadingLines lines={8} />
    </PageLoading>
  )
}
