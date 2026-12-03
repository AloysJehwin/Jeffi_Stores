import { LoadingForm, LoadingSection, PageLoading, Sk } from '@/components/admin/kit/skeleton'

export default function Loading() {
  return (
    <PageLoading back="Service accounts" title="Create Service Account" description="Generate an mTLS client certificate for M2M authentication">
      <LoadingForm sections={[{ title: 'Details', fields: ['Name'], cols: 1 }]} footer={false} />
      <LoadingSection title="Scopes">
        <div className="space-y-3">
          <Sk className="h-control w-full rounded-lg" />
          {Array.from({ length: 6 }).map((_, i) => (
            <Sk key={i} className="h-14 w-full rounded-xl" />
          ))}
        </div>
      </LoadingSection>
    </PageLoading>
  )
}
